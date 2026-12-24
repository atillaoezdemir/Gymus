// worker/index.js — Gymus API on Cloudflare Workers + D1.
//
// Everything under /api is behind Cloudflare Access: Access signs every request
// that reaches us with a JWT (Cf-Access-Jwt-Assertion). We verify it here as
// well, so a request that somehow bypasses Access is still refused. All other
// paths are the app's static files, served by the assets binding.
//
// Responses use the same shapes as the app's local backend (social.js).
// Users are identified by a random id. E-mails stay on the server, except that
// an admin sees who asked for an invite (if they have no name) and for whom.

import {
  validateMusicPost, validateEvent, validateRsvp, validateLeaderboardRow, validateProfile, validateInvite, MAX_WAITING_INVITES,
  validateShared, validateLive, LIFTS,
} from '../social-rules.js';
import { validateChanges, SYNC_LIMITS } from '../sync-rules.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const fail = (status, error) => json({ error }, status);
const now = () => new Date().toISOString();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request, env, url);
    } catch (err) {
      console.error(err);
      return fail(500, 'Something went wrong on the server.');
    }
  },
};

// ── Identity ─────────────────────────────────────────────────────────────────

async function currentEmail(request, env) {
  // Local development (.dev.vars): no Access in front of wrangler dev
  if (env.DEV_USER_EMAIL) {
    return (request.headers.get('X-Dev-User') || env.DEV_USER_EMAIL).toLowerCase();
  }
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) throw new Error('Access is not configured');
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return null;
  const claims = await verifyAccessJwt(token, env);
  return claims?.email ? String(claims.email).toLowerCase() : null;
}

let certCache = { domain: '', keys: null, at: 0 };

async function accessKeys(domain) {
  if (certCache.domain === domain && certCache.keys && Date.now() - certCache.at < 3600_000) return certCache.keys;
  const res = await fetch(`${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error('Could not load Access certificates');
  const { keys } = await res.json();
  certCache = { domain, keys, at: Date.now() };
  return keys;
}

const b64urlBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const b64urlJson = s => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function verifyAccessJwt(token, env) {
  const domain = env.ACCESS_TEAM_DOMAIN.replace(/\/+$/, '');
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;
  const header = b64urlJson(h);
  if (header.alg !== 'RS256') return null;
  const jwk = (await accessKeys(domain)).find(k => k.kid === header.kid);
  if (!jwk) { certCache.keys = null; return null; }   // keys rotated: refetch next time
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlBytes(sig), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  const claims = b64urlJson(p);
  const t = Date.now() / 1000;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== domain || !aud.includes(env.ACCESS_AUD)) return null;
  if (!(claims.exp > t) || (claims.nbf && claims.nbf > t + 60)) return null;
  return claims;
}

// e-mail → user id. Ids never change, so a warm Worker answers from memory
// and the database is read once per user per Worker instance; a new user
// costs one write, once.
const userIds = new Map();

async function userFor(env, email) {
  if (userIds.has(email)) return userIds.get(email);
  let id = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first('id');
  if (!id) {
    id = await env.DB.prepare(
      `INSERT INTO users (id, email) VALUES (?, ?)
       ON CONFLICT (email) DO UPDATE SET email = email RETURNING id`)
      .bind(crypto.randomUUID(), email).first('id');
  }
  if (userIds.size > 1000) userIds.clear();
  userIds.set(email, id);
  return id;
}

// A workout counts as running for three hours after its last news
const freshSince = () => new Date(Date.now() - 3 * 3600_000).toISOString();

// The shared part of a board row or profile
function sharedRow(r, week) {
  return {
    shared: true,
    sets: r.setsWeek === week ? r.sets : 0,
    lifts: Object.fromEntries(LIFTS.map(l => [l.id, r[l.id]])),
    live: r.live && r.liveAt >= freshSince() ? JSON.parse(r.live) : null,
  };
}

const isAdmin = (env, email) => String(env.ADMIN_EMAILS || '')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean).includes(email);

// ── Routes ───────────────────────────────────────────────────────────────────

async function handleApi(request, env, url) {
  const method = request.method;
  const path = url.pathname.replace(/\/+$/, '');

  // Opened in the browser (not fetched) to go through the Access sign-in and
  // come back to the app
  if (path === '/api/login' && method === 'GET') {
    const back = url.searchParams.get('to') || '/';
    return Response.redirect(new URL(back.startsWith('/') && !back.startsWith('//') ? back : '/', url.origin).href, 302);
  }

  const email = await currentEmail(request, env);
  if (!email) return fail(401, 'Sign in first.');

  // Passkeys are set up on the Access sign-in page, which a signed-in user never
  // sees: sign out, and come straight back to /api/login to be shown it
  if (path === '/api/passkey' && method === 'GET') {
    const login = `${url.origin}/api/login`;
    const logout = env.ACCESS_TEAM_DOMAIN && !env.DEV_USER_EMAIL
      ? `${env.ACCESS_TEAM_DOMAIN.replace(/\/+$/, '')}/cdn-cgi/access/logout?returnTo=${encodeURIComponent(login)}`
      : login;
    return Response.redirect(logout, 302);
  }
  const me = await userFor(env, email);
  const admin = isAdmin(env, email);

  const body = async () => {
    try { return await request.json(); } catch { return {}; }
  };
  const db = env.DB;
  let m;

  // Profile: the name and the leaderboard choice follow the user to every device
  if (path === '/api/me' && method === 'GET') {
    const row = await db.prepare(`SELECT display_name, board_joined, sync_epoch,
      EXISTS (SELECT 1 FROM profiles WHERE user_id = users.id) AS sharing FROM users WHERE id = ?`).bind(me).first();
    // Only an admin is told that requests are waiting
    const invitesWaiting = admin
      ? await db.prepare("SELECT COUNT(*) AS n FROM invites WHERE status = 'waiting'").first('n') : 0;
    return json({ userId: me, admin, displayName: row?.display_name || '', boardJoined: !!row?.board_joined, syncOn: !!row?.sync_epoch, sharing: !!row?.sharing, invitesWaiting });
  }
  if (path === '/api/me' && method === 'PUT') {
    const { value, error } = validateProfile(await body());
    if (error) return fail(400, error);
    await db.prepare('UPDATE users SET display_name = ? WHERE id = ? AND display_name != ?')
      .bind(value.displayName, me, value.displayName).run();
    return json({ ok: true, displayName: value.displayName });
  }

  // Workout sync (see migrations/0003_sync.sql). Nothing is stored for a user
  // who has not turned it on.
  if (path === '/api/sync/consent' && method === 'POST') {
    await db.prepare('UPDATE users SET sync_consent_at = ?, sync_epoch = ? WHERE id = ? AND sync_epoch IS NULL')
      .bind(now(), crypto.randomUUID(), me).run();
    return json({ ok: true, userId: me });
  }
  // Just the account's programme, to compare before a phone joins
  if (path === '/api/sync/programme' && method === 'GET') {
    const data = await db.prepare(
      `SELECT data FROM records WHERE user_id = ? AND id = 'programme' AND deleted = 0`).bind(me).first('data');
    return json({ data: data || null });
  }
  if (path === '/api/sync' && method === 'GET') {
    const since = Number(url.searchParams.get('since') || 0);
    if (!Number.isSafeInteger(since) || since < 0) return fail(400, 'Bad cursor.');
    const epoch = await db.prepare('SELECT sync_epoch FROM users WHERE id = ?').bind(me).first('sync_epoch');
    if (!epoch) return json({ off: true });
    // A phone still on an older version would take measurements for workouts
    const older = url.searchParams.get('v') === '2' ? '' : "AND id NOT LIKE 'measure:%'";
    const { results } = await db.prepare(
      `SELECT id, data, deleted, seq FROM records WHERE user_id = ? AND seq > ? ${older} ORDER BY seq LIMIT ?`)
      .bind(me, since, SYNC_LIMITS.pullCount).all();
    return json({
      userId: me, epoch, records: results,
      cursor: results.length ? results[results.length - 1].seq : since,
      more: results.length === SYNC_LIMITS.pullCount,
    });
  }
  if (path === '/api/sync' && method === 'POST') {
    const input = await body();
    const { value, error } = validateChanges(input.changes);
    if (error) return fail(400, error);
    const epoch = await db.prepare('SELECT sync_epoch FROM users WHERE id = ?').bind(me).first('sync_epoch');
    if (!epoch || input.epoch !== epoch) return fail(409, 'Sync was reset. Try again.');
    // One transaction: reserve the numbers, then write. An unchanged document
    // is not written again.
    await db.batch([
      db.prepare('UPDATE users SET sync_seq = sync_seq + ? WHERE id = ?').bind(value.length, me),
      ...value.map((c, i) => db.prepare(
        `INSERT INTO records (user_id, id, data, deleted, seq)
         VALUES (?, ?, ?, ?, (SELECT sync_seq FROM users WHERE id = ?) - ?)
         ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data, deleted = excluded.deleted, seq = excluded.seq
         WHERE records.data != excluded.data OR records.deleted != excluded.deleted`)
        .bind(me, c.id, c.data ?? '', c.data === null ? 1 : 0, me, value.length - 1 - i)),
    ]);
    return json({ ok: true });
  }

  // Friends to be let in (see migrations/0004_invites.sql). A member sees their
  // own requests; an admin sees all, with who asked.
  if (path === '/api/invites' && method === 'GET') {
    const { results } = await db.prepare(
      `SELECT i.id, i.email, i.status, i.requester_id = ?1 AS mine,
              COALESCE(NULLIF(u.display_name, ''), u.email) AS by
       FROM invites i JOIN users u ON u.id = i.requester_id
       WHERE ?2 OR i.requester_id = ?1 ORDER BY i.created_at DESC LIMIT 100`).bind(me, admin ? 1 : 0).all();
    return json({ invites: results.map(r => ({ ...r, mine: !!r.mine })) });
  }
  if (path === '/api/invites' && method === 'POST') {
    const { value, error } = validateInvite(await body());
    if (error) return fail(400, error);
    const waiting = await db.prepare("SELECT COUNT(*) AS n FROM invites WHERE requester_id = ? AND status = 'waiting'")
      .bind(me).first('n');
    if (waiting >= MAX_WAITING_INVITES) return fail(429, 'You have several requests waiting already.');
    // Asking again after a no puts it back in the queue
    await db.prepare(
      `INSERT INTO invites (id, requester_id, email, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (requester_id, email) DO UPDATE SET status = 'waiting', created_at = excluded.created_at
       WHERE invites.status = 'declined'`)
      .bind(crypto.randomUUID(), me, value.email, now()).run();
    return json({ ok: true }, 201);
  }
  if ((m = path.match(/^\/api\/invites\/([\w-]+)$/)) && method === 'PUT') {
    if (!admin) return fail(403, 'Not allowed.');
    const { status } = await body();
    if (status !== 'added' && status !== 'declined') return fail(400, 'Unknown answer.');
    const res = await db.prepare('UPDATE invites SET status = ? WHERE id = ?').bind(status, m[1]).run();
    return res.meta.changes ? json({ ok: true }) : fail(404, 'That request is gone.');
  }
  if ((m = path.match(/^\/api\/invites\/([\w-]+)$/)) && method === 'DELETE') {
    const res = await db.prepare('DELETE FROM invites WHERE id = ? AND (requester_id = ? OR ?)')
      .bind(m[1], me, admin ? 1 : 0).run();
    return res.meta.changes ? json({ ok: true }) : fail(404, 'Not found or not yours.');
  }

  // Everything this user put on the server. The e-mail row stays while the
  // address is on the Access list.
  if (path === '/api/me/data' && method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM records WHERE user_id = ?').bind(me),
      db.prepare('DELETE FROM invites WHERE requester_id = ?').bind(me),
      db.prepare('DELETE FROM profiles WHERE user_id = ?').bind(me),
      db.prepare('DELETE FROM music_posts WHERE user_id = ?').bind(me),
      db.prepare('DELETE FROM event_rsvps WHERE user_id = ?').bind(me),
      db.prepare('DELETE FROM events WHERE creator_id = ?').bind(me),
      db.prepare('DELETE FROM leaderboard WHERE user_id = ?').bind(me),
      db.prepare(`UPDATE users SET display_name = '', board_joined = 0, sync_consent_at = NULL,
                  sync_epoch = NULL, sync_seq = 0 WHERE id = ?`).bind(me),
    ]);
    return json({ ok: true });
  }

  // Music
  if (path === '/api/music' && method === 'GET') {
    const { results } = await db.prepare(
      `SELECT id, user_id AS userId, display_name AS displayName, title, artist, link, note, created_at AS createdAt
       FROM music_posts ORDER BY created_at DESC LIMIT 200`).all();
    return json({ posts: results });
  }
  if (path === '/api/music' && method === 'POST') {
    const { value, error } = validateMusicPost(await body());
    if (error) return fail(400, error);
    const row = { id: crypto.randomUUID(), userId: me, createdAt: now(), ...value };
    await db.prepare(
      `INSERT INTO music_posts (id, user_id, display_name, title, artist, link, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(row.id, me, row.displayName, row.title, row.artist, row.link, row.note, row.createdAt).run();
    return json(row, 201);
  }
  if ((m = path.match(/^\/api\/music\/([\w-]+)$/)) && method === 'DELETE') {
    const res = await db.prepare('DELETE FROM music_posts WHERE id = ? AND (user_id = ? OR ?)')
      .bind(m[1], me, admin ? 1 : 0).run();
    return res.meta.changes ? json({ ok: true }) : fail(404, 'Not found or not yours.');
  }

  // Events (kept two days after they start; the app hides them sooner)
  if (path === '/api/events' && method === 'GET') {
    const since = new Date(Date.now() - 2 * 86400_000).toISOString();
    const [events, rsvps] = await db.batch([
      db.prepare(`SELECT id, creator_id AS creatorId, display_name AS displayName, title, place,
                  starts_at AS startsAt, created_at AS createdAt
                  FROM events WHERE starts_at >= ? ORDER BY starts_at LIMIT 100`).bind(since),
      db.prepare(`SELECT r.event_id AS eventId, r.user_id AS userId, r.display_name AS displayName, r.status
                  FROM event_rsvps r JOIN events e ON e.id = r.event_id
                  WHERE e.starts_at >= ? ORDER BY r.updated_at`).bind(since),
    ]);
    return json({ events: events.results, rsvps: rsvps.results });
  }
  if (path === '/api/events' && method === 'POST') {
    const { value, error } = validateEvent(await body());
    if (error) return fail(400, error);
    const row = { id: crypto.randomUUID(), creatorId: me, createdAt: now(), ...value };
    await db.prepare(
      `INSERT INTO events (id, creator_id, display_name, title, place, starts_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(row.id, me, row.displayName, row.title, row.place, row.startsAt, row.createdAt).run();
    return json(row, 201);
  }
  if ((m = path.match(/^\/api\/events\/([\w-]+)$/)) && method === 'DELETE') {
    // Its answers go with it (ON DELETE CASCADE)
    const res = await db.prepare('DELETE FROM events WHERE id = ? AND (creator_id = ? OR ?)')
      .bind(m[1], me, admin ? 1 : 0).run();
    return res.meta.changes ? json({ ok: true }) : fail(404, 'Not found or not yours.');
  }
  if ((m = path.match(/^\/api\/events\/([\w-]+)\/rsvp$/)) && method === 'PUT') {
    const { value, error } = validateRsvp(await body());
    if (error) return fail(400, error);
    if (value.status === null) {
      await db.prepare('DELETE FROM event_rsvps WHERE event_id = ? AND user_id = ?').bind(m[1], me).run();
      return json({ ok: true });
    }
    // One statement: only for an event that still exists, and no write when
    // the answer is the same as before
    const res = await db.prepare(
      `INSERT INTO event_rsvps (event_id, user_id, display_name, status, updated_at)
       SELECT id, ?, ?, ?, ? FROM events WHERE id = ?
       ON CONFLICT (event_id, user_id) DO UPDATE SET display_name = excluded.display_name,
       status = excluded.status, updated_at = excluded.updated_at
       WHERE event_rsvps.status != excluded.status OR event_rsvps.display_name != excluded.display_name`)
      .bind(me, value.displayName, value.status, now(), m[1]).run();
    if (!res.meta.changes) {
      const exists = await db.prepare('SELECT 1 FROM events WHERE id = ?').bind(m[1]).first();
      if (!exists) return fail(404, 'That event is gone.');
    }
    return json({ ok: true });
  }

  // Leaderboard
  if (path === '/api/leaderboard' && method === 'GET') {
    const week = url.searchParams.get('week') || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return fail(400, 'Bad week.');
    // This week's entries, and everyone who shares a profile (their maxes are
    // not tied to a week, and they may be training right now)
    const [entries, shared] = await db.batch([
      db.prepare(
        `SELECT user_id AS userId, display_name AS displayName, week_start AS weekStart, minutes, workouts
         FROM leaderboard WHERE week_start = ? ORDER BY minutes DESC, workouts DESC LIMIT 100`).bind(week),
      db.prepare(
        `SELECT p.user_id AS userId, u.display_name AS displayName, p.week_start AS setsWeek, p.sets,
                p.bench, p.squat, p.deadlift, p.ohp, p.live, p.live_at AS liveAt
         FROM profiles p JOIN users u ON u.id = p.user_id LIMIT 100`),
    ]);
    const rows = new Map(entries.results.map(r => [r.userId, r]));
    for (const p of shared.results) {
      const row = rows.get(p.userId)
        || { userId: p.userId, displayName: p.displayName, weekStart: week, minutes: 0, workouts: 0 };
      rows.set(p.userId, { ...row, ...sharedRow(p, week) });
    }
    const list = [...rows.values()];
    // Names, and who is training right now, are for members of the board
    const joined = await db.prepare('SELECT board_joined FROM users WHERE id = ?').bind(me).first('board_joined');
    if (joined) return json({ rows: list });
    return json({ rows: list.map(({ userId, displayName, live, ...row }, i) => ({ ...row, userId: `hidden-${i}`, displayName: '' })) });
  }
  if (path === '/api/leaderboard' && method === 'PUT') {
    const { value, error } = validateLeaderboardRow(await body());
    if (error) return fail(400, error);
    // Unchanged numbers write nothing; joining is remembered on the user
    await db.batch([
      db.prepare(
        `INSERT INTO leaderboard (user_id, week_start, display_name, minutes, workouts, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, week_start) DO UPDATE SET display_name = excluded.display_name,
         minutes = excluded.minutes, workouts = excluded.workouts, updated_at = excluded.updated_at
         WHERE leaderboard.minutes != excluded.minutes OR leaderboard.workouts != excluded.workouts
            OR leaderboard.display_name != excluded.display_name`)
        .bind(me, value.weekStart, value.displayName, value.minutes, value.workouts, now()),
      db.prepare('UPDATE users SET board_joined = 1 WHERE id = ? AND board_joined = 0').bind(me),
    ]);
    return json({ ok: true });
  }
  if (path === '/api/leaderboard' && method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM leaderboard WHERE user_id = ?').bind(me),
      db.prepare('DELETE FROM profiles WHERE user_id = ?').bind(me),
      db.prepare('UPDATE users SET board_joined = 0 WHERE id = ?').bind(me),
    ]);
    return json({ ok: true });
  }

  // Shared profiles (see migrations/0005_profiles.sql)
  if (path === '/api/profile' && method === 'PUT') {
    const { value: v, error } = validateShared(await body());
    if (error) return fail(400, error);
    const res = await db.prepare(
      `INSERT INTO profiles (user_id, week_start, sets, bench, squat, deadlift, ohp, programme, updated_at)
       SELECT id, ?, ?, ?, ?, ?, ?, ?, ? FROM users WHERE id = ? AND board_joined = 1
       ON CONFLICT (user_id) DO UPDATE SET week_start = excluded.week_start, sets = excluded.sets,
       bench = excluded.bench, squat = excluded.squat, deadlift = excluded.deadlift, ohp = excluded.ohp,
       programme = excluded.programme, updated_at = excluded.updated_at`)
      .bind(v.weekStart, v.sets, v.bench, v.squat, v.deadlift, v.ohp,
        v.programme && JSON.stringify(v.programme), now(), me).run();
    return res.meta.changes ? json({ ok: true }) : fail(409, 'Join the leaderboard first.');
  }
  if (path === '/api/profile' && method === 'DELETE') {
    await db.prepare('DELETE FROM profiles WHERE user_id = ?').bind(me).run();
    return json({ ok: true });
  }
  if (path === '/api/live' && method === 'PUT') {
    const { value } = validateLive(await body());
    await db.prepare('UPDATE profiles SET live = ?, live_at = ? WHERE user_id = ?')
      .bind(value && JSON.stringify(value), value && now(), me).run();
    return json({ ok: true });
  }
  if ((m = path.match(/^\/api\/profile\/([\w-]+)$/)) && method === 'GET') {
    // Profiles are shown in return for showing yours
    if (m[1] !== me && !await db.prepare('SELECT 1 AS x FROM profiles WHERE user_id = ?').bind(me).first()) {
      return fail(409, 'Share your profile to see other profiles.');
    }
    const p = await db.prepare(
      `SELECT u.display_name AS displayName, p.week_start AS setsWeek, p.sets, p.bench, p.squat,
              p.deadlift, p.ohp, p.programme, p.live, p.live_at AS liveAt
       FROM profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?`).bind(m[1]).first();
    if (!p) return fail(404, 'This profile is no longer shared.');
    const week = url.searchParams.get('week') || '';
    return json({ displayName: p.displayName, programme: p.programme && JSON.parse(p.programme), ...sharedRow(p, week) });
  }

  return fail(404, 'Unknown API route.');
}
