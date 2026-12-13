// The reviewer's eyes on the code (the preview audit in preview.js is its eyes on the page):
// class names that no CSS defines, colours hard-coded instead of taken from the theme, and the
// habits that make an app look like a generic AI template. Those checks follow Impeccable's
// detector (github.com/pbakaus/impeccable, Apache-2.0), rewritten for Forge's own files.
// Each finding is one plain sentence that goes to the reviewer agent.

const MARKUP = /\.(html?|jsx|tsx|js|mjs|vue|svelte)$/i;
const SKIP = /(^|\/)(node_modules|dist|build|\.forge)\/|\.min\.js$|(^|\/)(vite\.config|eslint|test|tests?\/)/i;
// Classes that are only hooks for scripts or come from icon sets.
const IGNORE = /^(js-|is-|has-|fa-?|bi-?|material|icon-|lucide|sr-only$|visually-hidden$)/;

/** Every class name the CSS files define. */
export function definedClasses(files) {
  const out = new Set();
  for (const p of Object.keys(files)) {
    if (!/\.css$/i.test(p)) continue;
    const css = String(files[p]).replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\([^)]*\)/g, '');
    const re = /\.(-?[_a-zA-Z][\w-]*)/g;
    let m;
    while ((m = re.exec(css))) out.add(m[1]);
  }
  // CSS written inside the markup (<style> blocks, styled strings) counts too.
  for (const p of Object.keys(files)) {
    if (!MARKUP.test(p) || SKIP.test(p)) continue;
    const src = String(files[p]);
    const blocks = src.match(/<style[^>]*>[\s\S]*?<\/style>|`[^`]*\{[^`]*\}[^`]*`/g) || [];
    for (const b of blocks) { const re = /\.(-?[_a-zA-Z][\w-]*)\s*[{,:.\s>+~[]/g; let m; while ((m = re.exec(b))) out.add(m[1]); }
  }
  return out;
}

/** Class names the markup uses, with the first file that uses each. Only literal names count. */
export function usedClasses(files) {
  const used = new Map();
  const add = (names, p) => String(names).split(/\s+/).forEach(n => {
    n = n.trim();
    if (n && /^-?[_a-zA-Z][\w-]*$/.test(n) && !used.has(n)) used.set(n, p);
  });
  for (const p of Object.keys(files)) {
    if (!MARKUP.test(p) || SKIP.test(p)) continue;
    const src = String(files[p]);
    let m;
    const attr = /\bclass(?:Name)?\s*=\s*(?:"([^"{}$]*)"|'([^'{}$]*)'|\{\s*["'`]([^"'`{}$]*)["'`]\s*\})/g;
    while ((m = attr.exec(src))) add(m[1] || m[2] || m[3] || '', p);
    // Template literals: the fixed parts, e.g. `card ${done ? 'done' : ''}` -> card, done
    const tl = /\bclass(?:Name)?\s*=\s*\{`([^`]*)`\}/g;
    while ((m = tl.exec(src))) {
      add(m[1].replace(/\$\{[^}]*\}/g, ' '), p);
      (m[1].match(/\$\{[^}]*\}/g) || []).forEach(x => (x.match(/['"]([\w -]+)['"]/g) || []).forEach(q => add(q.slice(1, -1), p)));
    }
    const list = /classList\.(?:add|toggle|remove)\(\s*["']([\w -]+)["']/g;
    while ((m = list.exec(src))) add(m[1], p);
  }
  return used;
}

/** What the reviewer should fix, as sentences. */
/** [className, file] for every class the markup uses that no CSS defines. */
export function missingClasses(files) {
  const defined = definedClasses(files), missing = [];
  usedClasses(files).forEach((p, n) => { if (!defined.has(n) && !IGNORE.test(n)) missing.push([n, p]); });
  return missing;
}

export function styleFindings(files, o) {
  const out = [];
  const missing = missingClasses(files);
  if (missing.length) {
    const byFile = {};
    missing.forEach(([n, p]) => { (byFile[p] = byFile[p] || []).push('.' + n); });
    out.push('These class names are used but no CSS defines them, so those parts have no styling: ' +
      Object.keys(byFile).map(p => byFile[p].slice(0, 14).join(', ') + ' (' + p + ')').join('; ') +
      '. Give each a rule in the app\'s CSS, or use the Forge UI class that fits.');
  }
  let hard = 0, where = '';
  for (const p of Object.keys(files)) {
    if (!MARKUP.test(p) || SKIP.test(p)) continue;
    const src = String(files[p]);
    const n = (src.match(/style\s*=\s*\{\{[^}]*(#[0-9a-f]{3,8}\b|rgba?\()|style\s*=\s*"[^"]*(#[0-9a-f]{3,8}\b|rgba?\()/gi) || []).length;
    if (n && !where) where = p;
    hard += n;
  }
  if (hard >= 3) out.push(hard + ' inline styles hard-code colours (first in ' + where + '). Move them to CSS classes that use the theme variables.');
  return out.concat(templateFindings(files, o));
}

// ------------------------------------------------------------------ AI-template habits
const KIT_CSS_FILE = /(^|\/)(forge-ui|theme)\.css$/;
const hexHue = h => {
  let x = h.replace('#', '');
  if (x.length === 3 || x.length === 4) x = x.slice(0, 3).split('').map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (d < 0.12) return null;                                   // grey: no hue to judge
  const sat = d / (1 - Math.abs(2 * l - 1));
  if (sat < 0.3) return null;
  let hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue *= 60;
  return hue < 0 ? hue + 360 : hue;
};
/** The app's own CSS rules as [selector, body, path]: CSS files and <style> blocks, never the kit. */
function appRules(files) {
  const out = [];
  for (const p of Object.keys(files)) {
    if (SKIP.test(p) || KIT_CSS_FILE.test(p)) continue;
    let css = '';
    if (/\.(css|scss)$/i.test(p)) css = String(files[p]);
    else if (/\.html?$/i.test(p)) css = (String(files[p]).match(/<style[^>]*>[\s\S]*?<\/style>/gi) || []).join('\n');
    if (!css) continue;
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(css))) out.push([m[1].trim(), m[2], p]);
  }
  return out;
}
const splitLayers = v => { const out = []; let depth = 0, cur = ''; for (const ch of v) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map(x => x.trim()); };

/** What makes the app look like a generic AI template, as findings for the reviewer. */
export function templateFindings(files, o) {
  const goal = String((o && o.goal) || '').toLowerCase();
  const out = [], rules = appRules(files);
  const first = (list, f) => { const r = list.find(f); return r ? r[0].slice(0, 60) + ' in ' + r[2] : ''; };
  const decl = (body, prop) => { const m = new RegExp('(?:^|;)\\s*' + prop + '\\s*:\\s*([^;]+)', 'i').exec(body); return m ? m[1].trim() : ''; };
  const markup = Object.keys(files).filter(p => MARKUP.test(p) && !SKIP.test(p)).map(p => [p, String(files[p])]);

  // gradient text
  const gtext = rules.filter(r => /background-clip\s*:\s*text/i.test(r[1]));
  const gclass = markup.find(([, src]) => /\bclass(Name)?\s*=\s*["'{`][^"'`}]*\bgradient-text\b/.test(src));
  if (gtext.length || gclass) out.push('Gradient text (' + (gtext.length ? first(gtext, () => true) : '.gradient-text in ' + gclass[0]) + ') is a common AI-template look. Use plain text with more weight or size, or the accent colour.');

  // purple, violet and indigo: the colours AI-made apps reach for most
  if (!/purple|violet|lavender|indigo|lilac|plum|grape|magenta/.test(goal)) {
    const purple = new Set();
    let where = '';
    for (const r of rules) for (const h of r[1].match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []) { const hue = hexHue(h); if (hue != null && hue >= 255 && hue <= 315) { purple.add(h.toLowerCase()); if (!where) where = r[0].slice(0, 50) + ' in ' + r[2]; } }
    if (purple.size) out.push('Purple or violet colours (' + Array.from(purple).slice(0, 4).join(', ') + ', first at ' + where + ') are the most common AI-template palette. Use the theme accent (var(--accent)) instead.');
  }

  // glows: shadows with no offset and a wide blur, in colour
  const glow = rules.filter(r => ['box-shadow', 'text-shadow', 'filter'].some(prop => {
    const v = decl(r[1], prop);
    if (!v || /^none$/i.test(v)) return false;
    if (prop === 'filter') return /drop-shadow\(\s*0(px)?\s+0(px)?\s+([89]|\d{2,})px/i.test(v) && !/rgba?\(\s*0\s*,\s*0\s*,\s*0/i.test(v);
    return splitLayers(v).some(layer => {
      const m = /^(?:inset\s+)?(-?[\d.]+)(?:px)?\s+(-?[\d.]+)(?:px)?\s+([\d.]+)px/i.exec(layer.replace(/^(rgba?\([^)]*\)|#[0-9a-f]+|var\([^)]*\)|[a-z]+)\s+/i, ''));
      return m && +m[1] === 0 && +m[2] === 0 && +m[3] >= 8 && !/rgba?\(\s*0\s*,\s*0\s*,\s*0|#000\b|black|shadow-color/i.test(layer);
    });
  }));
  if (glow.length) out.push(glow.length + ' glow effect' + (glow.length > 1 ? 's' : '') + ' (' + first(glow, () => true) + '). Coloured glows read as an AI template: use no shadow, or a soft offset shadow such as var(--shadow).');

  // glass blur as decoration
  const glass = rules.filter(r => /backdrop-filter\s*:[^;]*blur/i.test(r[1]) && !/modal|overlay|backdrop|dialog|drawer|sheet|lightbox/i.test(r[0]));
  if (glass.length) out.push('Glass blur used as decoration (' + first(glass, () => true) + '). Use a solid surface (var(--surface)) with a border.');

  // a coloured bar down one side of a rounded box
  const side = rules.filter(r => /border-(left|inline-start)(-width)?\s*:\s*([2-9]|\d{2,})px/i.test(r[1]) && /border-radius\s*:\s*(?!0(px)?\s*[;}]|0(px)?$)/i.test(r[1]));
  if (side.length) out.push('A thick border down one side of a rounded box (' + first(side, () => true) + '). Use a full border, a tinted background or a leading icon instead.');

  // hard offset shadows outside a neo-brutalist look
  if (!/brutal|retro|comic|pixel|sticker|y2k/.test(goal)) {
    const hard = rules.filter(r => /box-shadow\s*:\s*-?[1-9]\d*px\s+-?[1-9]\d*px\s+0(px)?\s/i.test(r[1]));
    if (hard.length) out.push('Hard offset shadows (' + first(hard, () => true) + ') do not fit this design. Use a soft shadow (var(--shadow)) or a border.');
  }

  // spaced-out capital labels and eyebrows above headings
  const caps = rules.filter(r => /text-transform\s*:\s*uppercase/i.test(r[1]) && /letter-spacing\s*:\s*(0?\.(0[6-9]|[1-9])\d*em|[2-9](\.\d+)?px)/i.test(r[1]));
  const eyebrow = markup.find(([, src]) => /\bclass(Name)?\s*=\s*["'{`][^"'`}]*\b(eyebrow|kicker|overline|pre-?title|section-(label|tag))\b/.test(src));
  if (eyebrow) out.push('Eyebrow labels above headings (.' + /\b(eyebrow|kicker|overline|pre-?title|section-(?:label|tag))\b/.exec(eyebrow[1])[1] + ' in ' + eyebrow[0] + ') are an AI-template habit. Remove them and let the heading speak.');
  else if (caps.length >= 2) out.push(caps.length + ' styles set small spaced-out capitals (' + first(caps, () => true) + '). Use sentence case with weight or colour for labels.');

  // emoji used as icons
  if (!/emoji/.test(goal)) {
    let n = 0, ex = '';
    for (const [p, src] of markup) {
      const re = /<(button|h[1-4]|a|span|div|i|li|label)\b[^>]*>\s*(?:\{\s*['"`])?\s*(\p{Extended_Pictographic})/gu;
      let m;
      while ((m = re.exec(src))) { n++; if (!ex) ex = m[2] + ' in ' + p; }
    }
    if (n >= 2) out.push(n + ' emoji used as icons (first ' + ex + '). Use Forge UI icons instead, for example <i class="icon icon-plus" aria-hidden="true"></i>.');
  }

  // placeholder text
  const ph = markup.find(([, src]) => /lorem ipsum|\bItem [1-3]\b|Your (Name|Company) Here|John Doe|example@example\.com|Card title/i.test(src));
  if (ph) out.push('Placeholder text in ' + ph[0] + ' (' + /lorem ipsum|\bItem [1-3]\b|Your (?:Name|Company) Here|John Doe|example@example\.com|Card title/i.exec(ph[1])[0] + '). Write real, specific text for this app.');

  // decorative multi-colour gradients
  const grad = rules.filter(r => /(linear|radial|conic)-gradient\(/i.test(r[1]) && !/skeleton|shimmer|loading|progress|chart|bar|meter|track/i.test(r[0]) &&
    ((r[1].match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|var\(--(accent|accent-2|glow)[^)]*\)/gi) || []).length >= 2));
  if (grad.length >= 2) out.push(grad.length + ' decorative gradients (' + first(grad, () => true) + '). Gradient backgrounds and blobs read as an AI template: use flat theme surfaces and let content carry the page.');

  return out;
}

/** Do two findings (one from the code, one from the page) describe the same problem? */
const TOPICS = [/gradient text/i, /glow/i, /emoji/i, /down one side/i, /placeholder text/i, /inside another card/i, /glass blur/i, /purple|violet/i];
export function sameTopic(a, b) { return TOPICS.some(re => re.test(a) && re.test(b)); }
