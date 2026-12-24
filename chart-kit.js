// chart-kit.js — what the Progress charts share: formats, theme colours, axes

export const DAY_MS = 864e5;
export const THIS_YEAR = new Date().getFullYear();

export const fmtDate = d => new Date(d).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', ...(new Date(d).getFullYear() !== THIS_YEAR && { year: 'numeric' }) });
export const fmtDay = d => new Date(d).toLocaleDateString('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', ...(new Date(d).getFullYear() !== THIS_YEAR && { year: 'numeric' }) });
export function fmtNum(v, decimals = 0) {
  if (v == null || Number.isNaN(v)) return '–';
  return Number(v).toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
// ── Chart styling ─────────────────────────────────────────────────────────────
export const FONT = 'Inter, system-ui, sans-serif';
// Colours follow the theme and accent (appearance.js): read from the CSS
// tokens each time a chart config is built
export let ACCENT = '#7D9B76', ACCENT_DARK = '#5C7A54', GRID = '#F0EDE8', TICK = '#B5B0AA';
export let CARD = '#FFFFFF', TOP_LINE = '#8A847C', SET_BAR = ACCENT + '38', SET_BAR_HOVER = ACCENT + '66';
export function refreshPalette() {
  const css = getComputedStyle(document.documentElement);
  // Tokens are registered colours (index.html), so they come back as rgb();
  // the charts append alpha as hex, so turn them into #rrggbb
  const hex = c => {
    const m = c.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    return m ? '#' + m.slice(1, 4).map(n => (+n).toString(16).padStart(2, '0')).join('') : c;
  };
  const v = name => hex(css.getPropertyValue(name).trim());
  ACCENT = v('--accent') || ACCENT;
  ACCENT_DARK = v('--accent-dark') || ACCENT_DARK;
  GRID = v('--border') || GRID;
  TICK = v('--text-muted') || TICK;
  TOP_LINE = v('--text-secondary') || TOP_LINE;
  CARD = v('--bg-card') || CARD;
  SET_BAR = ACCENT + '38';
  SET_BAR_HOVER = ACCENT + '66';
  tickFont.color = TICK;
}
export const TOOLTIP = {
  backgroundColor: 'rgba(44,42,39,0.96)',
  titleColor: '#FAF9F6',
  bodyColor: '#F3F1EC',
  footerColor: '#B5B0AA',
  titleFont: { size: 12, weight: '500', family: FONT },
  bodyFont: { size: 15, weight: '700', family: FONT },
  footerFont: { size: 12, weight: '400', family: FONT },
  padding: 12,
  cornerRadius: 10,
  caretPadding: 10,
  displayColors: false,
  titleMarginBottom: 6,
  footerMarginTop: 8,
  footerSpacing: 3,
};
export const tickFont = { color: TICK, font: { size: 11, family: FONT } };

// Dashed guide under the hovered point so it's clear which session is read out
export const hoverLine = {
  id: 'hoverLine',
  afterDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements?.();
    if (!active?.length) return;
    const { ctx, chartArea: { top, bottom } } = chart;
    const x = active[0].element.x;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = TICK;
    ctx.stroke();
    ctx.restore();
  }
};

// Breaks longer than this are drawn dashed and labelled
export const GAP_DAYS = 21;

// Calendar-aligned ticks (days, weeks or month starts) for a ms range
function dateTicks(min, max) {
  const span = (max - min) / DAY_MS;
  const out = [];
  if (span > 75) {
    const step = span > 400 ? 3 : span > 240 ? 2 : 1;
    const d = new Date(min); d.setDate(1); d.setHours(0, 0, 0, 0);
    for (d.setMonth(d.getMonth() + 1); d.getTime() <= max; d.setMonth(d.getMonth() + step)) out.push(d.getTime());
  } else {
    const step = span > 35 ? 14 : span > 12 ? 7 : span > 5 ? 2 : 1;
    const d = new Date(min); d.setHours(0, 0, 0, 0);
    if (step >= 7) while (d.getDay() !== 1) d.setDate(d.getDate() + 1);  // Mondays
    else d.setDate(d.getDate() + 1);
    for (; d.getTime() <= max; d.setDate(d.getDate() + step)) out.push(d.getTime());
  }
  return out;
}

// Linear x axis over timestamps, so time between sessions is to scale
export function dateAxis(xs) {
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const pad = Math.max((hi - lo) * 0.04, 1.5 * DAY_MS);
  const min = lo - pad, max = hi + pad, span = (max - min) / DAY_MS;
  return {
    type: 'linear', min, max,
    grid: { display: false },
    border: { display: false },
    afterBuildTicks: axis => { axis.ticks = dateTicks(min, max).map(value => ({ value })); },
    ticks: { ...tickFont, maxRotation: 0, autoSkip: false,
             callback: v => span > 75 ? new Date(v).toLocaleDateString('en-GB', { month: 'short' }) : fmtDate(v) },
  };
}
export const valueAxis = (decimals, extra = {}) => ({
  grid: { color: GRID },
  border: { display: false },
  ticks: { ...tickFont, maxTicksLimit: 4, callback: v => fmtNum(v, decimals) },
  ...extra,
});

// A tapped chart keeps its tooltip until you tap somewhere else
export function dismissTips(charts, e) {
  for (const c of Object.values(charts)) {
    if (e.target === c.canvas || !c.tooltip?.getActiveElements?.().length) continue;
    c.setActiveElements([]);
    c.tooltip.setActiveElements([], { x: 0, y: 0 });
    c.update('none');
  }
}
