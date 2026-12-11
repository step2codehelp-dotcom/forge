// The Forge deck theme, shared by the Slides tab, the PDF and the PowerPoint file, so all three
// look the same. Each slide gets a layout from its content: a dark title slide, cards for two to
// four short points, big figures when every point starts with a number, a chart, or a list.

export const THEME = {
  ink: '1C1917', ink2: '44403C', muted: '78716C', line: 'E7E2DA', tint: 'FAF7F2', blush: 'FCEEE7',
  ember: 'E8552A', amber: 'F59E0B', night: '171311', nightText: 'F5F0EA', nightMuted: 'B8AEA4',
  serif: 'Georgia', sans: 'Segoe UI'
};

export const plain = s => String(s == null ? '' : s).replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();

// "**Use of funds:** 40% plant" or "Use of funds: 40% plant" -> {label, text}
const LABEL_BOLD = /^\*\*([^*]{2,48}?)\*\*\s*[:\-–—]?\s*(.*)$/;
const LABEL_COLON = /^([A-Z0-9₹$€£][^:]{1,40}):\s+(.+)$/;
export function labelOf(text) {
  const t = String(text || '').trim();
  const m = LABEL_BOLD.exec(t) || LABEL_COLON.exec(plain(t));
  return m ? { label: plain(m[1]).replace(/[:\s]+$/, ''), text: plain(m[2]) } : { label: '', text: plain(t) };
}

// A point that starts with a figure: "₹500M equity for a 20% stake" -> {big: "₹500M", label: "equity for a 20% stake"}
const FIG = /^([~≈<>+]?\s?[₹$€£¥]?\s?\d[\d,.]*\s?(?:%|x|×|k|K|M|B|bn|million|billion|trillion|lakh|crore|cr|Cr|GW|MW|GWh|kWh|years?|yrs?|months?|days?|hours?|mins?)?\+?)(?:\s*[:\-–—]\s*|\s+)(.{3,})$/;
export function figureOf(text) {
  const m = FIG.exec(plain(text));
  if (!m) return null;
  const big = m[1].trim().replace(/([₹$€£¥~≈<>+])\s+/g, '$1').replace(/\s+/g, ' ');
  return big.length <= 10 ? { big: big, label: m[2].replace(/^[:\-–—]\s*/, '') } : null;
}

// A figure anywhere in a point: "$100B", "150%", "₹1.5 lakh", "30M+" (not a bare year).
const ANYFIG = /([₹$€£¥]\s?\d[\d,.]*\s?(?:k|K|M|B|bn|million|billion|trillion|lakh|crore|cr|Cr)?\+?|\d[\d,.]*\s?(?:%|x|×|k|K|M|B|bn|million|billion|trillion|lakh|crore|Cr|GW|MW|GWh)\+?)(?![\w])/;
const short = (t, n) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t);
/** The point to show big beside a list: {big, label} or null. */
export function keyFigure(s) {
  for (const b of s.bullets || []) {
    const t = plain(b), m = ANYFIG.exec(t);
    if (!m) continue;
    const big = m[1].trim().replace(/([₹$€£¥])\s+/, '$1').replace(/\s+/g, ' ');
    if (big.length > 10) continue;
    const l = labelOf(b);
    return { big: big, label: l.label ? short(l.label, 40) : 'Key figure', text: short(l.text || t, 110) };
  }
  return null;
}
// A roadmap point: "Q1 2027: launch", "**Phase 2** – expand", "2028: 10 cities".
const WHEN = /^(Q[1-4]\s*(?:FY)?\s*'?\d{2,4}|H[12]\s*'?\d{2,4}|(?:FY\s*)?\d{4}(?:\s*[-–]\s*\d{2,4})?|(?:Phase|Step|Stage|Month|Year|Week|Day|Wave)\s*\d+)\s*[:\-–—]\s*(.{2,})$/i;
export function whenOf(text) {
  const m = WHEN.exec(plain(text));
  return m ? { when: m[1].replace(/\s+/g, ' '), text: m[2] } : null;
}
const AGENDA = /^(agenda|contents|table of contents|outline|what we'?ll cover|today'?s agenda|overview of (?:the )?deck)$/i;
const CLOSING = /thank|closing|question|contact|get in touch|join us|next steps|let'?s talk/i;
/** 'title' | 'chart' | 'agenda' | 'timeline' | 'figures' | 'split' | 'cards' | 'list' */
export function slideLayout(s) {
  if (s.type === 'title') return 'title';
  if (s.type === 'chart' && s.bars && s.bars.length) return 'chart';
  if (s.type === 'stats' && s.stats && s.stats.length) return 'figures';
  const b = s.bullets || [], paras = s.paras || [];
  if (AGENDA.test(plain(s.title)) && b.length >= 3 && b.length <= 8) return 'agenda';
  if (b.length >= 3 && b.length <= 6 && b.every(x => whenOf(x))) return 'timeline';
  if (b.length >= 2 && b.length <= 4 && b.every(x => figureOf(x))) return 'figures';
  if (!paras.length && b.length >= 4 && b.length <= 5 && b.every(x => plain(x).length <= 150) && keyFigure(s)) return 'split';
  if (!paras.length && b.length >= 2 && b.length <= 3 && b.every(x => plain(x).length <= 130)) return 'cards';
  if (!paras.length && b.length === 4 && b.every(x => plain(x).length <= 90)) return 'cards';
  if (!paras.length && b.length === 3 && keyFigure(s)) return 'split';
  return 'list';
}
/** Where the title, the one-line lead under it, and the body go (in slide widths). */
export function headBox(s) {
  const tl = Math.max(1, Math.min(2, Math.ceil(plain(s.title).length / 46)));
  const lead = plain(s.lead || '');
  const leadTop = 6.6 + tl * 3.75 + 1.1;
  const ll = lead ? Math.max(1, Math.min(2, Math.ceil(lead.length / 100))) : 0;
  return { titleLines: tl, lead: lead, leadTop: leadTop, leadLines: ll, bodyTop: lead ? Math.max(18.5, leadTop + ll * 2.25 + 2) : Math.max(16.5, 6.6 + tl * 3.75 + 3) };
}
/** The layout at a position: a short closing slide at the end is laid out like the title slide. */
export function layoutAt(s, i, n) {
  const lay = slideLayout(s);
  const ls = (s.bullets || []).concat(s.paras || []);
  if (lay !== 'title' && lay !== 'chart' && isDark(s, i, n) && ls.length <= 4 && ls.every(b => plain(b).length <= 100)) return 'closing';
  return lay;
}
/** The lines under a closing slide's title. */
export const closingLines = s => [s.lead].concat(s.bullets || [], s.paras || []).filter(Boolean).map(plain);
// Heights (in slide widths) from how much text there is, so short points get compact cards.
const lines = (t, perLine) => Math.max(1, Math.ceil(plain(t).length / Math.max(8, perLine)));
const clamp = (v, lo, hi) => Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;
/** Cards: {cols, w, h} for each card. */
export function cardBox(s, room) {
  const b = s.bullets || [], q = b.length === 4, cols = q ? 2 : b.length, w = (88.75 - 2.25 * (cols - 1)) / cols;
  const textW = q ? w - 9.7 : w - 4.5, cpl = textW / (q ? 0.74 : 0.79);
  const need = Math.max(...b.map(x => { const l = labelOf(x); return (l.label ? lines(l.label, textW / 0.88) * 2.3 + 0.5 : 0) + lines(l.text, cpl) * (q ? 2.1 : 2.25); }));
  const max = room || 32.25;
  // Cards grow to fill most of the room under the title, so a slide never looks half empty.
  const qmax = Math.min(14.625, (max - 2.25) / 2);
  return { q: q, cols: cols, w: w, h: q ? clamp(Math.max(need + 4.6, qmax * 0.85), 9.5, qmax) : clamp(Math.max(need + 10.3, max * 0.72), 15, Math.min(24.75, max)) };
}
/** Figure tiles: {w, h}. */
export function figBox(f, room) {
  const m = f.length, w = (88.75 - 2.25 * (m - 1)) / m, max = room || 32.25;
  const need = Math.max(...f.map(x => lines(x[1], (w - 4.8) / 0.79))) * 2.2;
  return { w: w, h: clamp(Math.max(need + (m === 4 ? 3.75 : 4.58) + 7, max * 0.66), 14, Math.min(22, max - 5)) };
}
/** A dark slide: the title slide, and a closing slide at the end. */
export const isDark = (s, i, n) => s.type === 'title' || (n > 2 && i === n - 1 && CLOSING.test(plain(s.title)));
/** The small line above the title: the slide's own kicker, or its number. */
export const kickerOf = (s, i) => (s.kicker ? plain(s.kicker) : i > 0 ? String(i).padStart(2, '0') : '');
/** Figures for the figures layout: [[big, label]]. */
export const figuresOf = s => (s.type === 'stats' ? s.stats.map(x => [plain(x[0]), plain(x[1])]) : (s.bullets || []).map(b => { const f = figureOf(b); return [f.big, f.label]; }));
/** How full a list slide is: 0 normal, 1 dense, 2 very dense (smaller text). */
export function density(s) {
  const b = s.bullets || [];
  const n = b.concat(s.paras || []).reduce((a, x) => a + plain(x).length + 30, 0);
  return n > 560 ? 2 : n > 400 ? 1 : b.length <= 4 && n < 300 ? -1 : 0;
}
/** Two columns for five or six short points. */
export const twoCols = s => (s.bullets || []).length >= 5 && (s.bullets || []).every(x => plain(x).length <= 70);
