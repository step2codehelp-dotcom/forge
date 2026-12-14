// Code the person selected in the editor to ask about ("select code and ask"). A reference is
// { path, start, end, code }: 1-based whole lines, and the selected text as it was then.

export const MAX_REFS = 4;
export const MAX_REF_CHARS = 12000;

const lineOf = (text, pos) => {
  let n = 1;
  for (let i = text.indexOf('\n'); i !== -1 && i < pos; i = text.indexOf('\n', i + 1)) n++;
  return n;
};

/** A reference from a selection in `doc` (character offsets). null when nothing but spaces is selected. */
export function makeRef(path, doc, from, to) {
  const text = String(doc || '');
  let a = Math.max(0, Math.min(from, to)), b = Math.min(text.length, Math.max(from, to));
  if (!text.slice(a, b).trim()) return null;
  // A selection that ends at the start of a line (after its line break) ends on the line before.
  if (b > a && text[b - 1] === '\n') b--;
  let code = text.slice(a, b), cut = 0;
  if (code.length > MAX_REF_CHARS) {
    const kept = code.slice(0, MAX_REF_CHARS);
    cut = code.split('\n').length - kept.split('\n').length;
    code = kept;
  }
  const ref = { path: path, start: lineOf(text, a), end: lineOf(text, b), code: code };
  if (cut) ref.cut = cut;
  return ref;
}

/** "app.js · line 4", "src/App.jsx · lines 12-20" */
export function refLabel(r) {
  return r.path.split('/').pop() + ' · ' + (r.start === r.end ? 'line ' + r.start : 'lines ' + r.start + '–' + r.end);
}

/** Add a reference: the same lines again change nothing; past MAX_REFS the oldest goes. */
export function addRef(list, ref) {
  const out = (list || []).filter(r => !(r.path === ref.path && r.start === ref.start && r.end === ref.end));
  out.push(ref);
  return out.slice(-MAX_REFS);
}

/**
 * The reference against the file as it is now: the same lines when they still hold the code, else
 * the place the code moved to, else { gone: true } (the code changed) or { missing: true } (no file).
 */
export function relocate(ref, doc) {
  if (doc == null) return Object.assign({}, ref, { missing: true });
  const text = String(doc), lines = text.split('\n');
  const code = ref.code.replace(/\r\n/g, '\n');
  const here = lines.slice(ref.start - 1, ref.end).join('\n');
  const clean = Object.assign({}, ref); delete clean.gone; delete clean.missing;
  if (here.includes(code)) return clean;
  const at = text.indexOf(code);
  if (at < 0) return Object.assign(clean, { gone: true });
  // Of several matches, the one nearest the old place.
  let best = at;
  for (let i = text.indexOf(code, at + 1); i !== -1; i = text.indexOf(code, i + 1)) {
    if (Math.abs(lineOf(text, i) - ref.start) < Math.abs(lineOf(text, best) - ref.start)) best = i;
  }
  const start = lineOf(text, best);
  return Object.assign(clean, { start: start, end: start + code.split('\n').length - 1 });
}

const LANG = { js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx', html: 'html', htm: 'html', css: 'css', scss: 'scss', py: 'python', json: 'json', md: 'markdown', sql: 'sql', sh: 'bash', vue: 'vue', svelte: 'svelte', yml: 'yaml', yaml: 'yaml' };
function fenced(path, code) {
  const ext = (path.match(/\.([a-z0-9]+)$/i) || [])[1];
  let ticks = '```';
  while (code.includes(ticks)) ticks += '`';
  return ticks + (LANG[String(ext).toLowerCase()] || '') + '\n' + code + '\n' + ticks;
}

/** The part of a prompt that shows what the person selected. '' when nothing is. */
export function refsPrompt(refs) {
  if (!refs || !refs.length) return '';
  const out = ['# Code the user selected in the editor',
    'The request below is about this code. These are excerpts, not whole files: to change one, use an EDIT block on its file (or rewrite the whole file with a FILE block).'];
  refs.forEach(r => {
    const where = r.path + ', ' + (r.start === r.end ? 'line ' + r.start : 'lines ' + r.start + '-' + r.end);
    out.push('', 'Excerpt of ' + where + (r.missing ? ' (this file is no longer in the project)' : r.gone ? ' (as it was when selected: the file has changed since)' : '') + ':',
      fenced(r.path, r.code) + (r.cut ? '\n(' + r.cut + ' more selected lines are not shown)' : ''));
  });
  return out.join('\n');
}
