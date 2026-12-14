// Design research for the designer: which kind of app the request is (UI UX Pro Max's 194 kinds), and what
// fits it: style, page sections, colours, a font pairing, and the mistakes people see in that kind of app.
// The data (designdata.gen.js, about 120 KB) loads only when a build is designed.
import { FONTS, THEMES, fontSpec, fontKind, contrastRatio } from './kit.js';
import { FONT_SPECS } from './fonts.gen.js';

// Words that say little about which kind of app it is.
const STOP = new Set(['app', 'apps', 'application', 'platform', 'general', 'online', 'web', 'website', 'site', 'page', 'pages', 'management',
  'system', 'tool', 'tools', 'service', 'services', 'the', 'and', 'for', 'with', 'of', 'a', 'an', 'my', 'our', 'your', 'to', 'in', 'on', 'that',
  'make', 'build', 'create', 'simple', 'small', 'new', 'me', 'please', 'want', 'need', 'using', 'use', 'mobile', 'digital', 'smart', 'modern',
  'manager', 'builder', 'guide', 'tracker', 'track', 'dashboard', 'app', 'center', 'centre', 'hub', 'portal', 'list', 'listing',
  // What almost every app does: adding, editing, searching, a table or a form say nothing about which kind it is.
  'add', 'edit', 'delete', 'remove', 'update', 'filter', 'search', 'sort', 'table', 'chart', 'form', 'data', 'sample', 'realistic',
  'order', 'login', 'log', 'sign', 'signup', 'user', 'page', 'card', 'section', 'button']);
// Everyday words for the database's words.
const SAME = { todo: 'productivity', todos: 'productivity', 'to-do': 'productivity', kanban: 'productivity', college: 'education', university: 'education',
  school: 'education school', attendance: 'education', player: 'streaming', expense: 'finance expense', budget: 'finance budget', money: 'finance',
  vet: 'veterinary', jewellery: 'jewelry', colour: 'color', cafe: 'cafe', gym: 'fitness', workout: 'fitness', workouts: 'fitness', expenses: 'expense',
  shop: 'store', ecommerce: 'commerce', movie: 'cinema', movies: 'cinema', flat: 'apartment', doctor: 'clinic', doctors: 'clinic',
  coffee: 'cafe', espresso: 'cafe', barista: 'cafe', cart: 'commerce', checkout: 'commerce', task: 'productivity', tasks: 'productivity',
  kpis: 'kpi', sales: 'kpi sales', revenue: 'kpi revenue' };
// A light stemmer, the same on both sides: photographer and photography meet at "photograph".
function stem(w) {
  if (w.length <= 4) return w;
  if (w === 'builder' || w === 'builders') return 'builder';   // "build a form" is not a form builder
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
  for (const s of ['ational', 'ations', 'ation', 'ings', 'ing', 'ers', 'er', 'ed', 'es', 's', 'y']) {
    if (w.endsWith(s) && w.length - s.length >= 4 && !(s === 's' && /ss$/.test(w))) return w.slice(0, -s.length);
  }
  return w;
}
const split = text => String(text || '').toLowerCase().replace(/[^a-z0-9-]+/g, ' ').split(' ').filter(Boolean)
  .map(w => SAME[w] || w).join(' ').replace(/-/g, ' ').split(' ').filter(Boolean);
const words = text => split(text).filter(w => !STOP.has(w)).map(stem);

let index = null;
// How rare each keyword word is: a word in many kinds of app counts less than one in few ("veterinary").
function build(data) {
  const df = new Map();
  const items = data.PRODUCTS.map(p => {
    // A keyword of several words keeps them all; one that is only a stop word is dropped.
    const phrases = p[1].map(k => { const all = split(k).map(stem); return all.length > 1 ? all : all.filter(w => !STOP.has(w)); }).filter(k => k.length);
    const name = new Set(words(p[0]));
    new Set(phrases.flat()).forEach(w => df.set(w, (df.get(w) || 0) + 1));
    return { p: p, phrases: phrases, name: name };
  });
  const n = data.PRODUCTS.length;
  return { data: data, items: items, idf: w => Math.log((n + 1) / ((df.get(w) || 0) + 0.5)) };
}

/**
 * The kind of app a request is, or null when nothing fits well. A keyword counts when all its words are in
 * the request; rarer keywords, keywords of several words and words of the kind's own name count more. A
 * match on side keywords alone ("letter" in a crossword game) needs a strong score.
 */
export function matchProduct(goal, data) {
  if (!index || index.data !== data) index = build(data);
  const have = new Set(split(goal).map(stem));
  if (!have.size) return null;
  const order = split(goal).map(stem);
  // The kind is named first; what follows a colon or "with" is the features. "A coffee shop: menu, reviews…"
  // is a cafe, not a review site, so words of the opening clause count double.
  const head = new Set(split(String(goal || '').split(/[:;(]|\s(?:with|that|where|including|which)\s/i)[0]).map(stem));
  let best = null, bestScore = 0, bestAt = Infinity;
  for (const it of index.items) {
    let score = 0, lead = 0, named = false;
    const used = new Set();
    for (const ph of it.phrases) {
      if (!ph.every(w => have.has(w))) continue;
      const fresh = ph.filter(w => !used.has(w) && !STOP.has(w));
      if (!fresh.length) continue;
      fresh.forEach(w => used.add(w));
      const inName = fresh.some(w => it.name.has(w));
      named = named || inName;
      const got = fresh.reduce((s, w) => s + index.idf(w), 0) * (ph.length > 1 ? 1.5 : 1) * (inName ? 1.5 : 1);
      score += got;
      if (fresh.some(w => head.has(w))) lead += got;
    }
    if (!named && score < 6) score = 0;
    else score += lead;
    // A tie goes to the kind whose word comes first in the request: "a yoga studio" is about yoga.
    const at = Math.min(...Array.from(used).map(w => order.indexOf(w)).filter(i => i >= 0), Infinity);
    if (score > bestScore + 0.01 || (score > 0 && Math.abs(score - bestScore) <= 0.01 && at < bestAt)) { best = it.p; bestScore = score; bestAt = at; }
  }
  return bestScore >= 2.2 ? { product: best, score: bestScore } : null;
}

const hue = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!mx || d / mx < 0.25) return -1;   // grey
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
// Forge's themes leave out purple and violet, the colours AI-made apps reach for most.
const purple = hex => { const h = hue(hex); return h >= 245 && h <= 320; };
const lum = hex => {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};

const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/**
 * The font pairing that fits the kind of app (by its name, type mood and the request), or null. Pairings
 * with a handwritten, monospace or display heading need a closer fit than plain ones.
 */
function pickPairing(p, goal, data) {
  const want = new Set(words(p[0] + ' ' + p[6] + ' ' + goal));
  let best = null, bestScore = 0;
  for (const f of data.PAIRINGS) {
    const said = new Set(words(f[3] + ' ' + f[4]));
    let score = 0;
    said.forEach(w => { if (want.has(w)) score++; });
    const kind = (FONT_SPECS[f[1]] || [])[1];
    if (kind === 'script' || kind === 'mono' || kind === 'display') score -= 1;
    if (score > bestScore) { best = f; bestScore = score; }
  }
  return bestScore >= 2 ? best : null;
}

/**
 * What the research says for a request: { product, style, pattern, sections, cta, colours, points, typeMood,
 * effects, avoid, accent, scheme, pairing: { name, heading, body, mood } }, or null when no kind of app fits.
 */
export function briefFrom(goal, data) {
  const m = matchProduct(goal, data);
  if (!m) return null;
  const p = m.product, [primary, accent, bg] = p[9];
  const pat = p[10] && data.PATTERNS[p[10]];
  // One accent for Forge's theme: the brand colour, else the call-to-action colour; never purple or grey,
  // and readable on the palette's own background (3:1, like any control).
  const pick = [primary, accent].find(c => c && !purple(c) && hue(c) >= 0 && (!bg || contrast(c, bg) >= 3)) || null;
  const f = pickPairing(p, goal, data);
  return {
    product: p[0], style: p[2], pattern: p[10] || p[3], sections: pat ? pat[0] : '', cta: pat ? pat[1] : '',
    colours: p[4], points: p[5], typeMood: p[6], effects: p[7], avoid: p[8],
    accent: pick, scheme: bg ? (lum(bg) < 0.2 ? 'dark' : 'light') : '',
    pairing: f ? { name: f[0], heading: f[1], body: f[2], mood: f[3] } : null
  };
}

/** The brief for a request; null when no kind of app fits or the data can't load. */
export async function designBrief(goal) {
  try { return briefFrom(goal, await import('./designdata.gen.js')); } catch (e) { return null; }
}

/** Fonts the designer may pick for this request: Forge's own and the research pairing's. */
export function briefFonts(brief) {
  const extra = brief && brief.pairing ? [brief.pairing.heading, brief.pairing.body].filter(f => !FONTS[f] && FONT_SPECS[f]) : [];
  return Object.keys(FONTS).concat(extra.filter((f, i) => extra.indexOf(f) === i));
}

/** The research section of the designer's prompt (shorter for small models). */
export function researchPrompt(brief, tier) {
  if (!brief) return '';
  const small = tier === 'small';
  const lines = ['# Design research for this kind of app',
    'From a design database (UI UX Pro Max). The closest kind of app: ' + brief.product + '. Use what fits this request; Forge\'s rules come first.'];
  if (brief.style) lines.push('- Style that fits: ' + brief.style + '.');
  if (brief.sections && !small) lines.push('- If it is a page people read (landing, product, event): ' + brief.pattern + ': ' + brief.sections + '. Main button: ' + brief.cta + '.');
  else if (brief.pattern && !small) lines.push('- Page pattern: ' + brief.pattern + '.');
  if (brief.colours) lines.push('- Colour mood: ' + brief.colours + (brief.scheme ? ' (usually ' + brief.scheme + ')' : '') + '.' +
    (brief.accent ? ' Suggested accent: ' + brief.accent + ' (use it in the ACCENT line if it suits the theme).' : ''));
  if (brief.pairing) lines.push('- Fonts that fit: ' + brief.pairing.heading + ' for headings, ' + brief.pairing.body + ' for text (' + brief.pairing.name + ': ' + brief.pairing.mood + ').');
  else if (brief.typeMood) lines.push('- Type: ' + brief.typeMood + '.');
  if (brief.points && !small) lines.push('- What this kind of app needs: ' + brief.points);
  if (brief.effects && !small) lines.push('- Motion: ' + brief.effects + ' (subtle, one moment at most).');
  if (brief.avoid) lines.push('- Avoid: ' + brief.avoid + '.');
  return lines.join('\n');
}

/**
 * The design with the research added: a note for DESIGN.md (every step and the reviewer keep to it), the
 * research's fonts and accent when the designer's answer was unusable (fallback), and never a suggested
 * accent that is hard to read on the chosen theme (3:1 against its background).
 */
export function withResearch(design, brief, fallback) {
  if (!brief) return design;
  const d = Object.assign({}, design, { research: { product: brief.product, style: brief.style, avoid: brief.avoid, points: brief.points } });
  const bg = (THEMES[d.theme] || THEMES.midnight).bg;
  if (fallback && brief.pairing) {
    if (fontSpec(brief.pairing.heading)) d.heading = brief.pairing.heading;
    if (fontSpec(brief.pairing.body) && fontKind(brief.pairing.body) === 'sans') d.body = brief.pairing.body;
  }
  if (fallback && brief.accent && !d.accent && contrastRatio(brief.accent, bg) >= 3) d.accent = brief.accent;
  if (d.accent && brief.accent && d.accent.toLowerCase() === brief.accent && contrastRatio(d.accent, bg) < 3) d.accent = null;
  return d;
}
