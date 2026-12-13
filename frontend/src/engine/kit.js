// Forge UI: the design kit every new project starts with, so even a small model's app looks
// finished. The kit (forge-ui.css) styles plain elements and common class names; a theme
// (theme.css) sets its colours, fonts and corners. The designer agent picks the theme and
// writes DESIGN.md; ensureKit() keeps the kit linked whatever the model writes.
//
// Every rule in the kit uses :where(), so it has no specificity: the app's own CSS always wins.

export const KIT_FILE = 'forge-ui.css';
export const THEME_FILE = 'theme.css';
export const DESIGN_FILE = 'DESIGN.md';

// --------------------------------------------------------------------------------- themes
// Base colours only; the kit derives hover and soft colours from them. One accent per theme, and
// no purple, violet or cyan-on-dark: the colours AI-made apps reach for most (Impeccable's list,
// github.com/pbakaus/impeccable). accent2 is the accent's hover shade. Every pair meets WCAG AA:
// text 7:1, muted text and button text 4.5:1 (tests/look.test.mjs checks it).
export const THEMES = {
  midnight: { name: 'Midnight', desc: 'cool near-black, one clear blue accent. Night-time and focus tools: music, developer tools, dashboards used in the dark', scheme: 'dark', heading: 'Plus Jakarta Sans', body: 'Inter',
    bg: '#0d1117', surface: '#151b23', surface2: '#1c232d', border: 'rgba(200,215,235,.1)', text: '#e9edf2', text2: '#b3bcc7', text3: '#8b96a3',
    accent: '#4d94ff', accent2: '#6ea8ff', accentText: '#07111f', accentInk: '#7cb1ff' },
  ember: { name: 'Ember', desc: 'warm espresso black, orange accent. Evenings and energy: games, events, nightlife', scheme: 'dark', heading: 'Sora', body: 'DM Sans',
    bg: '#14110f', surface: '#1d1916', surface2: '#26211d', border: 'rgba(255,225,200,.1)', text: '#f5efe9', text2: '#c9bdb2', text3: '#9d9084',
    accent: '#ff8a3d', accent2: '#ffa263', accentText: '#1f0f04', accentInk: '#ffaa70' },
  forest: { name: 'Forest', desc: 'deep green-black, fresh green accent. Workouts, habits and money saved, used morning or night', scheme: 'dark', heading: 'Manrope', body: 'Manrope',
    bg: '#0c1310', surface: '#131c17', surface2: '#1a251f', border: 'rgba(200,240,215,.1)', text: '#e9f3ed', text2: '#b0c4b8', text3: '#87a093',
    accent: '#3ccf8a', accent2: '#5fdba0', accentText: '#04190f', accentInk: '#6ee0a8' },
  rose: { name: 'Rose', desc: 'dark wine, rose-pink accent, elegant serif headings. Love letters, gifts, weddings, personal pages', scheme: 'dark', heading: 'Playfair Display', body: 'DM Sans',
    bg: '#160f12', surface: '#20171b', surface2: '#2a1e24', border: 'rgba(255,210,225,.1)', text: '#f8eef1', text2: '#d3bcc4', text3: '#a8909a',
    accent: '#ff6b8f', accent2: '#ff8aa7', accentText: '#2a0710', accentInk: '#ff97b0' },
  graphite: { name: 'Graphite', desc: 'black and white, quiet and sharp. Developer tools, terminals, minimal dashboards', scheme: 'dark', heading: 'Space Grotesk', body: 'Inter',
    bg: '#0b0b0c', surface: '#141416', surface2: '#1b1b1e', border: 'rgba(255,255,255,.09)', text: '#f4f4f5', text2: '#b9b9c0', text3: '#8e8e97',
    accent: '#f4f4f5', accent2: '#d4d4d8', accentText: '#0b0b0c', accentInk: '#e4e4e7' },
  paper: { name: 'Paper', desc: 'warm cream, terracotta accent, editorial serif headings. Reading and writing in daylight: notes, journals, blogs, recipes, books', scheme: 'light', heading: 'Fraunces', body: 'Inter',
    bg: '#faf6f0', surface: '#ffffff', surface2: '#f3ede4', border: 'rgba(70,45,20,.13)', text: '#2a211b', text2: '#5c4f45', text3: '#76685d',
    accent: '#b9471c', accent2: '#9e3b15', accentText: '#ffffff', accentInk: '#a33f18' },
  sky: { name: 'Sky', desc: 'clean cool white, confident blue accent. Daytime work: business apps, school, clinics, bookings, finance', scheme: 'light', heading: 'Plus Jakarta Sans', body: 'Inter',
    bg: '#f6f8fb', surface: '#ffffff', surface2: '#eef2f7', border: 'rgba(16,40,80,.12)', text: '#101828', text2: '#475467', text3: '#5f6b7c',
    accent: '#1f6feb', accent2: '#1858c4', accentText: '#ffffff', accentInk: '#1a5fd0' },
  sage: { name: 'Sage', desc: 'soft green-grey, deep green accent. Calm daytime apps: health, plants, meditation, nutrition', scheme: 'light', heading: 'Outfit', body: 'DM Sans',
    bg: '#f5f7f3', surface: '#ffffff', surface2: '#ebf0e8', border: 'rgba(25,50,35,.12)', text: '#17231c', text2: '#46574c', text3: '#5d6e63',
    accent: '#2d7a55', accent2: '#236445', accentText: '#ffffff', accentInk: '#256a49' },
  citrus: { name: 'Citrus', desc: 'warm white, orange accent. Food, cafes, menus, shops and events in daylight', scheme: 'light', heading: 'Sora', body: 'DM Sans',
    bg: '#fffaf4', surface: '#ffffff', surface2: '#fbf0e3', border: 'rgba(90,50,15,.13)', text: '#261a10', text2: '#5c4a3b', text3: '#77644f',
    accent: '#c2410c', accent2: '#a3370a', accentText: '#ffffff', accentInk: '#a8390b' },
  candy: { name: 'Candy', desc: 'light blush, magenta-pink accent, rounded and playful. Kids, parties, quizzes, fun tools', scheme: 'light', heading: 'Poppins', body: 'Nunito',
    bg: '#fff7fa', surface: '#ffffff', surface2: '#fdedf3', border: 'rgba(150,20,80,.12)', text: '#2b1020', text2: '#664556', text3: '#7f5f70',
    accent: '#c81e6a', accent2: '#a8185a', accentText: '#ffffff', accentInk: '#b01a5d' },
  mono: { name: 'Mono', desc: 'light, black and white, lots of space. Portfolios, studios, minimal landing pages', scheme: 'light', heading: 'Space Grotesk', body: 'Inter',
    bg: '#fafafa', surface: '#ffffff', surface2: '#f2f2f3', border: 'rgba(0,0,0,.1)', text: '#0a0a0b', text2: '#4b4b53', text3: '#64646d',
    accent: '#111113', accent2: '#2c2c31', accentText: '#ffffff', accentInk: '#111113' }
};
export const THEME_IDS = Object.keys(THEMES);
// Google Fonts the designer may pick, with the weights the kit uses.
export const FONTS = {
  'Inter': 'Inter:wght@400;500;600;700', 'DM Sans': 'DM+Sans:wght@400;500;600;700', 'Manrope': 'Manrope:wght@400;500;600;700;800',
  'Plus Jakarta Sans': 'Plus+Jakarta+Sans:wght@400;500;600;700;800', 'Outfit': 'Outfit:wght@400;500;600;700', 'Sora': 'Sora:wght@400;500;600;700',
  'Space Grotesk': 'Space+Grotesk:wght@400;500;600;700', 'Poppins': 'Poppins:wght@400;500;600;700', 'Nunito': 'Nunito:wght@400;500;600;700;800',
  'Playfair Display': 'Playfair+Display:wght@500;600;700', 'Fraunces': 'Fraunces:wght@400;500;600;700', 'Cormorant Garamond': 'Cormorant+Garamond:wght@500;600;700',
  'Lora': 'Lora:wght@400;500;600;700'
};
const SERIF = new Set(['Playfair Display', 'Fraunces', 'Cormorant Garamond', 'Lora']);
const stack = f => '"' + f + '", ' + (SERIF.has(f) ? 'Georgia, "Times New Roman", serif' : 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif');
const CORNERS = { soft: [8, 12, 16], round: [12, 16, 22], sharp: [4, 6, 8] };   // card radius 12-16px

/**
 * Theme for an app when no designer answer is usable: picked from the words of the request, by
 * where and when people use the app (a kitchen in daylight is light, a music app at night is dark).
 */
export function pickTheme(goal) {
  const g = String(goal || '').toLowerCase();
  const wantsLight = /\blight (theme|mode|look|background)\b|\bwhite background\b/.test(g), wantsDark = /\bdark (theme|mode|look|background)\b/.test(g);
  const rules = [   // [words, usual theme, the other scheme's theme]
    [/\b(love|lover|romantic|valentine|wedding|anniversary|girlfriend|boyfriend|wife|husband|proposal|gift|birthday|letter|crush|my (dear|darling))\b/, 'rose', 'candy'],
    [/\b(kid|kids|child|children|party|quiz|fun|emoji|cartoon|toy)\b/, 'candy', 'ember'],
    [/\b(game|games|arcade|esports|nightlife|club|concert|event|events|ticket|tickets)\b/, 'ember', 'citrus'],
    [/\b(note|notes|journal|diary|blog|recipe|recipes|book|books|reading|writing|poem|story|article|magazine)\b/, 'paper', 'midnight'],
    [/\b(health|fitness|workout|gym|habit|habits|garden|plant|plants|eco|meditation|yoga|nutrition|water|sleep)\b/, 'sage', 'forest'],
    [/\b(food|restaurant|cafe|coffee|bakery|menu|pizza|shop|store|grocery)\b/, 'citrus', 'ember'],
    [/\b(music|playlist|podcast|space|planet|star|stars|movie|movies|cinema)\b/, 'midnight', 'sky'],
    [/\b(travel|trip|weather|ocean|beach)\b/, 'sky', 'midnight'],
    [/\b(portfolio|agency|studio|resume|cv|minimal|photographer|architecture)\b/, 'mono', 'graphite'],
    [/\b(developer|api|terminal|code|devtool|log|logs)\b/, 'graphite', 'mono'],
    [/\b(dashboard|admin|analytics|crm|attendance|school|college|student|inventory|invoice|hr|employee|booking|clinic|hospital|report)\b/, 'sky', 'midnight'],
    [/\b(finance|bank|budget|expense|expenses|crypto|stock|money|wallet|trading)\b/, 'sky', 'forest']
  ];
  const of = (ids, scheme) => ids.find(id => THEMES[id].scheme === scheme);
  for (const [re, usual, other] of rules) {
    if (!re.test(g)) continue;
    if (wantsLight) return of([usual, other], 'light') || 'sky';
    if (wantsDark) return of([usual, other], 'dark') || 'midnight';
    return usual;
  }
  return wantsLight ? 'sky' : 'midnight';
}

/** The design a build uses: { theme, heading, body, corners, accent, mood, layout[], details[], signature }. */
export function defaultDesign(goal) {
  const id = pickTheme(goal), t = THEMES[id];
  return { theme: id, heading: t.heading, body: t.body, corners: 'soft', accent: null, mood: '', layout: [], details: [], signature: '', fromModel: false };
}

/** Read the designer's answer. Anything missing or invalid falls back to defaultDesign(goal). */
export function parseDesign(text, goal) {
  const d = defaultDesign(goal), s = String(text || '').replace(/\r/g, '');
  const line = re => { const m = re.exec(s); return m ? m[1].replace(/[*`_]/g, '').trim() : ''; };
  const theme = line(/^[\s*-]*THEME\s*:\s*(.+)$/im).toLowerCase().split(/[\s(,]/)[0];
  if (THEMES[theme]) { d.theme = theme; d.heading = THEMES[theme].heading; d.body = THEMES[theme].body; d.fromModel = true; }
  const font = v => Object.keys(FONTS).find(f => f.toLowerCase() === v.toLowerCase().replace(/["']/g, '').trim());
  const hf = font(line(/^[\s*-]*HEADING FONT\s*:\s*(.+)$/im)), bf = font(line(/^[\s*-]*BODY FONT\s*:\s*(.+)$/im));
  if (hf) d.heading = hf;
  if (bf && !SERIF.has(bf)) d.body = bf;
  const corners = line(/^[\s*-]*CORNERS\s*:\s*(.+)$/im).toLowerCase().split(/\W/)[0];
  if (CORNERS[corners]) d.corners = corners;
  const accent = line(/^[\s*-]*ACCENT\s*:\s*(#[0-9a-f]{6})\b/im);
  if (accent) d.accent = accent.toLowerCase();
  d.mood = line(/^[\s*-]*MOOD\s*:\s*(.+)$/im).slice(0, 120);
  d.signature = line(/^[\s*-]*SIGNATURE\s*:\s*(.+)$/im).slice(0, 400);
  const list = name => {
    const m = new RegExp('^[\\s*#-]*' + name + '\\s*:?\\s*$([\\s\\S]*?)(?=^[\\s*#-]*[A-Z][A-Z ]{2,}\\s*:|$(?![\\s\\S]))', 'im').exec(s);
    return m ? m[1].split('\n').map(x => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(x => x && x.length > 2).slice(0, 10).map(x => x.slice(0, 300)) : [];
  };
  d.layout = list('LAYOUT');
  d.details = list('DETAILS');
  return d;
}

/** Button text for a custom accent: white when it reads at 4.5:1, otherwise near-black. */
function onAccent(hex) {
  const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const l = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  return 1.05 / (l + 0.05) >= 4.5 ? '#ffffff' : '#0b0b0c';
}

/** theme.css for a design. */
export function themeCss(design) {
  const d = design || defaultDesign(''), t = THEMES[d.theme] || THEMES.midnight;
  const accent = d.accent || t.accent, accent2 = d.accent ? 'color-mix(in srgb, ' + d.accent + ' 84%, ' + (t.scheme === 'dark' ? '#fff' : '#000') + ')' : t.accent2;
  const r = CORNERS[d.corners] || CORNERS.soft;
  const dark = t.scheme === 'dark';
  return [
    '/* Theme: ' + t.name + '. Forge UI (forge-ui.css) reads these variables. Change colours, fonts and corners here. */',
    ':root {',
    '  --scheme: ' + t.scheme + ';',
    '  --bg: ' + t.bg + ';', '  --surface: ' + t.surface + ';', '  --surface-2: ' + t.surface2 + ';', '  --border: ' + t.border + ';',
    '  --text: ' + t.text + ';', '  --text-2: ' + t.text2 + ';', '  --text-3: ' + t.text3 + ';',
    '  --accent: ' + accent + ';', '  --accent-2: ' + accent2 + ';', '  --accent-text: ' + (d.accent ? onAccent(d.accent) : t.accentText) + ';', '  --accent-ink: ' + (d.accent ? 'color-mix(in srgb, ' + d.accent + (dark ? ' 70%, #fff)' : ' 60%, #000)') : t.accentInk) + ';',
    '  --ok: ' + (dark ? '#4ade80' : '#15803d') + ';', '  --warn: ' + (dark ? '#fbbf24' : '#b45309') + ';', '  --err: ' + (dark ? '#f87171' : '#dc2626') + ';',
    '  --shadow-color: ' + (dark ? 'rgba(0, 0, 0, .45)' : 'rgba(16, 24, 40, .09)') + ';',
    '  --font: ' + stack(d.body) + ';',
    '  --font-heading: ' + stack(d.heading) + ';',
    '  --r-sm: ' + r[0] + 'px;', '  --r: ' + r[1] + 'px;', '  --r-lg: ' + r[2] + 'px;',
    '}', ''
  ].join('\n');
}

/** The Google Fonts stylesheet for a design. */
export function fontsHref(design) {
  const d = design || defaultDesign('');
  const fams = Array.from(new Set([d.heading, d.body].filter(f => FONTS[f])));
  return 'https://fonts.googleapis.com/css2?' + fams.map(f => 'family=' + FONTS[f]).join('&') + '&display=swap';
}

/** DESIGN.md: the designer's plan, sent with every request so every step matches. */
export function designMd(design, goal) {
  const d = design, t = THEMES[d.theme] || THEMES.midnight;
  const out = ['# DESIGN.md', '', 'How this app looks. Forge sends this file with every request, so every step and every model keeps the same look. Edit it any time.', '',
    '## Theme', '',
    '- ' + t.name + ' (' + t.scheme + '): ' + t.desc + '. Colours, fonts and corners live in `theme.css`.',
    '- Fonts: ' + d.heading + ' for headings, ' + d.body + ' for text.',
    '- Corners: ' + d.corners + '.' + (d.accent ? ' Accent colour: ' + d.accent + '.' : '')];
  if (d.mood) out.push('- Mood: ' + d.mood + '.');
  out.push('', '## Layout', '');
  (d.layout.length ? d.layout : ['A sticky `.header` with the app name and the main action', 'The main content in a `.container`: rows in a `.list` or cards in a `.grid`', 'An `.empty` state that says what to do first when there is nothing to show yet'])
    .forEach(x => out.push('- ' + x));
  if (d.details.length) { out.push('', '## Details', ''); d.details.forEach(x => out.push('- ' + x)); }
  if (d.signature) out.push('', '## Signature touch', '', d.signature);
  out.push('', '## Rules', '',
    '- Build with Forge UI (`forge-ui.css`): plain elements already look finished, and its classes cover layout, cards, buttons, lists, badges, alerts, empty states and loading.',
    '- Colours, fonts, corners and shadows only through the theme variables (`var(--accent)`, `var(--surface)`, `var(--r)`...). Never hard-code colours.',
    '- Do not edit `forge-ui.css`. Change the look in `theme.css`; app-specific styles go in the app\'s own CSS file.',
    '- Every list has an empty state, every load a spinner or skeleton, every error a clear `.alert.error`. Real text, no placeholders.',
    '- Icons from Forge UI (`<i class="icon icon-plus" aria-hidden="true"></i>`), never emoji or symbols. One accent; no glows, glass blur, gradient text or eyebrow labels.', '');
  return out.join('\n');
}

// Model size lives in tier.js, so the admin console can use it without the kit's CSS.
export { modelTier } from './tier.js';

// --------------------------------------------------------------------------------- linking
/** Where the kit lives in a project, or null when the project has no kit. */
export function kitPaths(files) {
  const f = files || {};
  for (const dir of ['frontend/src/', 'client/src/', 'src/', 'frontend/', 'client/', '']) {
    if (f[dir + KIT_FILE] != null) return { dir: dir, kit: dir + KIT_FILE, theme: dir + THEME_FILE };
  }
  return null;
}
export const hasKit = files => !!kitPaths(files);

/** Kit files for a new project. React templates keep CSS next to main.jsx; others in frontend/. */
export function kitFiles(template, design) {
  const dir = /^react/.test(template || '') ? 'frontend/src/' : 'frontend/';
  const out = {};
  out[dir + KIT_FILE] = KIT_CSS;
  out[dir + THEME_FILE] = themeCss(design);
  return out;
}

const FONT_LINK_RE = /[ \t]*<link[^>]*data-forge-fonts[^>]*>\s*/i;
/**
 * Keep the kit, the theme and the fonts linked, whatever the model rewrote. Returns the paths it
 * changed (none when everything is already linked). Changes `files` in place.
 */
export function ensureKit(files, design) {
  const k = kitPaths(files);
  if (!k) return [];
  const changed = [];
  if (files[k.theme] == null) { files[k.theme] = themeCss(design); changed.push(k.theme); }
  // React: main.jsx imports the kit first, so the app's own CSS comes after it.
  const main = ['main.jsx', 'main.tsx', 'index.jsx', 'index.tsx', 'main.js'].map(n => k.dir + n).find(p => files[p] != null);
  if (main && /src\/$/.test(k.dir)) {
    let src = files[main];
    const has = n => new RegExp('import\\s+[\'"]\\./' + n.replace('.', '\\.') + '[\'"]').test(src);
    if (!has(KIT_FILE) || !has(THEME_FILE)) {
      src = src.replace(/^[ \t]*import\s+['"]\.\/(?:forge-ui|theme)\.css['"];?[ \t]*\r?\n/gm, '');
      files[main] = "import './" + KIT_FILE + "';\nimport './" + THEME_FILE + "';\n" + src;
      changed.push(main);
    }
  }
  // The HTML page: fonts for every project, and the kit links for projects without a bundler.
  const html = ['index.html', '../index.html'].map(n => joinPath(k.dir, n)).find(p => p != null && files[p] != null);
  if (html) {
    let h = files[html];
    const before = h;
    const href = fontsHref(design || designFromTheme(files[k.theme]));
    const fontTag = '  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n    <link rel="stylesheet" href="' + href.replace(/&/g, '&amp;') + '" data-forge-fonts>\n  ';
    if (FONT_LINK_RE.test(h)) {
      const cur = /href\s*=\s*"([^"]*)"[^>]*data-forge-fonts/i.exec(h);
      if (cur && cur[1].replace(/&amp;/g, '&') !== href) h = h.replace(/(href\s*=\s*")[^"]*("[^>]*data-forge-fonts)/i, '$1' + href.replace(/&/g, '&amp;') + '$2');
    } else if (/<\/head>/i.test(h)) {
      h = h.replace(/<\/head>/i, m => fontTag + m);
    }
    if (!/src\/$/.test(k.dir) || !main) {
      const rel = n => relPath(html, k.dir + n);
      const linked = n => new RegExp('<link[^>]+href\\s*=\\s*["\'](?:\\./)?' + rel(n).replace(/[.]/g, '\\.') + '["\']', 'i').test(h);
      const tags = [KIT_FILE, THEME_FILE].filter(n => !linked(n)).map(n => '<link rel="stylesheet" href="' + rel(n) + '">');
      if (tags.length) {
        const firstCss = /<link[^>]+rel\s*=\s*["']?stylesheet["']?[^>]*>/i.exec(h.replace(FONT_LINK_RE, m => ' '.repeat(m.length)));
        if (firstCss) h = h.slice(0, firstCss.index) + tags.join('\n    ') + '\n    ' + h.slice(firstCss.index);
        else if (/<\/head>/i.test(h)) h = h.replace(/<\/head>/i, m => '  ' + tags.join('\n    ') + '\n  ' + m);
      }
    }
    if (h !== before) { files[html] = h; changed.push(html); }
  }
  return changed;
}

function joinPath(dir, rel) {
  const parts = dir.split('/').filter(Boolean);
  for (const p of rel.split('/')) { if (p === '..') { if (!parts.length) return null; parts.pop(); } else if (p && p !== '.') parts.push(p); }
  return parts.join('/');
}
function relPath(from, to) {
  const a = from.split('/').slice(0, -1), b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return '../'.repeat(a.length - i) + b.slice(i).join('/');
}
/** The design a theme.css was made from (theme id and fonts), for projects reopened later. */
function designFromTheme(css) {
  const s = String(css || '');
  const name = (/Theme:\s*([A-Za-z]+)/.exec(s) || [])[1] || '';
  const id = THEME_IDS.find(k => THEMES[k].name.toLowerCase() === name.toLowerCase()) || 'midnight';
  const font = v => { const m = new RegExp('--' + v + ':\\s*"([^"]+)"').exec(s); return m && FONTS[m[1]] ? m[1] : null; };
  return { theme: id, heading: font('font-heading') || THEMES[id].heading, body: font('font') || THEMES[id].body, corners: 'soft', accent: null };
}

// --------------------------------------------------------------------------------- icons
// One set of line icons in one stroke and weight, drawn for Forge, so apps never use emoji or
// symbols as icons. Use: <i class="icon icon-plus" aria-hidden="true"></i>. Each is a CSS mask,
// so it takes the text colour.
const DOT = (x, y, r) => '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 1.25) + '" fill="#000" stroke="none"/>';
export const ICONS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  filter: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  more: DOT(5.5, 12, 1.6) + DOT(12, 12, 1.6) + DOT(18.5, 12, 1.6),
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  heart: '<path d="M12 20.5 4.6 13.2a4.8 4.8 0 0 1 6.8-6.8l.6.6.6-.6a4.8 4.8 0 0 1 6.8 6.8z"/>',
  star: '<path d="M12 3.5l2.3 5.8 6.3.4-4.9 4 1.6 6.1-5.3-3.4-5.3 3.4 1.6-6.1-4.9-4 6.3-.4z"/>',
  bookmark: '<path d="M6.5 3.5h11V21L12 16.5 6.5 21z"/>',
  home: '<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15V15H9v5.5H5.5A1.5 1.5 0 0 1 4 19z"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
  message: '<path d="M20.5 12a8.5 8.5 0 0 1-12.3 7.6L3.5 21l1.4-4.5A8.5 8.5 0 1 1 20.5 12z"/>',
  send: '<path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5-7.5-4z"/>',
  phone: '<path d="M5 4h3.5l1.8 4.5-2.3 1.5a11 11 0 0 0 6 6l1.5-2.3 4.5 1.8V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z"/>',
  chart: '<path d="M4 20h16M7 16v-4M12 16V7M17 16V9"/>',
  trend: '<path d="m3.5 16.5 5.5-5.5 4 4 7.5-7.5M15 7.5h5.5V13"/>',
  activity: '<path d="M3 12h4l2.5-6 5 12 2.5-6H21"/>',
  wallet: '<path d="M19 7.5V5.5A1.5 1.5 0 0 0 17.5 4h-12A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V9a1.5 1.5 0 0 0-1.5-1.5H5.5A2.5 2.5 0 0 1 3 6.5"/>' + DOT(16, 13.75),
  money: '<path d="M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 1.5 2.7 4.5 3.3 4.5 1.6 4.5 3.4-2 3.3-4.5 3.3-4.5-1.3-4.5-3"/>',
  cart: '<path d="M3 4h2.5l2.2 11h10.6L20.5 8H7"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/>',
  tag: '<path d="M3.5 12.1V4.5a1 1 0 0 1 1-1h7.6l8.4 8.4a1.5 1.5 0 0 1 0 2.1l-6.5 6.5a1.5 1.5 0 0 1-2.1 0z"/>' + DOT(8, 8, 1.4),
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="9.5" r="1.8"/><path d="m21 16-5-5-9 9"/>',
  file: '<path d="M6.5 3H14l4.5 4.5v12A1.5 1.5 0 0 1 17 21H6.5A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3zM13.5 3v5h5"/>',
  folder: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  book: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/>',
  inbox: '<path d="M3.5 13.5 6 5.5a1.5 1.5 0 0 1 1.4-1h9.2a1.5 1.5 0 0 1 1.4 1l2.5 8V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18zM3.5 13.5h5l1.5 2.5h4l1.5-2.5h5"/>',
  list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/>' + DOT(4.5, 6.5) + DOT(4.5, 12) + DOT(4.5, 17.5),
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5A1.5 1.5 0 0 0 14 3.5H5A1.5 1.5 0 0 0 3.5 5v9A1.5 1.5 0 0 0 5 15.5h3.5"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4.5v4h-4"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  music: '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5v-3a4 4 0 0 1 8 0v3"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  logout: '<path d="M9.5 20.5h-4A1.5 1.5 0 0 1 4 19V5a1.5 1.5 0 0 1 1.5-1.5h4M16 16.5l4.5-4.5L16 7.5M20.5 12h-11"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/>' + DOT(12, 7.8),
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V13"/>' + DOT(12, 16.3),
  warning: '<path d="M10.3 4.4 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0zM12 9.5v4"/>' + DOT(12, 16.8),
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8 5.5-5.6"/>'
};
export const ICON_NAMES = Object.keys(ICONS);
const iconUrl = body => 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>').replace(/'/g, '%27') + '")';
const mask = name => '-webkit-mask:' + iconUrl(ICONS[name]) + ' center/contain no-repeat;mask:' + iconUrl(ICONS[name]) + ' center/contain no-repeat';

// --------------------------------------------------------------------------------- prompt text
/** What the builder needs to know about the kit, short enough for small models. */
export const KIT_GUIDE = [
  'Forge UI (forge-ui.css) and theme.css are already linked. Do not edit, copy or re-link them.',
  'Plain elements already look finished: headings, text, links, forms (stacked, with focus rings), inputs, textareas, selects, checkboxes, buttons, tables and code.',
  'Classes to build with:',
  '- Layout: .container (centred page) · .header (sticky top bar) · .hero (big intro) · .section · .grid (responsive cards) · .row (side by side) · .stack (column) · .toolbar (row, space between) · .spacer · .center · footer',
  '- Surfaces: .card (+ .card-header, .card-actions) · .panel',
  '- Buttons: button (quiet) · button[type=submit] or .btn-primary (the accent) · .btn-ghost · .btn-danger · .btn-sm · .btn-lg · .btn-block · .icon-btn',
  '- Lists: ul.list > li (rows) · li.done (struck through)',
  '- Feedback: .alert · .alert.error · .alert-success · .alert-warning · .badge / .tag / .chip (+ .success .warning .danger .neutral) · .empty (empty state) · .spinner · .skeleton · .toast',
  '- Overlays and tabs: .modal-backdrop > .modal · .tabs > button (+ .active)',
  '- Text: .subtitle · .muted · .meta · .avatar · .stat-value + .stat-label',
  '- Icons: <i class="icon icon-NAME" aria-hidden="true"></i>, NAME one of: ' + ICON_NAMES.join(' ') + '. In a button, put the icon before the text; an .icon-btn with only an icon needs an aria-label.',
  '- Variables: --bg --surface --surface-2 --border --text --text-2 --text-3 --accent --accent-2 --accent-soft --accent-ink --ok --warn --err --r-sm --r --r-lg --shadow-sm --shadow --shadow-lg --font --font-heading'
].join('\n');

// --------------------------------------------------------------------------------- the kit
const CHEVRON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238b90a8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")";
const SEARCH = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238b90a8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E\")";
const ROOTS = '.container,.wrapper,.app,.App,.page,#root>main,body>main,#root>div:not([class]),#app>div:not([class])';
const HEADERS = '.header,.navbar,.topbar,.app-header,body>header,#root>header,.app>header,.container>header:first-child';
const ALERTS = '.alert,.notice,.callout,.info-box,.error:not(.badge,.tag,.chip,.pill,input,textarea,select,label),.error-message,.alert-error,.alert-danger,.success-message,.alert-success,.alert-warning,[role=alert]';
const ERRORS = '.error:not(.badge,.tag,.chip,.pill,input,textarea,select,label),.error-message,.alert-error,.alert-danger,[role=alert]';

export const KIT_CSS = `/* Forge UI: the design kit this project started with. Colours and fonts come from theme.css.
   Every rule uses :where(), so it has no specificity: your own CSS always wins.
   Design rules adapted from Impeccable (github.com/pbakaus/impeccable, Apache-2.0): one accent,
   no glows, glass or gradient text, real icons, readable type and every state designed. */
:root{
  --scheme:dark;--bg:#0d1117;--surface:#151b23;--surface-2:#1c232d;--border:rgba(200,215,235,.1);
  --text:#e9edf2;--text-2:#b3bcc7;--text-3:#8b96a3;--accent:#4d94ff;--accent-2:#6ea8ff;--accent-text:#07111f;--accent-ink:#7cb1ff;
  --ok:#4ade80;--warn:#fbbf24;--err:#f87171;--shadow-color:rgba(0,0,0,.45);
  --font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--font-heading:var(--font);
  --font-mono:ui-monospace,"Cascadia Code","SF Mono",Menlo,Consolas,monospace;
  --r-sm:8px;--r:12px;--r-lg:16px;--maxw:1120px;--ease:cubic-bezier(.16,1,.3,1);--t:.18s;
  --border-2:color-mix(in srgb,var(--text) 20%,transparent);--hover:color-mix(in srgb,var(--text) 6%,transparent);
  --accent-soft:color-mix(in srgb,var(--accent) 14%,transparent);
  --ok-soft:color-mix(in srgb,var(--ok) 14%,transparent);--warn-soft:color-mix(in srgb,var(--warn) 15%,transparent);--err-soft:color-mix(in srgb,var(--err) 14%,transparent);
  --shadow-sm:0 1px 2px var(--shadow-color);
  --shadow:0 6px 16px -6px var(--shadow-color);
  --shadow-lg:0 24px 48px -16px var(--shadow-color),0 10px 20px -12px var(--shadow-color);
}
*,*::before,*::after{box-sizing:border-box}
*{scrollbar-width:thin;scrollbar-color:var(--border-2) transparent}
:where(html){color-scheme:var(--scheme);-webkit-text-size-adjust:100%;scroll-behavior:smooth}
:where(body){margin:0;min-height:100vh;font-family:var(--font);font-size:16px;line-height:1.6;color:var(--text);background-color:var(--bg);
  -webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility}
:where(#root,#app){min-height:100vh}
:where(::selection){background:color-mix(in srgb,var(--accent) 30%,transparent);color:var(--text)}
:where(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}

/* text */
:where(h1,h2,h3,h4,h5,h6){font-family:var(--font-heading);color:var(--text);font-weight:700;line-height:1.15;letter-spacing:-.02em;margin:0 0 .5em;text-wrap:balance}
:where(h1){font-size:clamp(2rem,1.35rem + 2.4vw,3.25rem);letter-spacing:-.03em}
:where(h2){font-size:clamp(1.5rem,1.2rem + 1.1vw,2.1rem)}
:where(h3){font-size:1.25rem;letter-spacing:-.01em}
:where(h4){font-size:1.05rem;letter-spacing:0}
:where(main,section,article,.section,${ROOTS})>:where(h2,h3):where(:not(:first-child)){margin-top:1.6em}
:where(p){margin:0 0 1em;max-width:72ch;color:var(--text-2);text-wrap:pretty}
:where(a){color:var(--accent-ink);text-decoration:none;text-underline-offset:3px;transition:color var(--t)}
:where(a:hover){text-decoration:underline}
:where(strong,b){color:var(--text);font-weight:650}
:where(small,.meta,.date,.timestamp,.hint){font-size:.86rem}
:where(img,video,canvas){max-width:100%;height:auto}
:where(svg){max-width:100%}
:where(hr,.divider){border:0;border-top:1px solid var(--border);margin:24px 0;height:0}
:where(ul,ol){padding-left:1.25em;margin:0 0 1em}
:where(li){margin:.25em 0}
:where(blockquote){margin:0 0 1em;padding:4px 0 4px 18px;border-left:3px solid var(--accent);color:var(--text-2)}
:where(code,kbd,pre,samp){font-family:var(--font-mono);font-size:.88em}
:where(:not(pre)>code,kbd){background:var(--surface-2);border:1px solid var(--border);border-radius:6px;padding:.12em .42em}
:where(pre){background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r);padding:16px;overflow:auto;line-height:1.55}
:where(.muted,.text-muted,.meta,.date,.timestamp,.hint){color:var(--text-3)}
:where(.subtitle,.lead,.tagline){font-size:1.1rem;color:var(--text-2)}
:where(.title){font-weight:650;color:var(--text)}
:where(.eyebrow,.kicker,.overline){display:block;font-size:.9rem;font-weight:600;color:var(--accent-ink)}
:where(.gradient-text){color:var(--accent-ink)}
:where(.num,.number,.amount,.price,.count,td,.stat-value){font-variant-numeric:tabular-nums}

/* icons */
:where(.icon){--i:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E");display:inline-block;flex:none;width:1.15em;height:1.15em;vertical-align:-.2em;
  background-color:currentColor;-webkit-mask:var(--i) center/contain no-repeat;mask:var(--i) center/contain no-repeat}
${ICON_NAMES.map(n => ':where(.icon-' + n + '){--i:' + iconUrl(ICONS[n]) + '}').join('\n')}

/* forms */
:where(form){display:grid;gap:14px;margin:0 0 20px}
:where(form:last-child){margin-bottom:0}
:where(form)>:where(button,input[type=submit]){justify-self:start}
:where(label){display:block;font-size:.88rem;font-weight:600;color:var(--text-2);margin-bottom:6px}
:where(label:has(>input[type=checkbox]),label:has(>input[type=radio])){display:inline-flex;align-items:center;gap:10px;margin:0;font-size:inherit;font-weight:500;color:var(--text);cursor:pointer}
:where(input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file],[type=submit],[type=button],[type=reset],[type=hidden],[type=image]),textarea,select){
  width:100%;min-height:44px;margin:0;padding:10px 14px;font:inherit;font-size:.95rem;color:var(--text);background:var(--surface-2);caret-color:var(--accent);
  border:1px solid var(--border);border-radius:var(--r-sm);outline:none;-webkit-appearance:none;appearance:none;
  transition:border-color var(--t),box-shadow var(--t),background-color var(--t)}
:where(textarea){min-height:112px;resize:vertical;line-height:1.55}
:where(select){padding-right:40px;background-image:${CHEVRON};background-repeat:no-repeat;background-position:right 12px center;background-size:16px;cursor:pointer}
:where(input[type=search],.search input,input.search,.search-input){padding-left:42px;background-image:${SEARCH};background-repeat:no-repeat;background-position:14px center;background-size:18px}
:where(input,textarea,select)::placeholder{color:var(--text-3);opacity:1}
:where(input,textarea,select):hover{border-color:var(--border-2)}
:where(input,textarea,select):focus{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent);background-color:var(--surface)}
:where(input[aria-invalid=true],textarea[aria-invalid=true],select[aria-invalid=true],input.invalid,.field.error input){border-color:var(--err)}
:where(input[type=checkbox],input[type=radio]){width:18px;height:18px;margin:0;accent-color:var(--accent);cursor:pointer;flex:none}
:where(input[type=range]){width:100%;accent-color:var(--accent)}
:where(fieldset){border:1px solid var(--border);border-radius:var(--r);padding:16px 18px;margin:0}
:where(legend){padding:0 6px;font-weight:650;color:var(--text)}
:where(.field,.form-group,.form-field){display:grid;gap:6px}
:where(.field,.form-group,.form-field)>:where(label){margin:0}
:where(.field-error,.form-error,.invalid-feedback){font-size:.86rem;color:var(--err)}

/* buttons */
:where(button,.btn,input[type=submit],input[type=button],input[type=reset]){
  display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 18px;margin:0;
  font:inherit;font-size:.93rem;font-weight:600;line-height:1;white-space:nowrap;text-decoration:none;color:var(--text);
  background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-sm);cursor:pointer;user-select:none;
  transition:background-color var(--t),border-color var(--t),color var(--t),transform .12s var(--ease)}
:where(button,.btn,input[type=submit],input[type=button],input[type=reset]):hover{background-color:color-mix(in srgb,var(--surface-2),var(--text) 7%);border-color:var(--border-2);text-decoration:none}
:where(button,.btn,input[type=submit],input[type=button]):active{transform:scale(.98)}
:where(button[type=submit],input[type=submit],.btn-primary,.primary,.cta){color:var(--accent-text);background:var(--accent);border-color:transparent}
:where(button[type=submit],input[type=submit],.btn-primary,.primary,.cta):hover{color:var(--accent-text);background:var(--accent-2);border-color:transparent}
:where(.btn-secondary,.secondary-btn){color:var(--text);background:var(--surface-2);border-color:var(--border-2)}
:where(.btn-ghost,.ghost,.link-btn,.btn-link){color:var(--text-2);background:transparent;border-color:transparent}
:where(.btn-ghost,.ghost,.link-btn,.btn-link):hover{color:var(--text);background:var(--hover);border-color:transparent}
:where(.btn-danger,.danger,.delete,.btn-delete,.remove,.btn-remove){color:var(--err);background:transparent;border-color:color-mix(in srgb,var(--err) 35%,transparent)}
:where(.btn-danger,.danger,.delete,.btn-delete,.remove,.btn-remove):hover{color:var(--err);background:var(--err-soft);border-color:color-mix(in srgb,var(--err) 55%,transparent)}
:where(.btn-sm,.btn-small){min-height:34px;padding:0 12px;font-size:.86rem}
:where(.btn-lg,.btn-large){min-height:50px;padding:0 26px;font-size:1rem}
:where(.btn-block,.w-full){width:100%}
:where(.icon-btn,.btn-icon){width:40px;min-height:40px;padding:0;color:var(--text-2);background:transparent;border-color:transparent}
:where(.icon-btn,.btn-icon):hover{color:var(--text);background:var(--hover);border-color:transparent}
:where(button,.btn) :where(.icon){width:1.1em;height:1.1em}
:where(button:disabled,.btn:disabled,.btn[aria-disabled=true],input:disabled,textarea:disabled,select:disabled){opacity:.5;cursor:not-allowed;transform:none}

/* layout */
:where(${ROOTS}){width:100%;max-width:var(--maxw);margin-inline:auto;padding:24px 24px 72px}
:where(.container,.wrapper,.app,.App,.page) :where(.container,.wrapper,.page){padding-inline:0;padding-top:0}
/* a page with no wrapper at all: centre its content */
:where(body:not(:has(>:is(#root,#app,.container,.wrapper,.app,.App,.page,main,header,section,.hero,nav,canvas)))){padding:28px max(24px,calc((100% - var(--maxw))/2)) 72px}
:where(${HEADERS}){position:sticky;top:0;z-index:40;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;
  margin:0 0 32px;padding:16px 0;background:var(--bg);border-bottom:1px solid var(--border)}
:where(body>header,#root>header){padding-inline:max(24px,calc((100% - var(--maxw))/2 + 24px))}
:where(${HEADERS}) :where(h1,h2){font-size:1.3rem;margin:0;letter-spacing:-.015em}
:where(${HEADERS}) :where(p){margin:0;font-size:.9rem;color:var(--text-3)}
:where(${HEADERS}) :where(input){width:auto;min-width:min(260px,100%);flex:1 1 220px;max-width:360px}
:where(${HEADERS}) :where(nav,.nav){display:flex;gap:4px;flex-wrap:wrap}
:where(${HEADERS}) :where(nav a,.nav a){padding:8px 12px;border-radius:var(--r-sm);color:var(--text-2);font-weight:550}
:where(${HEADERS}) :where(nav a:hover,.nav a:hover,nav a.active,nav a[aria-current]){color:var(--text);background:var(--hover);text-decoration:none}
:where(footer,.footer){padding:36px 24px;text-align:center;font-size:.88rem;color:var(--text-3)}
:where(.hero){position:relative;text-align:center;padding:72px 24px 56px;margin-bottom:24px}
:where(.hero) :where(h1){font-size:clamp(2.4rem,1.5rem + 3.6vw,4.25rem);margin-bottom:.3em;margin-inline:auto;max-width:18ch}
:where(.hero) :where(p){font-size:1.15rem;max-width:620px;margin-inline:auto}
:where(.hero) :where(.actions,.row,.cta-row){justify-content:center;margin-top:28px}
:where(.section){margin:48px 0}
:where(.section-title){display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:16px}
:where(.grid,.cards,.card-grid,.gallery){display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:16px}
:where(.row,.flex,.inline,.actions,.card-actions,.button-row,.btn-group){display:flex;align-items:center;gap:10px;flex-wrap:wrap}
:where(.toolbar,.between){display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px}
:where(.stack,.col,.column){display:flex;flex-direction:column;gap:12px}
:where(.spacer,.grow){flex:1}
:where(.center){display:grid;place-items:center;text-align:center}
:where(.search,.search-bar,.search-box){position:relative;max-width:420px}

/* surfaces: one kind of elevation each, a border */
:where(.card,.panel,.box,.tile,.note,.note-card){position:relative;background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);padding:22px;
  transition:border-color var(--t),background-color var(--t)}
:where(.card,.tile,.note,.note-card):hover{border-color:var(--border-2)}
:where(a.card,button.card,.card[role=button],.card.clickable){cursor:pointer;text-align:left;color:inherit;text-decoration:none}
:where(.card,.panel,.box,.tile,.note,.note-card) :where(h2,h3,h4){font-size:1.12rem;margin-bottom:.4em}
:where(.card,.panel,.box,.tile,.note,.note-card) :where(p:last-child){margin-bottom:0}
:where(.card,.panel) :where(.card,.panel){border-color:transparent;background:var(--surface-2);padding:16px}
:where(.card-header){display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
:where(.card-actions){margin-top:16px}
:where(.glass){background:var(--surface);border:1px solid var(--border)}
:where(.list,.items,.list-group){list-style:none;margin:0;padding:0;display:grid;gap:8px}
:where(.list>li,.items>li,.list-item,.list-group-item){display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0;padding:14px 16px;
  background:var(--surface);border:1px solid var(--border);border-radius:var(--r);transition:border-color var(--t)}
:where(.list>li,.items>li,.list-item,.list-group-item):hover{border-color:var(--border-2)}
:where(.done,.completed) :where(span,.title,p,label){text-decoration:line-through;color:var(--text-3)}
/* plain lists whose items hold a heading or buttons are lists of rows */
:where(ul:has(>li>:is(h2,h3,h4,button,input[type=checkbox])),ol:has(>li>:is(h2,h3,h4,button,input[type=checkbox]))){list-style:none;padding:0;display:grid;gap:8px}
:where(ul>li:has(>:is(h2,h3,h4,button,input[type=checkbox])),ol>li:has(>:is(h2,h3,h4,button,input[type=checkbox]))){margin:0;padding:16px 18px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);transition:border-color var(--t)}
:where(ul>li:has(>:is(h2,h3,h4,button,input[type=checkbox])),ol>li:has(>:is(h2,h3,h4,button,input[type=checkbox]))):hover{border-color:var(--border-2)}
:where(li) :where(h2,h3,h4){font-size:1.08rem;margin-bottom:.3em}
:where(li)>:where(button+button){margin-left:8px}
:where(table){width:100%;border-collapse:separate;border-spacing:0;font-size:.94rem;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);overflow:hidden}
:where(th){text-align:left;font-size:.84rem;font-weight:600;color:var(--text-3);background:var(--surface-2)}
:where(th,td){padding:12px 16px;border-bottom:1px solid var(--border);vertical-align:middle}
:where(tbody tr:last-child td){border-bottom:0}
:where(tbody tr){transition:background-color var(--t)}
:where(tbody tr:hover){background:var(--hover)}
:where(.table-wrap,.table-container){overflow-x:auto;border-radius:var(--r)}

/* feedback */
:where(.badge,.tag,.chip,.pill){display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:.8rem;font-weight:600;line-height:1.5;white-space:nowrap;
  color:var(--accent-ink);background:var(--accent-soft)}
:where(.badge,.tag,.chip,.pill):where(.success,.ok,.green){color:var(--ok);background:var(--ok-soft)}
:where(.badge,.tag,.chip,.pill):where(.warning,.warn,.pending,.yellow){color:var(--warn);background:var(--warn-soft)}
:where(.badge,.tag,.chip,.pill):where(.danger,.error,.red,.overdue){color:var(--err);background:var(--err-soft)}
:where(.badge,.tag,.chip,.pill):where(.neutral,.muted,.gray,.grey){color:var(--text-2);background:var(--hover)}
:where(${ALERTS}){
  display:flex;align-items:flex-start;gap:10px;margin:0 0 16px;padding:12px 16px;border-radius:var(--r);font-size:.94rem;line-height:1.5;
  color:var(--text);background:var(--accent-soft);border:1px solid color-mix(in srgb,var(--accent) 28%,transparent);animation:fu-fade .25s ease both}
:where(${ALERTS})::before{content:"";flex:none;width:18px;height:18px;margin-top:2px;background:var(--accent-ink);${mask('info')}}
:where(${ERRORS}){background:var(--err-soft);border-color:color-mix(in srgb,var(--err) 35%,transparent)}
:where(${ERRORS})::before{background:var(--err);${mask('alert')}}
:where(.success-message,.alert-success){background:var(--ok-soft);border-color:color-mix(in srgb,var(--ok) 35%,transparent)}
:where(.success-message,.alert-success)::before{background:var(--ok);${mask('check-circle')}}
:where(.alert-warning){background:var(--warn-soft);border-color:color-mix(in srgb,var(--warn) 35%,transparent)}
:where(.alert-warning)::before{background:var(--warn);${mask('warning')}}
:where(.empty,.empty-state,.no-results,.no-data){display:grid;justify-items:center;gap:6px;text-align:center;padding:48px 24px;color:var(--text-3);
  border:1px dashed var(--border-2);border-radius:var(--r-lg)}
:where(.empty,.empty-state,.no-results,.no-data)::before{content:"";width:36px;height:36px;margin-bottom:8px;background:var(--text-3);${mask('inbox')}}
:where(.empty,.empty-state,.no-results,.no-data):where(:has(>.icon))::before{display:none}
:where(.empty,.empty-state,.no-results,.no-data)>:where(.icon){width:36px;height:36px;margin-bottom:8px;color:var(--text-3)}
:where(.empty,.empty-state,.no-results,.no-data) :where(h2,h3,h4,strong){margin:0;font-size:1.08rem;color:var(--text)}
:where(.empty,.empty-state,.no-results,.no-data) :where(p){margin:0;max-width:420px}
:where(.empty,.empty-state,.no-results,.no-data) :where(button,.btn){margin-top:12px}
:where(.spinner,.loader){width:28px;height:28px;margin:28px auto;border-radius:50%;border:3px solid var(--border-2);border-top-color:var(--accent);animation:fu-spin .8s linear infinite}
:where(.loading){padding:28px;text-align:center;color:var(--text-3);animation:fu-pulse 1.4s ease-in-out infinite}
:where(.skeleton){min-height:16px;border-radius:var(--r-sm);background:linear-gradient(90deg,var(--surface-2) 25%,var(--hover) 50%,var(--surface-2) 75%);background-size:200% 100%;animation:fu-shimmer 1.3s linear infinite}
:where(.toast,.snackbar){position:fixed;left:50%;bottom:24px;z-index:200;padding:12px 18px;border-radius:var(--r);font-weight:550;color:var(--bg);background:var(--text);box-shadow:var(--shadow-lg);
  transform:translateX(-50%);animation:fu-toast .35s var(--ease) both}
:where(.avatar){display:grid;place-items:center;flex:none;width:40px;height:40px;overflow:hidden;border-radius:50%;font-weight:700;color:var(--accent-ink);background:var(--accent-soft)}
:where(.avatar) :where(img){width:100%;height:100%;object-fit:cover}
:where(.stat-value){font-family:var(--font-heading);font-size:2rem;font-weight:700;letter-spacing:-.02em;color:var(--text);line-height:1.1}
:where(.stat-label){font-size:.88rem;font-weight:500;color:var(--text-3)}

/* overlays and tabs */
:where(.modal-backdrop,.modal-overlay,.overlay,.backdrop){position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:20px;
  background:rgba(0,0,0,.55);animation:fu-fade .2s ease both}
:where(.modal,.dialog,dialog){width:min(540px,100%);max-height:calc(100vh - 40px);overflow:auto;padding:26px;color:var(--text);background:var(--surface);
  border:0;border-radius:var(--r-lg);box-shadow:var(--shadow-lg);animation:fu-pop .3s var(--ease) both}
:where(dialog::backdrop){background:rgba(0,0,0,.55)}
:where(.tabs,.segmented,.filters,.filter-bar){display:inline-flex;flex-wrap:wrap;gap:4px;padding:4px;background:var(--surface-2);border:1px solid var(--border);border-radius:calc(var(--r-sm) + 4px)}
:where(.tabs,.segmented,.filters,.filter-bar)>:where(button,a,.tab){min-height:34px;padding:0 14px;color:var(--text-2);background:transparent;border-color:transparent;transform:none}
:where(.tabs,.segmented,.filters,.filter-bar)>:where(button,a,.tab):hover{color:var(--text);background:var(--hover);border-color:transparent}
:where(.tabs,.segmented,.filters,.filter-bar)>:where(.active,[aria-selected=true],[aria-pressed=true],[aria-current]){color:var(--text);background:var(--surface);border-color:var(--border-2)}

/* motion: one quiet entrance for the page. It only moves, never fades: if a frame cannot animate
   (a hidden tab, a screenshot) the page is still fully visible. */
@keyframes fu-in{from{transform:translateY(6px)}}
@keyframes fu-fade{from{opacity:0}}
@keyframes fu-pop{from{opacity:0;transform:translateY(12px) scale(.98)}}
@keyframes fu-toast{from{opacity:0;transform:translate(-50%,12px)}}
@keyframes fu-spin{to{transform:rotate(360deg)}}
@keyframes fu-pulse{50%{opacity:.45}}
@keyframes fu-shimmer{to{background-position:-200% 0}}
:where(${ROOTS}){animation:fu-in .4s var(--ease)}

/* phones */
@media (max-width:640px){
  :where(${ROOTS}){padding:12px 16px 56px}
  :where(${HEADERS}){padding-block:12px;margin-bottom:20px}
  :where(body>header,#root>header){padding-inline:16px}
  :where(${HEADERS}) :where(input){max-width:none}
  :where(.hero){padding:44px 8px 32px}
  :where(.card,.panel,.box,.tile,.note,.note-card,.modal,.dialog,dialog){padding:18px}
  :where(.toolbar){align-items:stretch}
  :where(th,td){padding:10px 12px}
}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
}
`;
