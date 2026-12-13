// The reviewer's eyes on the code (the preview audit in preview.js is its eyes on the page):
// class names that no CSS defines, colours hard-coded instead of taken from the theme.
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

export function styleFindings(files) {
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
  return out;
}
