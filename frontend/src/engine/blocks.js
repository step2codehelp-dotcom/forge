// Reads the blocks the model writes (plan section 8.2) out of a streamed answer.
// The whole answer so far is parsed again on every update: simple, and fast enough for
// answers of a few hundred KB. Unclosed blocks are returned with closed: false (drafts).

// Smaller models often get the markers slightly wrong: two ">" instead of three, END_FILE,
// a bare <<<END>>>, a missing END before the next file. All of those are read too.
const OPEN_RE = /<<<\s*(FILE|EDIT)\s+path\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^\s>]+))\s*>{2,3}|<<<\s*RUN\s*>{2,3}/g;
const END_RE = {
  FILE: /<<<\s*END(?:[\s_-]*FILE)?\s*>{2,3}/g,
  EDIT: /<<<\s*END(?:[\s_-]*EDIT)?\s*>{2,3}/g,
  RUN: /<<<\s*END(?:[\s_-]*RUN)?\s*>{2,3}/g
};
const NEXT_OPEN = /<<<\s*(?:FILE|EDIT)\s+path\s*=/g;
// Where a block ends: its END marker, or else the next block's start (a forgotten END).
function blockEnd(src, kind, start) {
  const re = END_RE[kind]; re.lastIndex = start;
  const e = re.exec(src);
  NEXT_OPEN.lastIndex = start;
  const n = NEXT_OPEN.exec(src);
  if (e && (!n || e.index < n.index)) return { at: e.index, after: e.index + e[0].length };
  if (n) return { at: n.index, after: n.index };
  return null;
}
/** Text that still looks like a FILE or EDIT block after parsing: the model used a format Forge can't read. */
export const UNREAD_BLOCK = /<<<\s*(?:FILE|EDIT)\b/;
// Some models number every line of the plan answer ("3. - [ ] 1. Step"), so a leading number is allowed.
const PLAN_LINE = /^\s*(?:\d+[.)]\s+)?[-*]\s*\[([ xX])\]\s*(?:(\d+)[.)]\s*)?(.+?)\s*$/;
const TEMPLATE_LINE = /^\s*(?:\d+[.)]\s+)?\**\s*TEMPLATE\s*\**\s*:\s*\**\s*`?([a-z0-9-]+)`?\s*\**\s*$/im;
const TEMPLATE_ANY = /^\s*(?:\d+[.)]\s+)?\**\s*TEMPLATE\s*\**\s*:/i;
// NAME: a short name for the app, which becomes the project's name in the sidebar.
const NAME_LINE = /^\s*(?:\d+[.)]\s+)?\**\s*NAME\s*\**\s*:\s*\**\s*`?([^`*\n]{2,60}?)`?\s*\**\s*$/im;
const NAME_ANY = /^\s*(?:\d+[.)]\s+)?\**\s*NAME\s*\**\s*:/i;

const CODE_LINE = /[;{}(,[]\s*$|^\s*<\/?[A-Za-z][\w.:-]*(?:\s|>|\/>|$)|\bclassName=|=>|^\s*(?:import|export|const|let|var|function|return|def|class|async|await)\b|^\s*"[\w./-]+"\s*:/;
/** The lines of an answer's text that are not inside a ``` fence. */
function unfenced(text) {
  let fence = false;
  return String(text || '').split('\n').filter(l => { if (/^\s*```/.test(l)) { fence = !fence; return false; } return !fence; });
}
/**
 * The answer is code with no FILE or EDIT block around it (and not in a ``` fence, as an explanation would be).
 * A model that wrote the file in its hidden reasoning answers like this, often from partway through the file.
 * Nothing in it reached the files.
 */
export function bareCode(parsed) {
  if (!parsed || parsed.files.length || parsed.edits.length) return false;
  const lines = unfenced(parsed.segments.filter(s => s.type === 'text').map(s => s.text).join('\n')).filter(l => l.trim());
  const code = lines.filter(l => CODE_LINE.test(l)).length;
  return code >= 8 && code >= lines.length * 0.6;
}
/** The project file a piece of code came from: the one that holds most of its longer lines, or null. */
export function fragmentFile(files, text) {
  const lines = [...new Set(String(text || '').split('\n').map(l => l.trim()).filter(l => l.length >= 24))].slice(0, 80);
  let best = null, hits = 1;
  Object.keys(files || {}).forEach(p => {
    if (/(^|\/)node_modules\//.test(p)) return;
    const f = String(files[p] || '');
    const n = lines.filter(l => f.includes(l)).length;
    if (n > hits) { best = p; hits = n; }
  });
  return best;
}

/** A safe project path: forward slashes, no leading slash, no "..", or null. */
export function cleanPath(p) {
  // Models sometimes leave quotes, backticks or brackets around the path: path="app.js") or path=`app.js`.
  let s = String(p || '').trim().replace(/^[\s"'`([{<]+/, '').replace(/[\s"'`)\]}>,;:]+$/, '');
  s = s.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '');
  s = s.replace(/\/{2,}/g, '/');
  if (!s || s.length > 300 || /^[a-zA-Z]:/.test(s)) return null;
  if (s.split('/').some(part => part === '..' || part === '.' || part === '')) return null;
  // Every part needs a letter or digit: "..." or "-" is a model's slip, not a file.
  if (s.split('/').some(part => !/[\p{L}\p{N}]/u.test(part))) return null;
  if (/[\u0000-\u001f<>|"*?]/.test(s)) return null;
  return s;
}

// Models often wrap a block's content in a ``` fence: remove it.
function unfence(s) {
  let t = s.replace(/^\r?\n/, '');
  const m = /^```[\w.+-]*[ \t]*\r?\n/.exec(t);
  if (m) {
    t = t.slice(m[0].length);
    t = t.replace(/\r?\n?```[ \t]*\r?\n?$/, '\n');
  }
  return t;
}
function finishContent(s, closed) {
  let t = unfence(s).replace(/\r\n/g, '\n');
  if (closed) t = t.replace(/\n+$/, '') + '\n';
  return t;
}
function splitEdit(body) {
  const pairs = [];
  // Many models know the merge-conflict style: <<<<<<< SEARCH, =======, >>>>>>> REPLACE. Read it as Forge's own.
  if (/^[ \t]*<{5,9}[ \t]*SEARCH\b/m.test(body)) {
    body = body.replace(/^[ \t]*<{5,9}[ \t]*SEARCH\b[^\n]*$/gm, '<<<SEARCH>>>').replace(/^[ \t]*={5,9}[ \t]*$/gm, '<<<REPLACE>>>')
      .replace(/^[ \t]*>{5,9}[ \t]*REPLACE\b[^\n]*\r?\n?/gm, '');
  }
  body = body.replace(/[ \t]*<<<\s*END[\s_-]*(?:SEARCH|REPLACE)\s*>{2,3}[ \t]*\r?\n?/g, '')
    .replace(/<<<\s*SEARCH\s*>{2,3}/g, '<<<SEARCH>>>').replace(/<<<\s*REPLACE\s*>{2,3}/g, '<<<REPLACE>>>');
  const re = /<<<SEARCH>>>\r?\n?([\s\S]*?)<<<REPLACE>>>\r?\n?([\s\S]*?)(?=<<<SEARCH>>>|$)/g;
  let m;
  while ((m = re.exec(body))) {
    pairs.push({ search: m[1].replace(/\r\n/g, '\n').replace(/\n$/, ''), replace: m[2].replace(/\r\n/g, '\n').replace(/\n$/, '') });
  }
  return pairs;
}
// Hide a half-received marker such as "<<<FI" at the very end of the stream.
function trimPartialMarker(s) {
  const i = s.lastIndexOf('<<<');
  if (i >= 0 && s.indexOf('>>', i) < 0 && s.length - i < 60) return s.slice(0, i);
  return s;
}
// Drop ``` fence lines left around blocks in the prose.
function tidyProse(s) {
  // Fences and stray block markers (a model's extra <<<END FILE>>>) are not prose.
  return s.replace(/^[ \t]*```[\w.+-]*[ \t]*$/gm, '').replace(/^[ \t]*<<<[ \t]*[A-Z][A-Z ]*[^\n>]*>>>[ \t]*$/gm, '').replace(/\n{3,}/g, '\n\n');
}

/**
 * Parse an answer. Returns:
 * { segments, files, edits, runs, prose, plan, template }
 * segments keep the order: {type:'text'|'file'|'edit'|'run', ...}
 */
export function parseBlocks(text) {
  const src = String(text || '');
  const segments = [];
  let pos = 0;
  OPEN_RE.lastIndex = 0;
  let m;
  while ((m = OPEN_RE.exec(src))) {
    if (m.index < pos) continue;
    if (m.index > pos) segments.push({ type: 'text', text: src.slice(pos, m.index) });
    const kind = m[1] || 'RUN';
    const start = m.index + m[0].length;
    const end = blockEnd(src, kind, start);
    const closed = !!end;
    let body = src.slice(start, closed ? end.at : src.length);
    if (!closed) body = trimPartialMarker(body);
    if (kind === 'RUN') {
      segments.push({ type: 'run', cmd: body.trim(), closed: closed });
    } else {
      const raw = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4];
      const path = cleanPath(raw);
      if (kind === 'FILE') segments.push({ type: 'file', path: path, rawPath: raw, content: finishContent(body, closed), closed: closed });
      else segments.push({ type: 'edit', path: path, rawPath: raw, pairs: splitEdit(unfence(body)), closed: closed });
    }
    pos = closed ? end.after : src.length;
    OPEN_RE.lastIndex = pos;
  }
  if (pos < src.length) segments.push({ type: 'text', text: trimPartialMarker(src.slice(pos)) });
  const prose = tidyProse(segments.filter(s => s.type === 'text').map(s => s.text).join('\n')).trim();
  return {
    segments: segments,
    files: segments.filter(s => s.type === 'file'),
    edits: segments.filter(s => s.type === 'edit'),
    runs: segments.filter(s => s.type === 'run'),
    prose: prose,
    plan: parsePlan(prose),
    template: (TEMPLATE_LINE.exec(prose) || [])[1] || null,
    name: ((NAME_LINE.exec(prose) || [])[1] || '').replace(/["']/g, '').trim() || null
  };
}

/** The Markdown checklist in a planning answer: [{title, done}]. */
export function parsePlan(text) {
  const out = [];
  String(text || '').split('\n').forEach(line => {
    const m = PLAN_LINE.exec(line);
    if (m) out.push({ title: m[3].replace(/\*\*/g, '').trim(), done: m[1] !== ' ' });
  });
  return out;
}

/** The prose of a planning answer without the plan lines and TEMPLATE line. */
export function planIntro(text) {
  return String(text || '').split('\n').filter(l => !PLAN_LINE.test(l) && !TEMPLATE_ANY.test(l) && !NAME_ANY.test(l) && !/^\s*(?:\d+[.)]\s+)?\**PLAN\**\s*:?\s*$/i.test(l))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim().replace(/^1[.)]\s+/, '');
}

function countOf(hay, needle) {
  if (!needle) return 0;
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) >= 0) { n++; i += needle.length; }
  return n;
}

/**
 * Apply one SEARCH/REPLACE pair. The SEARCH text must match exactly once (section 8.3).
 * Falls back to ignoring trailing spaces and line endings, still requiring one match.
 * Returns {ok, content} or {ok:false, reason:'not_found'|'ambiguous'|'empty'}.
 */
export function applyEdit(content, search, replace) {
  const doc = String(content == null ? '' : content).replace(/\r\n/g, '\n');
  const find = String(search || '').replace(/\r\n/g, '\n');
  if (!find.trim()) return { ok: false, reason: 'empty' };
  const n = countOf(doc, find);
  if (n === 1) return { ok: true, content: doc.replace(find, () => replace) };
  if (n > 1) return { ok: false, reason: 'ambiguous' };
  // Line-based match that ignores trailing whitespace.
  const lines = doc.split('\n'), want = find.split('\n').map(l => l.replace(/\s+$/, ''));
  while (want.length && want[want.length - 1] === '') want.pop();
  while (want.length && want[0] === '') want.shift();
  if (!want.length) return { ok: false, reason: 'empty' };
  const hits = [];
  for (let i = 0; i + want.length <= lines.length; i++) {
    let ok = true;
    for (let j = 0; j < want.length; j++) { if (lines[i + j].replace(/\s+$/, '') !== want[j]) { ok = false; break; } }
    if (ok) hits.push(i);
    if (hits.length > 1) break;
  }
  if (hits.length !== 1) return { ok: false, reason: hits.length ? 'ambiguous' : 'not_found' };
  const out = lines.slice(0, hits[0]).concat(String(replace).split('\n'), lines.slice(hits[0] + want.length));
  return { ok: true, content: out.join('\n') };
}

/** Apply every pair of an EDIT block in order. Stops at the first pair that fails. */
export function applyEditBlock(content, pairs) {
  let cur = content;
  for (let i = 0; i < pairs.length; i++) {
    const r = applyEdit(cur, pairs[i].search, pairs[i].replace);
    if (!r.ok) return { ok: false, reason: r.reason, pair: i };
    cur = r.content;
  }
  return { ok: true, content: cur };
}
