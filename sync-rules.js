// sync-rules.js — what /api/sync accepts. Shared by the app and the Worker.

export const SYNC_LIMITS = {
  pushCount: 40,          // documents in one upload
  pushChars: 300_000,     // and their total size, so a request stays cheap
  docChars: 200_000,      // one document
  pullCount: 50,          // documents in one download
};

const DOC_ID = /^(programme|log:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z|measure:\d{4}-\d{2}-\d{2})$/;
export const canDelete = id => id === 'programme' || id.startsWith('measure:');

export function validateChanges(changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length > SYNC_LIMITS.pushCount) {
    return { error: 'Bad upload.' };
  }
  const value = [];
  for (const c of changes) {
    if (!DOC_ID.test(c?.id ?? '')) return { error: 'Bad document id.' };
    // A logged workout can never be deleted: a device that lost its data must
    // not be able to take the history with it.
    if (c.data === null && !canDelete(c.id)) return { error: 'Workouts cannot be deleted.' };
    if (c.data !== null && (typeof c.data !== 'string' || c.data[0] !== '{' || c.data.length > SYNC_LIMITS.docChars)) {
      return { error: 'Bad document.' };
    }
    value.push({ id: c.id, data: c.data });
  }
  return { value };
}
