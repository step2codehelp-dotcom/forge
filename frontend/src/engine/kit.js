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
// Base colours only; the kit derives hover, soft and glow colours from them.
export const THEMES = {
  midnight: { name: 'Midnight', desc: 'deep navy, violet-to-indigo glow. Modern, focused, techy', scheme: 'dark', heading: 'Plus Jakarta Sans', body: 'Inter',
    bg: '#0b0d17', surface: '#131730', surface2: '#1a1f3d', border: 'rgba(160,170,255,.13)', text: '#eceeff', text2: '#b1b5dc', text3: '#7f85b2',
    accent: '#8b5cf6', accent2: '#6366f1', accentText: '#ffffff', accentInk: '#c4b5fd' },
  aurora: { name: 'Aurora', desc: 'near-black teal, teal-to-cyan glow. Calm, fresh, outdoorsy, music, travel', scheme: 'dark', heading: 'Outfit', body: 'Inter',
    bg: '#061114', surface: '#0c1c21', surface2: '#11262d', border: 'rgba(94,234,212,.13)', text: '#e7fffb', text2: '#a3cdc7', text3: '#6f9c95',
    accent: '#2dd4bf', accent2: '#22d3ee', accentText: '#042422', accentInk: '#5eead4' },
  sunset: { name: 'Sunset', desc: 'warm dark plum, coral-to-amber glow. Food, events, energetic', scheme: 'dark', heading: 'Sora', body: 'DM Sans',
    bg: '#140c10', surface: '#1f1318', surface2: '#2a1920', border: 'rgba(251,146,60,.15)', text: '#fff2eb', text2: '#dcb8ac', text3: '#a98a7f',
    accent: '#fb7185', accent2: '#f59e0b', accentText: '#1f0a06', accentInk: '#fda4af' },
  rose: { name: 'Rose', desc: 'dark wine, pink-to-lilac glow, elegant serif headings. Love, gifts, weddings, personal', scheme: 'dark', heading: 'Playfair Display', body: 'DM Sans',
    bg: '#170c1b', surface: '#22122a', surface2: '#2d1836', border: 'rgba(244,114,182,.15)', text: '#fdf0f7', text2: '#dcbacd', text3: '#a98ca0',
    accent: '#f472b6', accent2: '#c084fc', accentText: '#2a0a1e', accentInk: '#f9a8d4' },
  forest: { name: 'Forest', desc: 'dark green, emerald-to-lime glow. Health, fitness, nature, money saved', scheme: 'dark', heading: 'Manrope', body: 'Manrope',
    bg: '#09120d', surface: '#101d16', surface2: '#16281e', border: 'rgba(74,222,128,.13)', text: '#ebfff2', text2: '#a9ccb5', text3: '#779a83',
    accent: '#34d399', accent2: '#a3e635', accentText: '#04230f', accentInk: '#6ee7b7' },
  graphite: { name: 'Graphite', desc: 'black and white, quiet and sharp. Developer tools, minimal dashboards', scheme: 'dark', heading: 'Space Grotesk', body: 'Inter',
    bg: '#0b0b0d', surface: '#141417', surface2: '#1b1b1f', border: 'rgba(255,255,255,.09)', text: '#f4f4f5', text2: '#b4b4bb', text3: '#7c7c85',
    accent: '#fafafa', accent2: '#c7c7cf', accentText: '#0b0b0d', accentInk: '#e4e4e7' },
  paper: { name: 'Paper', desc: 'light warm cream, terracotta accent, editorial serif headings. Notes, journals, blogs, recipes, books', scheme: 'light', heading: 'Fraunces', body: 'Inter',
    bg: '#faf6f0', surface: '#ffffff', surface2: '#f5efe6', border: 'rgba(70,45,20,.12)', text: '#2a211b', text2: '#63554a', text3: '#8a7b6e',
    accent: '#d45a2c', accent2: '#b8431b', accentText: '#ffffff', accentInk: '#a8401a' },
  sky: { name: 'Sky', desc: 'light and clean, blue-to-indigo accent. Business apps, dashboards, school, productivity', scheme: 'light', heading: 'Plus Jakarta Sans', body: 'Inter',
    bg: '#f5f7fc', surface: '#ffffff', surface2: '#eff3fa', border: 'rgba(30,50,100,.11)', text: '#0f172a', text2: '#475569', text3: '#6b7a90',
    accent: '#3b6ff6', accent2: '#6366f1', accentText: '#ffffff', accentInk: '#2f5bd8' },
  candy: { name: 'Candy', desc: 'light blush, pink-to-violet accent, rounded and playful. Kids, games, parties, fun tools', scheme: 'light', heading: 'Poppins', body: 'Nunito',
    bg: '#fff6fb', surface: '#ffffff', surface2: '#fdeef6', border: 'rgba(190,24,93,.12)', text: '#2b1020', text2: '#6d4a62', text3: '#94788b',
    accent: '#e8388f', accent2: '#8b5cf6', accentText: '#ffffff', accentInk: '#be185d' },
  mono: { name: 'Mono', desc: 'light, black and white, lots of space. Portfolios, studios, minimal landing pages', scheme: 'light', heading: 'Space Grotesk', body: 'Inter',
    bg: '#fafafa', surface: '#ffffff', surface2: '#f4f4f5', border: 'rgba(0,0,0,.1)', text: '#09090b', text2: '#52525b', text3: '#71717a',
    accent: '#18181b', accent2: '#3f3f46', accentText: '#ffffff', accentInk: '#18181b' }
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
const CORNERS = { soft: [10, 14, 20], round: [14, 20, 28], sharp: [6, 8, 12] };

/** Theme for an app when no designer answer is usable: picked from the words of the request. */
export function pickTheme(goal) {
  const g = String(goal || '').toLowerCase();
  const wantsLight = /\blight (theme|mode|look|background)\b|\bwhite background\b/.test(g), wantsDark = /\bdark (theme|mode|look|background)\b/.test(g);
  const rules = [
    [/\b(love|lover|romantic|valentine|wedding|anniversary|girlfriend|boyfriend|wife|husband|proposal|gift|birthday|letter|crush|my (dear|darling))\b/, 'rose', 'candy'],
    [/\b(kid|kids|child|game|quiz|party|fun|emoji|cartoon|toy)\b/, 'sunset', 'candy'],
    [/\b(note|notes|journal|diary|blog|recipe|book|books|reading|writing|poem|story|article|magazine)\b/, 'midnight', 'paper'],
    [/\b(health|fitness|workout|gym|habit|garden|plant|eco|meditation|yoga|nutrition|water)\b/, 'forest', 'forest'],
    [/\b(food|restaurant|cafe|coffee|bakery|menu|pizza|event|concert|ticket)\b/, 'sunset', 'paper'],
    [/\b(music|travel|weather|ocean|beach|space|planet|star|stars|playlist)\b/, 'aurora', 'sky'],
    [/\b(portfolio|agency|studio|resume|cv|minimal|photographer|architecture)\b/, 'graphite', 'mono'],
    [/\b(dashboard|admin|analytics|crm|attendance|school|college|student|inventory|invoice|hr|employee|booking|clinic|hospital|report)\b/, 'midnight', 'sky'],
    [/\b(finance|bank|budget|expense|crypto|stock|money|wallet|trading)\b/, 'midnight', 'sky'],
    [/\b(developer|api|terminal|code|devtool|log|logs)\b/, 'graphite', 'mono']
  ];
  for (const [re, dark, light] of rules) if (re.test(g)) return wantsLight ? light : wantsDark ? dark : dark;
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

/** theme.css for a design. */
export function themeCss(design) {
  const d = design || defaultDesign(''), t = THEMES[d.theme] || THEMES.midnight;
  const accent = d.accent || t.accent, accent2 = d.accent ? d.accent : t.accent2;
  const r = CORNERS[d.corners] || CORNERS.soft;
  const dark = t.scheme === 'dark';
  return [
    '/* Theme: ' + t.name + '. Forge UI (forge-ui.css) reads these variables. Change colours, fonts and corners here. */',
    ':root {',
    '  --scheme: ' + t.scheme + ';',
    '  --bg: ' + t.bg + ';', '  --surface: ' + t.surface + ';', '  --surface-2: ' + t.surface2 + ';', '  --border: ' + t.border + ';',
    '  --text: ' + t.text + ';', '  --text-2: ' + t.text2 + ';', '  --text-3: ' + t.text3 + ';',
    '  --accent: ' + accent + ';', '  --accent-2: ' + accent2 + ';', '  --accent-text: ' + t.accentText + ';', '  --accent-ink: ' + (d.accent ? accent : t.accentInk) + ';',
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
  (d.layout.length ? d.layout : ['A sticky `.header` with the app name and the main action', 'The main content in a `.container`: cards in a `.grid` or rows in a `.list`', 'A friendly `.empty` state when there is nothing to show yet'])
    .forEach(x => out.push('- ' + x));
  if (d.details.length) { out.push('', '## Details', ''); d.details.forEach(x => out.push('- ' + x)); }
  if (d.signature) out.push('', '## Signature touch', '', d.signature);
  out.push('', '## Rules', '',
    '- Build with Forge UI (`forge-ui.css`): plain elements already look finished, and its classes cover layout, cards, buttons, lists, badges, alerts, empty states and loading.',
    '- Colours, fonts, corners and shadows only through the theme variables (`var(--accent)`, `var(--surface)`, `var(--r)`...). Never hard-code colours.',
    '- Do not edit `forge-ui.css`. Change the look in `theme.css`; app-specific styles go in the app\'s own CSS file.',
    '- Every list has an empty state, every load a spinner or skeleton, every error a clear `.alert.error`. Real text, no placeholders.', '');
  return out.join('\n');
}

// --------------------------------------------------------------------------------- model size
/** small | standard | large: how much design freedom a model gets. Small models stay inside the kit. */
export function modelTier(model, label) {
  const m = model || {};
  if (m.mode === 'mock') return 'small';
  const s = [m.model, m.name, m.id, label].filter(Boolean).join(' ').toLowerCase();
  if (/\b(nano|mini|lite|tiny|small|haiku|gemma|phi|tinyllama|smollm)\b|[-:/_ ](0\.5|1|1\.5|2|3|4|7|8|9|11|12|13|14)b\b|\ba\d{1,2}b\b|flash-lite|:free\b.*\b(7|8|9|12|14)b\b/.test(s)) return 'small';
  if (/\b(pro|opus|sonnet|ultra|max|large|reasoner)\b|gpt-5|gpt-4\.1(?!-(mini|nano))|gpt-4o(?!-mini)|\bo3\b|\bo4\b|deepseek|qwen3-coder|qwen3-235b|qwen-?max|gpt-oss-120b|kimi|glm-4\.[5-9]|glm-5|grok|(70|72|90|120|235|405|480)b\b|mistral-large|claude/.test(s)) return 'large';
  return 'standard';
}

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

// --------------------------------------------------------------------------------- prompt text
/** What the builder needs to know about the kit, short enough for small models. */
export const KIT_GUIDE = [
  'Forge UI (forge-ui.css) and theme.css are already linked. Do not edit, copy or re-link them.',
  'Plain elements already look finished: headings, text, links, forms (stacked, with focus rings), inputs, textareas, selects, checkboxes, buttons, tables and code.',
  'Classes to build with:',
  '- Layout: .container (centred page) · .header (sticky top bar) · .hero (big intro) · .section · .grid (responsive cards) · .row (side by side) · .stack (column) · .toolbar (row, space between) · .spacer · .center · footer',
  '- Surfaces: .card (+ .card-header, .card-actions) · .panel · .glass',
  '- Buttons: button (quiet) · button[type=submit] or .btn-primary (accent gradient) · .btn-ghost · .btn-danger · .btn-sm · .btn-lg · .btn-block · .icon-btn',
  '- Lists: ul.list > li (card rows) · li.done (struck through)',
  '- Feedback: .alert · .alert.error · .alert-success · .badge / .tag / .chip (+ .success .warning .danger) · .empty (empty state) · .spinner · .skeleton · .toast',
  '- Overlays and tabs: .modal-backdrop > .modal · .tabs > button (+ .active)',
  '- Text: .eyebrow · .gradient-text · .subtitle · .muted · .meta · .avatar · .stat-value + .stat-label',
  '- Variables: --bg --surface --surface-2 --border --text --text-2 --text-3 --accent --accent-2 --accent-soft --accent-ink --ok --warn --err --r-sm --r --r-lg --shadow-sm --shadow --shadow-lg --font --font-heading'
].join('\n');

// --------------------------------------------------------------------------------- the kit
const CHEVRON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238b90a8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")";
const SEARCH = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238b90a8' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='m20 20-3.5-3.5'/%3E%3C/svg%3E\")";
const ROOTS = '.container,.wrapper,.app,.App,.page,#root>main,body>main,#root>div:not([class]),#app>div:not([class])';
const HEADERS = '.header,.navbar,.topbar,.app-header,body>header,#root>header,.app>header,.container>header:first-child';

export const KIT_CSS = `/* Forge UI: the design kit this project started with. Colours and fonts come from theme.css.
   Every rule uses :where(), so it has no specificity: your own CSS always wins. */
:root{
  --scheme:dark;--bg:#0b0d17;--surface:#131730;--surface-2:#1a1f3d;--border:rgba(160,170,255,.13);
  --text:#eceeff;--text-2:#b1b5dc;--text-3:#7f85b2;--accent:#8b5cf6;--accent-2:#6366f1;--accent-text:#fff;--accent-ink:#c4b5fd;
  --ok:#4ade80;--warn:#fbbf24;--err:#f87171;--shadow-color:rgba(0,0,0,.45);
  --font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--font-heading:var(--font);
  --font-mono:ui-monospace,"Cascadia Code","SF Mono",Menlo,Consolas,monospace;
  --r-sm:10px;--r:14px;--r-lg:20px;--maxw:1120px;--ease:cubic-bezier(.2,.8,.2,1);--t:.2s;
  --border-2:color-mix(in srgb,var(--text) 18%,transparent);--hover:color-mix(in srgb,var(--text) 6%,transparent);
  --accent-soft:color-mix(in srgb,var(--accent) 15%,transparent);--glow:color-mix(in srgb,var(--accent) 16%,transparent);
  --glow-2:color-mix(in srgb,var(--accent-2) 12%,transparent);--glow-strong:color-mix(in srgb,var(--accent) 45%,transparent);
  --ok-soft:color-mix(in srgb,var(--ok) 14%,transparent);--warn-soft:color-mix(in srgb,var(--warn) 15%,transparent);--err-soft:color-mix(in srgb,var(--err) 14%,transparent);
  --shadow-sm:0 1px 2px var(--shadow-color),0 1px 3px var(--shadow-color);
  --shadow:0 4px 12px -2px var(--shadow-color),0 2px 6px -2px var(--shadow-color);
  --shadow-lg:0 24px 48px -12px var(--shadow-color),0 8px 16px -8px var(--shadow-color);
}
*,*::before,*::after{box-sizing:border-box}
*{scrollbar-width:thin;scrollbar-color:var(--border-2) transparent}
:where(html){color-scheme:var(--scheme);-webkit-text-size-adjust:100%;scroll-behavior:smooth}
:where(body){margin:0;min-height:100vh;font-family:var(--font);font-size:16px;line-height:1.6;color:var(--text);background-color:var(--bg);
  background-image:radial-gradient(1100px 560px at 8% -12%,var(--glow),transparent 62%),radial-gradient(900px 520px at 100% 0%,var(--glow-2),transparent 60%);
  background-attachment:fixed;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility}
:where(#root,#app){min-height:100vh}
:where(::selection){background:var(--accent-soft);color:var(--text)}
:where(:focus-visible){outline:2px solid var(--accent);outline-offset:2px}

/* text */
:where(h1,h2,h3,h4,h5,h6){font-family:var(--font-heading);color:var(--text);font-weight:700;line-height:1.15;letter-spacing:-.02em;margin:0 0 .5em;text-wrap:balance}
:where(h1){font-size:clamp(2rem,1.35rem + 2.4vw,3.25rem)}
:where(h2){font-size:clamp(1.45rem,1.2rem + 1.1vw,2.05rem)}
:where(h3){font-size:1.22rem}
:where(h4){font-size:1.05rem}
:where(p){margin:0 0 1em;color:var(--text-2);text-wrap:pretty}
:where(a){color:var(--accent-ink);text-decoration:none;text-underline-offset:3px;transition:color var(--t)}
:where(a:hover){text-decoration:underline}
:where(strong,b){color:var(--text);font-weight:650}
:where(small,.meta,.date,.timestamp,.hint){font-size:.82rem}
:where(img,video,canvas){max-width:100%;height:auto}
:where(svg){max-width:100%}
:where(hr,.divider){border:0;border-top:1px solid var(--border);margin:24px 0;height:0}
:where(ul,ol){padding-left:1.25em;margin:0 0 1em}
:where(li){margin:.25em 0}
:where(blockquote){margin:0 0 1em;padding:12px 18px;border-left:3px solid var(--accent);background:var(--surface);border-radius:0 var(--r-sm) var(--r-sm) 0;color:var(--text-2)}
:where(code,kbd,pre,samp){font-family:var(--font-mono);font-size:.88em}
:where(:not(pre)>code,kbd){background:var(--surface-2);border:1px solid var(--border);border-radius:6px;padding:.12em .42em}
:where(pre){background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r);padding:16px;overflow:auto;line-height:1.55}
:where(.muted,.text-muted,.meta,.date,.timestamp,.hint){color:var(--text-3)}
:where(.subtitle,.lead,.tagline){font-size:1.08rem;color:var(--text-2)}
:where(.title){font-weight:650;color:var(--text)}
:where(.eyebrow){display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;font-size:.76rem;font-weight:650;letter-spacing:.08em;text-transform:uppercase;color:var(--accent-ink);background:var(--accent-soft);border:1px solid color-mix(in srgb,var(--accent) 25%,transparent)}
:where(.gradient-text){background:linear-gradient(120deg,var(--text) 15%,var(--accent) 60%,var(--accent-2));-webkit-background-clip:text;background-clip:text;color:transparent}

/* forms */
:where(form){display:grid;gap:14px;margin:0 0 20px}
:where(form:last-child){margin-bottom:0}
:where(form)>:where(button,input[type=submit]){justify-self:start}
:where(label){display:block;font-size:.86rem;font-weight:600;color:var(--text-2);margin-bottom:6px}
:where(label:has(>input[type=checkbox]),label:has(>input[type=radio])){display:inline-flex;align-items:center;gap:10px;margin:0;font-size:inherit;font-weight:500;color:var(--text);cursor:pointer}
:where(input:not([type=checkbox],[type=radio],[type=range],[type=color],[type=file],[type=submit],[type=button],[type=reset],[type=hidden],[type=image]),textarea,select){
  width:100%;min-height:44px;margin:0;padding:10px 14px;font:inherit;font-size:.95rem;color:var(--text);background:var(--surface-2);
  border:1px solid var(--border);border-radius:var(--r-sm);outline:none;-webkit-appearance:none;appearance:none;
  transition:border-color var(--t),box-shadow var(--t),background-color var(--t)}
:where(textarea){min-height:112px;resize:vertical;line-height:1.55}
:where(select){padding-right:40px;background-image:${CHEVRON};background-repeat:no-repeat;background-position:right 12px center;background-size:16px;cursor:pointer}
:where(input[type=search],.search input,input.search,.search-input){padding-left:42px;background-image:${SEARCH};background-repeat:no-repeat;background-position:14px center;background-size:18px}
:where(input,textarea,select)::placeholder{color:var(--text-3);opacity:1}
:where(input,textarea,select):hover{border-color:var(--border-2)}
:where(input,textarea,select):focus{border-color:var(--accent);box-shadow:0 0 0 4px var(--accent-soft);background-color:var(--surface)}
:where(input[type=checkbox],input[type=radio]){width:18px;height:18px;margin:0;accent-color:var(--accent);cursor:pointer;flex:none}
:where(input[type=range]){width:100%;accent-color:var(--accent)}
:where(fieldset){border:1px solid var(--border);border-radius:var(--r);padding:16px 18px;margin:0}
:where(legend){padding:0 6px;font-weight:650;color:var(--text)}
:where(.field,.form-group,.form-field){display:grid;gap:6px}
:where(.field,.form-group,.form-field)>:where(label){margin:0}

/* buttons */
:where(button,.btn,input[type=submit],input[type=button],input[type=reset]){
  display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 18px;margin:0;
  font:inherit;font-size:.92rem;font-weight:600;line-height:1;white-space:nowrap;text-decoration:none;color:var(--text);
  background:var(--surface-2);border:1px solid var(--border-2);border-radius:var(--r-sm);cursor:pointer;user-select:none;
  transition:transform var(--t) var(--ease),box-shadow var(--t),background-color var(--t),border-color var(--t),color var(--t),filter var(--t)}
:where(button,.btn,input[type=submit],input[type=button],input[type=reset]):hover{background-color:var(--hover);border-color:var(--accent);transform:translateY(-1px);text-decoration:none}
:where(button,.btn,input[type=submit],input[type=button]):active{transform:translateY(0) scale(.98)}
:where(button[type=submit],input[type=submit],.btn-primary,.primary,.cta){color:var(--accent-text);background:linear-gradient(135deg,var(--accent),var(--accent-2));border-color:transparent;
  box-shadow:0 10px 24px -10px var(--glow-strong),inset 0 1px 0 rgba(255,255,255,.18)}
:where(button[type=submit],input[type=submit],.btn-primary,.primary,.cta):hover{background-color:transparent;border-color:transparent;filter:brightness(1.07);box-shadow:0 14px 30px -10px var(--glow-strong),inset 0 1px 0 rgba(255,255,255,.2)}
:where(.btn-secondary,.secondary-btn){color:var(--text);background:var(--surface-2);border-color:var(--border-2);box-shadow:none}
:where(.btn-ghost,.ghost,.link-btn,.btn-link){color:var(--text-2);background:transparent;border-color:transparent;box-shadow:none}
:where(.btn-ghost,.ghost,.link-btn,.btn-link):hover{color:var(--text);background:var(--hover);border-color:transparent}
:where(.btn-danger,.danger,.delete,.btn-delete,.remove,.btn-remove){color:var(--err);background:var(--err-soft);border-color:transparent;box-shadow:none}
:where(.btn-danger,.danger,.delete,.btn-delete,.remove,.btn-remove):hover{color:#fff;background:var(--err);border-color:transparent}
:where(.btn-sm,.btn-small){min-height:34px;padding:0 12px;font-size:.84rem}
:where(.btn-lg,.btn-large){min-height:50px;padding:0 26px;font-size:1rem;border-radius:var(--r)}
:where(.btn-block,.w-full){width:100%}
:where(.icon-btn,.btn-icon){width:40px;min-height:40px;padding:0;border-radius:var(--r-sm)}
:where(button:disabled,.btn:disabled,.btn[aria-disabled=true],input:disabled,textarea:disabled,select:disabled){opacity:.5;cursor:not-allowed;transform:none;filter:none}

/* layout */
:where(${ROOTS}){width:100%;max-width:var(--maxw);margin-inline:auto;padding:28px 24px 72px}
:where(.container,.wrapper,.app,.App,.page) :where(.container,.wrapper,.page){padding-inline:0;padding-top:0}
/* a page with no wrapper at all: centre its content */
:where(body:not(:has(>:is(#root,#app,.container,.wrapper,.app,.App,.page,main,header,section,.hero,nav,canvas)))){padding:28px max(24px,calc((100% - var(--maxw))/2)) 72px}
:where(${HEADERS}){position:sticky;top:0;z-index:40;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;
  margin:0 0 28px;padding:14px 22px;background:color-mix(in srgb,var(--bg) 74%,transparent);-webkit-backdrop-filter:saturate(1.5) blur(16px);backdrop-filter:saturate(1.5) blur(16px);
  border:1px solid var(--border);border-radius:var(--r-lg);box-shadow:var(--shadow-sm)}
:where(${HEADERS}) :where(h1,h2){font-size:1.3rem;margin:0;letter-spacing:-.01em}
:where(${HEADERS}) :where(p){margin:0;font-size:.88rem;color:var(--text-3)}
:where(${HEADERS}) :where(input){width:auto;min-width:min(260px,100%);flex:1 1 220px;max-width:360px}
:where(${HEADERS}) :where(nav,.nav){display:flex;gap:6px;flex-wrap:wrap}
:where(footer,.footer){padding:36px 24px;text-align:center;font-size:.86rem;color:var(--text-3)}
:where(.hero){position:relative;text-align:center;padding:72px 24px 56px;margin-bottom:24px}
:where(.hero) :where(h1){font-size:clamp(2.4rem,1.5rem + 3.6vw,4.2rem);margin-bottom:.35em}
:where(.hero) :where(p){font-size:1.15rem;max-width:640px;margin-inline:auto}
:where(.hero) :where(.actions,.row,.cta-row){justify-content:center;margin-top:28px}
:where(.section){margin:44px 0}
:where(.section-title){display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:16px}
:where(.grid,.cards,.card-grid,.gallery){display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:18px}
:where(.row,.flex,.inline,.actions,.card-actions,.button-row,.btn-group){display:flex;align-items:center;gap:10px;flex-wrap:wrap}
:where(.toolbar,.between){display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px}
:where(.stack,.col,.column){display:flex;flex-direction:column;gap:12px}
:where(.spacer,.grow){flex:1}
:where(.center){display:grid;place-items:center;text-align:center}
:where(.search,.search-bar,.search-box){position:relative;max-width:420px}

/* surfaces */
:where(.card,.panel,.box,.tile,.note,.note-card){position:relative;background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);padding:22px;box-shadow:var(--shadow-sm);
  transition:transform var(--t) var(--ease),box-shadow var(--t),border-color var(--t)}
:where(.card,.tile,.note,.note-card):hover{transform:translateY(-2px);box-shadow:var(--shadow);border-color:var(--border-2)}
:where(.card,.panel,.box,.tile,.note,.note-card) :where(h2,h3,h4){font-size:1.12rem;margin-bottom:.4em}
:where(.card,.panel,.box,.tile,.note,.note-card) :where(p:last-child){margin-bottom:0}
:where(.card-header){display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
:where(.card-actions){margin-top:16px}
:where(.glass){background:color-mix(in srgb,var(--surface) 62%,transparent);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px)}
:where(.list,.items,.list-group){list-style:none;margin:0;padding:0;display:grid;gap:10px}
:where(.list>li,.items>li,.list-item,.list-group-item){display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0;padding:14px 16px;
  background:var(--surface);border:1px solid var(--border);border-radius:var(--r);transition:border-color var(--t),transform var(--t) var(--ease),box-shadow var(--t)}
:where(.list>li,.items>li,.list-item,.list-group-item):hover{border-color:var(--border-2);box-shadow:var(--shadow-sm)}
:where(.done,.completed) :where(span,.title,p,label){text-decoration:line-through;color:var(--text-3)}
/* plain lists whose items hold a heading or buttons are lists of cards */
:where(ul:has(>li>:is(h2,h3,h4,button,input[type=checkbox])),ol:has(>li>:is(h2,h3,h4,button,input[type=checkbox]))){list-style:none;padding:0;display:grid;gap:10px}
:where(ul,ol)>:where(li:has(>:is(h2,h3,h4,button,input[type=checkbox]))){margin:0;padding:16px 18px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);animation:fu-in .4s var(--ease) both;transition:border-color var(--t),box-shadow var(--t)}
:where(ul,ol)>:where(li:has(>:is(h2,h3,h4,button,input[type=checkbox]))):hover{border-color:var(--border-2);box-shadow:var(--shadow-sm)}
:where(li) :where(h2,h3,h4){font-size:1.08rem;margin-bottom:.3em}
:where(li)>:where(button+button){margin-left:8px}
:where(table){width:100%;border-collapse:separate;border-spacing:0;font-size:.93rem;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);overflow:hidden}
:where(th){text-align:left;font-size:.76rem;font-weight:650;letter-spacing:.05em;text-transform:uppercase;color:var(--text-3);background:var(--surface-2)}
:where(th,td){padding:12px 16px;border-bottom:1px solid var(--border);vertical-align:middle}
:where(tbody tr:last-child td){border-bottom:0}
:where(tbody tr){transition:background-color var(--t)}
:where(tbody tr:hover){background:var(--hover)}
:where(.table-wrap,.table-container){overflow-x:auto;border-radius:var(--r)}

/* feedback */
:where(.badge,.tag,.chip,.pill){display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:.76rem;font-weight:650;line-height:1.5;white-space:nowrap;
  color:var(--accent-ink);background:var(--accent-soft);border:1px solid color-mix(in srgb,var(--accent) 22%,transparent)}
:where(.badge,.tag,.chip,.pill):where(.success,.ok,.green){color:var(--ok);background:var(--ok-soft);border-color:color-mix(in srgb,var(--ok) 25%,transparent)}
:where(.badge,.tag,.chip,.pill):where(.warning,.warn,.pending,.yellow){color:var(--warn);background:var(--warn-soft);border-color:color-mix(in srgb,var(--warn) 25%,transparent)}
:where(.badge,.tag,.chip,.pill):where(.danger,.error,.red,.overdue){color:var(--err);background:var(--err-soft);border-color:color-mix(in srgb,var(--err) 25%,transparent)}
:where(.alert,.notice,.callout,.info-box,.error:not(.badge,.tag,.chip,.pill,input,textarea,select,label),.error-message,.alert-error,.alert-danger,.success-message,.alert-success,.alert-warning,[role=alert]){
  display:flex;align-items:flex-start;gap:10px;margin:0 0 16px;padding:12px 16px;border-radius:var(--r);font-size:.93rem;line-height:1.5;
  color:var(--text);background:var(--accent-soft);border:1px solid color-mix(in srgb,var(--accent) 28%,transparent);animation:fu-in .3s var(--ease) both}
:where(.error:not(.badge,.tag,.chip,.pill,input,textarea,select,label),.error-message,.alert-error,.alert-danger,[role=alert]){color:var(--text);background:var(--err-soft);border-color:color-mix(in srgb,var(--err) 35%,transparent)}
:where(.error:not(.badge,.tag,.chip,.pill,input,textarea,select,label),.error-message,.alert-error,.alert-danger,[role=alert])::before{content:"!";flex:none;display:grid;place-items:center;width:20px;height:20px;margin-top:1px;border-radius:50%;font-size:.75rem;font-weight:800;color:#fff;background:var(--err)}
:where(.success-message,.alert-success){background:var(--ok-soft);border-color:color-mix(in srgb,var(--ok) 35%,transparent)}
:where(.alert-warning){background:var(--warn-soft);border-color:color-mix(in srgb,var(--warn) 35%,transparent)}
:where(.empty,.empty-state,.no-results,.no-data){display:grid;justify-items:center;gap:8px;text-align:center;padding:52px 24px;color:var(--text-3);
  background:color-mix(in srgb,var(--surface) 55%,transparent);border:1.5px dashed var(--border-2);border-radius:var(--r-lg)}
:where(.empty,.empty-state,.no-results,.no-data)::before{content:"✦";display:grid;place-items:center;width:52px;height:52px;margin-bottom:6px;border-radius:16px;font-size:22px;
  color:var(--accent-ink);background:linear-gradient(135deg,var(--accent-soft),transparent);border:1px solid var(--border)}
:where(.empty,.empty-state,.no-results,.no-data) :where(h2,h3,h4,strong){margin:0;font-size:1.05rem;color:var(--text)}
:where(.empty,.empty-state,.no-results,.no-data) :where(p){margin:0;max-width:420px}
:where(.spinner,.loader){width:30px;height:30px;margin:28px auto;border-radius:50%;border:3px solid var(--border-2);border-top-color:var(--accent);animation:fu-spin .8s linear infinite}
:where(.loading){padding:28px;text-align:center;color:var(--text-3);animation:fu-pulse 1.4s ease-in-out infinite}
:where(.skeleton){min-height:16px;border-radius:var(--r-sm);background:linear-gradient(90deg,var(--surface-2) 25%,var(--hover) 50%,var(--surface-2) 75%);background-size:200% 100%;animation:fu-shimmer 1.3s linear infinite}
:where(.toast,.snackbar){position:fixed;left:50%;bottom:24px;z-index:200;padding:12px 18px;border-radius:var(--r);font-weight:550;color:var(--bg);background:var(--text);box-shadow:var(--shadow-lg);
  transform:translateX(-50%);animation:fu-toast .3s var(--ease) both}
:where(.avatar){display:grid;place-items:center;flex:none;width:40px;height:40px;overflow:hidden;border-radius:50%;font-weight:700;color:var(--accent-text);background:linear-gradient(135deg,var(--accent),var(--accent-2))}
:where(.avatar) :where(img){width:100%;height:100%;object-fit:cover}
:where(.stat-value){font-family:var(--font-heading);font-size:2rem;font-weight:700;letter-spacing:-.02em;color:var(--text);line-height:1.1}
:where(.stat-label){font-size:.78rem;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--text-3)}

/* overlays and tabs */
:where(.modal-backdrop,.modal-overlay,.overlay,.backdrop){position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:20px;
  background:rgba(5,6,12,.55);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);animation:fu-fade .2s ease both}
:where(.modal,.dialog,dialog){width:min(540px,100%);max-height:calc(100vh - 40px);overflow:auto;padding:26px;color:var(--text);background:var(--surface);
  border:1px solid var(--border-2);border-radius:var(--r-lg);box-shadow:var(--shadow-lg);animation:fu-pop .25s var(--ease) both}
:where(dialog::backdrop){background:rgba(5,6,12,.55);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
:where(.tabs,.segmented,.filters,.filter-bar){display:inline-flex;flex-wrap:wrap;gap:4px;padding:4px;background:var(--surface-2);border:1px solid var(--border);border-radius:calc(var(--r-sm) + 4px)}
:where(.tabs,.segmented,.filters,.filter-bar)>:where(button,a,.tab){min-height:34px;padding:0 14px;color:var(--text-2);background:transparent;border-color:transparent;box-shadow:none;transform:none;filter:none}
:where(.tabs,.segmented,.filters,.filter-bar)>:where(button,a,.tab):hover{color:var(--text);background:var(--hover);border-color:transparent}
:where(.tabs,.segmented,.filters,.filter-bar)>:where(.active,[aria-selected=true],[aria-pressed=true],[aria-current]){color:var(--text);background:var(--surface);border-color:var(--border-2);box-shadow:var(--shadow-sm)}

/* motion */
@keyframes fu-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes fu-fade{from{opacity:0}}
@keyframes fu-pop{from{opacity:0;transform:translateY(10px) scale(.98)}}
@keyframes fu-toast{from{opacity:0;transform:translate(-50%,12px)}}
@keyframes fu-spin{to{transform:rotate(360deg)}}
@keyframes fu-pulse{50%{opacity:.45}}
@keyframes fu-shimmer{to{background-position:-200% 0}}
:where(${ROOTS})>:where(:not(${HEADERS.split(',').map(s => s.split('>').pop().replace(':first-child', '')).filter(s => s.startsWith('.')).join(',')},header,.modal-backdrop,.overlay)){animation:fu-in .5s var(--ease) both}
:where(${ROOTS})>:where(:nth-child(2)){animation-delay:.05s}
:where(${ROOTS})>:where(:nth-child(3)){animation-delay:.1s}
:where(${ROOTS})>:where(:nth-child(4)){animation-delay:.15s}
:where(${ROOTS})>:where(:nth-child(n+5)){animation-delay:.2s}
:where(.grid,.cards,.card-grid,.gallery,.list,.items)>:where(*){animation:fu-in .4s var(--ease) both}
:where(.grid,.cards,.card-grid,.gallery)>:where(:nth-child(2)){animation-delay:.04s}
:where(.grid,.cards,.card-grid,.gallery)>:where(:nth-child(3)){animation-delay:.08s}
:where(.grid,.cards,.card-grid,.gallery)>:where(:nth-child(n+4)){animation-delay:.12s}

/* phones */
@media (max-width:640px){
  :where(${ROOTS}){padding:16px 14px 56px}
  :where(${HEADERS}){padding:12px 14px;margin-bottom:20px;border-radius:var(--r)}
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
