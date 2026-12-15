// Paper mode's extras for students and researchers (docs/PLAN-STUDENTS.md): the reviewer's score in plain
// words, the author's own sources (a .bib file, a pasted reference list, PDFs), "Check my paper" for a draft
// the author wrote, slides and a poster from a finished paper, viva practice, and citation styles. Everything
// here is plain functions with no model and no network, so it is tested on its own (tests/paperkit.test.mjs).

import { AXES, wordCount, normTitle, repeatedPhrases, texEscape, refsInOrder, figureNumber } from './paper.js';
import { figureTex, figurePreamble } from './figures.js';

const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };

// ---------------------------------------------------------------- the reviewer's score, in plain words
/** The six review points as a student would put them: a short name and the question the reviewer asks. */
export const AXES_PLAIN = {
  depth: ['Idea and depth', 'Is the idea solid and thought through?'],
  execution: ['Method', 'Is the work done carefully and correctly?'],
  evidence: ['Proof and references', 'Is every claim backed by your results or a real paper?'],
  flow: ['Order', 'Does each part lead to the next?'],
  clarity: ['Clear writing', 'Is it easy to read and understand?'],
  style: ['Research style', 'Does it read like a research paper?']
};
/** The score's verdict in plain words: {label, tone, says}. Same bands as PaperOrchestra (80, 65, 50). */
export function bandPlain(score) {
  const s = Number(score) || 0;
  if (s >= 80) return { label: 'Ready to submit', tone: 'ok', says: 'A strict reviewer would likely accept it as it is.' };
  if (s >= 65) return { label: 'Small fixes needed', tone: 'good', says: 'Close. Fix the points below and it is ready.' };
  if (s >= 50) return { label: 'Big fixes needed', tone: 'warn', says: 'The idea is there, but some parts need real work.' };
  return { label: 'Not ready yet', tone: 'bad', says: 'A reviewer would turn it down now. Start with the weakest part.' };
}
/** The six marks in the reviewer's order, with plain names, how much each counts, and which is weakest. */
export function scoreParts(review) {
  const scores = (review && review.scores) || {};
  const parts = AXES.map(([key, , weight]) => ({ key: key, name: AXES_PLAIN[key][0], ask: AXES_PLAIN[key][1], weight: Math.round(weight * 100),
    score: Math.round(Number(scores[key]) || 0) }));
  const low = Math.min(...parts.map(p => p.score));
  parts.forEach(p => { p.weakest = p.score === low && parts.some(q => q.score > low); });
  return parts;
}
/** One line on how the score moved while Forge revised the paper: "58 → 67 after 1 rewrite", or ''. */
export function roundsText(rounds) {
  const kept = (rounds || []).filter(r => r.kept);
  if (kept.length < 2) return '';
  const first = Math.round(kept[0].score), last = Math.round(kept[kept.length - 1].score);
  return 'Forge rewrote the weakest parts and the score went from ' + first + ' to ' + last + '.';
}

// ---------------------------------------------------------------- the author's own references
const unlatex = s => String(s || '').replace(/\\[a-zA-Z]+\s*\{([^{}]*)\}/g, '$1').replace(/\\["'`^~=.uvHckbdrt]\s*\{?([a-zA-Z])\}?/g, '$1')
  .replace(/\\([&%$#_])/g, '$1').replace(/[{}]/g, '').replace(/~/g, ' ').replace(/--/g, '–').replace(/\s+/g, ' ').trim();
const nameFirst = a => { const p = a.split(','); return p.length === 2 ? (p[1].trim() + ' ' + p[0].trim()).trim() : a.trim(); };
const DOI_RE = /\b10\.\d{4,9}\/[^\s"<>{}]+/i;
const cleanDoi = d => String(d || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/[.,;)\]]+$/, '');

/** Entries of a .bib file: [{key, title, authors, year, doi, venue}]. @string, @comment and @preamble are skipped. */
export function parseBib(text) {
  const s = String(text || ''), out = [], re = /@([a-zA-Z]+)\s*([{(])/g;
  let m;
  while ((m = re.exec(s))) {
    const type = m[1].toLowerCase(), close = m[2] === '{' ? '}' : ')';
    let i = re.lastIndex, depth = 1;
    while (i < s.length && depth) { if (s[i] === m[2] || (m[2] === '(' && s[i] === '{')) depth++; else if (s[i] === close || (m[2] === '(' && s[i] === '}')) depth--; i++; }
    const body = s.slice(re.lastIndex, i - 1);
    re.lastIndex = i;
    if (['comment', 'string', 'preamble'].includes(type)) continue;
    const comma = body.indexOf(','), fields = {};
    let j = comma + 1;
    while (comma >= 0 && j < body.length) {
      const fm = /\s*([a-zA-Z_-]+)\s*=\s*/y; fm.lastIndex = j;
      const f = fm.exec(body);
      if (!f) break;
      j = fm.lastIndex;
      let val = '';
      if (body[j] === '{') { let d = 1, k = j + 1; while (k < body.length && d) { if (body[k] === '{') d++; else if (body[k] === '}') d--; k++; } val = body.slice(j + 1, k - 1); j = k; }
      else if (body[j] === '"') { let k = j + 1; while (k < body.length && body[k] !== '"') k++; val = body.slice(j + 1, k); j = k + 1; }
      else { const v = /[^,]*/y; v.lastIndex = j; val = v.exec(body)[0]; j = v.lastIndex; }
      fields[f[1].toLowerCase()] = val;
      const c = /\s*,?/y; c.lastIndex = j; c.exec(body); j = c.lastIndex;
    }
    const title = unlatex(fields.title).replace(/\.$/, '');
    if (!title) continue;
    const year = +(/\d{4}/.exec(fields.year || fields.date || '') || [])[0] || null;
    out.push({ key: body.slice(0, comma).trim(), title: title, authors: unlatex(fields.author).split(/\s+and\s+/i).map(nameFirst).filter(Boolean),
      year: year, doi: cleanDoi(fields.doi || (DOI_RE.exec(fields.url || '') || [])[0]), venue: unlatex(fields.journal || fields.booktitle || fields.publisher || '') });
  }
  return out;
}
/** A pasted reference list as entries: numbered ([1], 1.), separated by blank lines, or one per line (wrapped lines joined). */
export function splitRefList(text) {
  const t = String(text || '').replace(/\r/g, '').replace(/^\s*#*\s*(references|bibliography|works cited|reference list|literature cited)\s*:?\s*$/gim, '');
  const lines = t.split('\n');
  const numbered = /^\s*(\[\d{1,3}\]|\d{1,3}[.)])\s+/, starts = /^\s*[A-Z][A-Za-z'’\-]+,\s+(?:[A-Z]\.|[A-Z][a-z]+)/;
  let entries = [];
  if (lines.filter(l => numbered.test(l)).length >= 2) {
    lines.forEach(l => { if (numbered.test(l)) entries.push(l.replace(numbered, '')); else if (entries.length && l.trim()) entries[entries.length - 1] += ' ' + l.trim(); });
  } else if (/\n\s*\n/.test(t.trim())) entries = t.split(/\n\s*\n/);
  else if (lines.filter(l => starts.test(l)).length >= 2) {
    lines.forEach(l => { if (starts.test(l) || !entries.length) entries.push(l); else if (l.trim()) entries[entries.length - 1] += ' ' + l.trim(); });
  } else entries = lines;
  return entries.map(e => e.replace(/-\s+(?=[a-z])/g, '').replace(/\s+/g, ' ').trim()).filter(e => e.length >= 15);
}
const looksLikeAuthors = s => (s.match(/\b[A-Z]\./g) || []).length >= 2 || /\bet al\b/i.test(s) || (s.match(/,/g) || []).length >= 3;
/** One reference as {raw, title, year, doi}: the title from quotes (IEEE, MLA), after the year (APA, Harvard), or the first sentence that isn't the authors. */
export function parseRef(raw) {
  const r = String(raw || '').replace(/\s+/g, ' ').trim();
  const doi = cleanDoi((DOI_RE.exec(r) || [])[0]);
  const arxiv = (/arXiv[:\s]*(\d{4}\.\d{4,5})/i.exec(r) || [])[1];
  const ym = /\((\d{4})[a-z]?[,)]/.exec(r) || /\b(19[5-9]\d|20[0-4]\d)[a-z]?\b/.exec(r);
  let title = '';
  let m = /[“"]([^”"]{8,}?)[,.]?[”"]/.exec(r);
  if (m) title = m[1];
  if (!title && (m = /\(\s*(?:19|20)\d{2}[a-z]?(?:,[^)]*)?\)\.?\s*(.+?)(?:[.?!](?=\s|$))/.exec(r)) && !/^in\b/i.test(m[1])) title = m[1];
  if (!title && (m = /\b(?:19|20)\d{2}[a-z]?\.\s+(.+?)[.?!](?=\s|$)/.exec(r)) && !looksLikeAuthors(m[1])) title = m[1];
  if (!title) {
    const parts = r.split(/\.\s+(?=[A-Z0-9“"])/);
    title = parts.slice(parts.length > 1 && looksLikeAuthors(parts[0]) ? 1 : 0).find(p => p.split(' ').length >= 4 && !looksLikeAuthors(p) && !/^in\b|\bpp\.|\bvol\.|^https?:/i.test(p)) || '';
  }
  title = title.replace(/[*_]/g, '').replace(/[.,;:\s]+$/, '').trim();
  return { raw: r.slice(0, 600), title: title.length >= 8 ? title.slice(0, 300) : '', year: ym ? +ym[1] : null, doi: doi || (arxiv ? '10.48550/arXiv.' + arxiv : '') };
}
/** References from a file or pasted text: a .bib file, or a reference list in any common style. At most `max`. */
export function refsFromText(text, max) {
  const t = String(text || '');
  const list = /@[a-zA-Z]+\s*[{(]/.test(t) ? parseBib(t).map(b => ({ raw: b.title, title: b.title, year: b.year, doi: b.doi, authors: b.authors }))
    : splitRefList(t).map(parseRef);
  return list.filter(x => x.title || x.doi).slice(0, max || 60);
}
/** What Forge can look up from a paper's own PDF: its title, DOI and year, and its abstract when it has one. */
export function pdfRef(file) {
  const text = String(file.text || ''), head = text.slice(0, 6000);
  const doi = cleanDoi((DOI_RE.exec(head) || [])[0]);
  const ab = /(?:^|\n)#?\s*abstract[\s.:—–-]*\n?([\s\S]{80,1800}?)(?:\n#|\n\s*\n(?:#|\d+\.?\s+|I\.\s+)?(?:keywords|index terms|introduction)\b)/i.exec(head);
  const year = (/\b(19[5-9]\d|20[0-4]\d)\b/.exec(head) || [])[1];
  return { raw: file.name, title: String(file.title || '').replace(/\s+/g, ' ').trim().slice(0, 300), year: year ? +year : null, doi: doi,
    abstract: ab ? ab[1].replace(/\s+/g, ' ').trim().slice(0, 700) : '' };
}
/** The author's checked sources merged into one list, without the same paper twice (same DOI or title). */
export function addSources(have, found, max) {
  const out = (have || []).slice(), seen = new Set();
  out.forEach(p => { seen.add('t:' + normTitle(p.title)); if (p.doi) seen.add('d:' + p.doi.toLowerCase()); });
  (found || []).forEach(p => {
    const ids = ['t:' + normTitle(p.title)].concat(p.doi ? ['d:' + p.doi.toLowerCase()] : []);
    if (ids.some(x => seen.has(x)) || out.length >= (max || 40)) return;
    ids.forEach(x => seen.add(x));
    out.push(p);
  });
  return out;
}
/** "Ruiz", "Ruiz and Sato" or "Ruiz et al." from a list of author names. */
export function authorsShort(authors) {
  const last = a => String(a || '').trim().split(/\s+/).pop();
  const a = (authors || []).filter(Boolean);
  return !a.length ? '' : a.length === 1 ? last(a[0]) : a.length === 2 ? last(a[0]) + ' and ' + last(a[1]) : last(a[0]) + ' et al.';
}

// ---------------------------------------------------------------- Check my paper: a draft the author wrote
const SECTION_NAMES = /^(abstract|introduction|background|related work|literature (review|survey)|preliminaries|problem (statement|formulation|definition)|method(s|ology)?|approach|proposed (method|system|approach|model|work)|system (design|architecture|overview|model)|materials and methods|experiment(s|al setup|al results|al evaluation)?|evaluation|implementation|results( and discussion)?|discussion|analysis|case stud(y|ies)|limitations|future work|conclusions?( and future (work|scope))?|acknowledge?ments?|references|bibliography|works cited|literature cited|appendix( [a-z0-9]+)?|impact statement|ethics statement)$/i;
const REF_HEAD = /^(references|bibliography|works cited|literature cited)$/i;
const plainHead = s => s.replace(/^#+\s*/, '').replace(/^((\d+(\.\d+)*)|([IVX]{1,5}))[.)]?\s+/, '').replace(/[:.]$/, '').trim();

/** A LaTeX source as plain text with "# " headings, the abstract marked and \cite{a,b} kept as [cite:a,b]. */
export function texToPlain(tex) {
  let t = String(tex || '').replace(/(^|[^\\])%.*$/gm, '$1');
  const title = (/\\title\s*(?:\[[^\]]*\])?\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/.exec(t) || [])[1] || '';
  t = t.replace(/^[\s\S]*?\\begin\{document\}/, '').replace(/\\end\{document\}[\s\S]*$/, '');
  t = t.replace(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/, '\n# Abstract\n$1\n')
    .replace(/\\(section|chapter)\*?\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g, '\n# $2\n').replace(/\\(sub)+section\*?\s*\{([^{}]*)\}/g, '\n### $2\n')
    .replace(/\\begin\{thebibliography\}\{[^}]*\}/, '\n# References\n').replace(/\\end\{thebibliography\}/, '')
    .replace(/\\bibitem(?:\[[^\]]*\])?\{([^}]*)\}/g, '\n[bib:$1] ')
    .replace(/\\bibliography\{([^}]*)\}/, '\n# References\n[bibfile:$1]\n')
    .replace(/\\(?:cite[tp]?|citeauthor|citeyear|autocite|parencite|textcite)\*?(?:\[[^\]]*\])*\{([^}]*)\}/g, '[cite:$1]')
    .replace(/\\caption\{([^{}]*)\}/g, '\n(Figure: $1)\n')
    .replace(/\\(label|ref|eqref|vspace|hspace|includegraphics|centering|maketitle|noindent|newpage|clearpage|small|footnotesize|item)\*?(\[[^\]]*\])?(\{[^{}]*\})?/g, (m, c) => (c === 'item' ? '\n- ' : c === 'ref' || c === 'eqref' ? '?' : ''))
    .replace(/\\begin\{[^}]*\}|\\end\{[^}]*\}/g, '\n')
    .replace(/\\(textbf|textit|emph|texttt|underline|textsc|url|href)\{([^{}]*)\}/g, '$2')
    .replace(/\\([&%$#_])/g, '$1').replace(/~/g, ' ').replace(/``|''/g, '"').replace(/\\\\/g, '\n');
  return (title ? '# ' + title.replace(/\\\\/g, ' ') + '\n' : '') + t.replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/**
 * A draft as {title, abstract, keywords, sections:[{name, text, words}], refsText, words, tex}: headings from the
 * file ("# " lines from Word or a PDF, \section in LaTeX), numbered headings ("2. Method", "III. RESULTS") or
 * the usual section names on their own line. The reference list is kept apart for checking.
 */
export function splitDraft(text, name) {
  let t = String(text || '').replace(/\r/g, '');
  const tex = /\.tex$/i.test(name || '') || /\\(documentclass|begin\{document\}|section\*?\{)/.test(t);
  if (tex) t = texToPlain(t);
  const lines = t.split('\n');
  // Markdown headings: split at the top level the text uses (a single "# " line is the title).
  const lv = lines.map(l => (/^(#{1,3})\s+\S/.exec(l.trim()) || [])[1]).filter(Boolean).map(h => h.length);
  const ones = lv.filter(n => n === 1).length, top = ones > 1 ? 1 : lv.includes(2) ? 2 : 1;
  const head = (l, i) => {
    const s = l.trim();
    if (!s || s.length > 90) return null;
    const m = /^(#{1,3})\s+(.+)$/.exec(s);
    if (m) return m[1].length <= top || SECTION_NAMES.test(plainHead(m[2])) ? plainHead(m[2]) || null : null;
    const bare = plainHead(s);
    if (SECTION_NAMES.test(bare)) return bare;
    const n = /^(\d{1,2}|[IVX]{1,5})[.)]?\s+([A-Z][^.!?]{2,70})$/.exec(s);
    if (n && n[2].split(' ').length <= 9 && !/[,;:]$/.test(n[2]) && (i === 0 || !lines[i - 1].trim() || /^[A-Z\s]+$/.test(n[2]))) return n[2].trim();
    return null;
  };
  let title = '', abstract = '', keywords = '', refsText = '';
  const sections = [];
  let curr = null, inRefs = false, before = [];
  lines.forEach((l, i) => {
    const s = l.trim(), h = head(l, i);
    const inlineAbs = /^abstract\s*[—–:.-]\s*(.+)$/i.exec(s);
    if (inlineAbs && !abstract && !curr) { curr = { name: 'Abstract', lines: [inlineAbs[1]] }; sections.push(curr); return; }
    const kw = /^(keywords|index terms|key words)\s*[—–:.-]\s*(.+)$/i.exec(s);
    if (kw) { keywords = kw[2]; return; }
    if (h) {
      if (REF_HEAD.test(h)) { inRefs = true; curr = null; return; }
      if (inRefs && !/^appendix/i.test(h)) { refsText += '\n' + s; return; }
      inRefs = false;
      if (!title && !sections.length && !SECTION_NAMES.test(h) && /^#/.test(s)) { title = h; return; }
      curr = { name: h, lines: [] }; sections.push(curr); return;
    }
    if (inRefs) { refsText += '\n' + l; return; }
    if (curr) curr.lines.push(l); else before.push(l);
  });
  if (!title) title = (before.find(l => l.trim().length > 8) || '').trim().slice(0, 200);
  const abs = sections.findIndex(x => /^abstract$/i.test(x.name));
  if (abs >= 0) { abstract = sections[abs].lines.join('\n').trim(); sections.splice(abs, 1); }
  const caps = n => (/[a-z]/.test(n) ? n : n.toLowerCase().replace(/^\w/, c => c.toUpperCase()));
  const out = sections.map(x => ({ name: caps(x.name).slice(0, 80), text: x.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() })).filter(x => x.text || /^acknow/i.test(x.name));
  if (!out.length) out.push({ name: 'Text', text: before.join('\n').trim() });
  out.forEach(x => { x.words = wordCount(x.text); });
  return { title: title.replace(/^#+\s*/, ''), abstract: abstract, keywords: keywords, sections: out, refsText: refsText.trim(), tex: tex,
    words: out.reduce((a, x) => a + x.words, 0) + wordCount(abstract) };
}

const HYPE_WORDS = /\b(groundbreaking|revolutionary|unprecedented|delves?|tapestry|paradigm shift|game[- ]changer|cutting[- ]edge|state[- ]of[- ]the[- ]art results|novel and unique|very unique|perfectly|obviously|clearly shows)\b/gi;
const CONTRACTIONS = /\b(don't|doesn't|can't|won't|isn't|aren't|it's|we're|they're|didn't|wasn't|weren't|couldn't|shouldn't|let's)\b/gi;
/** The numbers a text cites: [3], [1, 4], [2–5] (as a list of numbers). */
export function numericCites(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/\[(\d{1,3}(?:\s*[-–,]\s*\d{1,3})*)\]/g)) {
    m[1].split(',').forEach(part => {
      const r = part.split(/[-–]/).map(x => +x.trim());
      if (r.length === 2 && r[1] >= r[0] && r[1] - r[0] < 40) for (let k = r[0]; k <= r[1]; k++) out.push(k); else if (r[0]) out.push(r[0]);
    });
  }
  return out;
}
/** Author-year citations in a text: "(Smith, 2020)", "(Smith and Lee 2019; Ng et al., 2021)", "Smith et al. (2020)". */
export function authorYearCites(text) {
  const out = [], s = String(text || '');
  for (const m of s.matchAll(/\(([^()]{3,200}?\b(?:19|20)\d{2}[a-z]?)\)/g)) {
    m[1].split(';').forEach(p => { const x = /([A-Z][A-Za-z'’-]+)(?:\s+et al\.?|\s+(?:and|&)\s+[A-Z][A-Za-z'’-]+)?,?\s+((?:19|20)\d{2})/.exec(p); if (x) out.push({ name: x[1], year: +x[2] }); });
  }
  for (const m of s.matchAll(/\b([A-Z][A-Za-z'’-]+)(?:\s+et al\.?|\s+(?:and|&)\s+[A-Z][A-Za-z'’-]+)?\s+\(((?:19|20)\d{2})[a-z]?\)/g)) out.push({ name: m[1], year: +m[2] });
  return out.filter(c => !/^(In|The|See|Table|Figure|Fig|Section|Eq)$/.test(c.name));
}
/**
 * What Forge checks in a draft without a model: the venue's rules (abstract length, page limit, required sections,
 * AI-use statement, anonymity), whether every citation has a reference and every reference is cited, and a few
 * writing habits. Each item: {level: 'fix' | 'check' | 'tip', area, title, detail}.
 */
export function draftChecks(doc, venue, refs) {
  const v = venue || {}, out = [], names = doc.sections.map(s => s.name), all = [doc.abstract].concat(doc.sections.map(s => s.text)).join('\n\n');
  const add = (level, area, title, detail) => out.push({ level: level, area: area, title: title, detail: detail || '' });
  const absWords = wordCount(doc.abstract);
  if (!doc.abstract) add('fix', 'Format', 'No abstract found', 'Add an abstract under its own heading, before the Introduction.');
  else if (v.abstractMax && absWords > v.abstractMax) add('fix', 'Format', 'The abstract is too long', 'It has ' + absWords + ' words; ' + v.name + ' allows at most ' + v.abstractMax + '.');
  else if (absWords < 70) add('tip', 'Format', 'The abstract is short', 'It has ' + absWords + ' words. Say the problem, what you did, the main result and why it matters.');
  if (v.keywords && !doc.keywords) add('tip', 'Format', 'No ' + v.keywords.label.toLowerCase(), v.name + ' asks for ' + v.keywords.min + ' to ' + v.keywords.max + ' ' + v.keywords.label.toLowerCase() + ' after the abstract.');
  const pages = v.wpp ? Math.round(doc.words / v.wpp * 10) / 10 : 0;
  if (v.pages && pages > v.pages) add('fix', 'Format', 'Probably over the page limit', 'About ' + Math.ceil(pages) + ' pages of text; ' + v.name + ' allows ' + v.pages + ' pages before the references.');
  if (!names.some(n => /^introduction/i.test(n))) add('fix', 'Format', 'No Introduction section', 'Start the paper with an Introduction that states the problem and your contributions.');
  if (!names.some(n => /^conclusion/i.test(n))) add('check', 'Format', 'No Conclusion section', 'End with a short Conclusion: what you found and what comes next.');
  (v.extraSections || []).forEach(e => { if (!names.some(n => n.toLowerCase() === e.name.toLowerCase())) add('fix', 'Format', 'No ' + e.name + ' section', e.goal); });
  if (v.ai && v.ai !== 'comment' && !/\b(AI|artificial intelligence|ChatGPT|LLMs?|large language models?|generative)\b[^.]{0,80}\b(used|use|assist|help|tool)/i.test(all)) {
    add('check', 'Format', 'No statement about AI use', v.aiNote || v.name + ' asks authors to say how AI tools were used.');
  }
  if (v.anonymous && (/\b[\w.+-]+@[\w-]+\.[\w.]+\b/.test(all.slice(0, 3000) + doc.title) || names.some(n => /^acknow/i.test(n)))) {
    add('check', 'Format', 'The paper may not be anonymous', v.name + ' reviews papers without author names: remove names, e-mails and acknowledgements from the review version.');
  }
  // Citations against the reference list.
  const nRefs = (refs || []).length, nums = numericCites(all), ay = authorYearCites(all), texCites = (all.match(/\[cite:[^\]]+\]/g) || []).length;
  if (nRefs && !nums.length && !ay.length && !texCites) add('fix', 'References', 'The text never cites the references', 'Cite each reference where you use it, for example [3] or (Smith, 2020).');
  if (nums.length && nRefs) {
    const missing = [...new Set(nums.filter(n => n > nRefs))].sort((a, b) => a - b);
    if (missing.length) add('fix', 'References', 'Citations with no reference', 'The text cites ' + missing.slice(0, 8).map(n => '[' + n + ']').join(', ') + ' but the list has only ' + nRefs + ' references.');
    const unused = [];
    for (let k = 1; k <= nRefs; k++) if (!nums.includes(k)) unused.push(k);
    if (unused.length) add('check', 'References', plural2(unused.length, 'reference is', 'references are') + ' never cited', 'Number ' + unused.slice(0, 10).join(', ') + (unused.length > 10 ? ' and more' : '') + ' in the list. Cite each one in the text, or remove it.');
  } else if (ay.length && nRefs) {
    const raw = refs.map(r => String(r.raw || r.title || ''));
    const lost = ay.filter(c => !raw.some(x => x.includes(c.name) && x.includes(String(c.year))));
    const uniq = [...new Map(lost.map(c => [c.name + c.year, c])).values()];
    if (uniq.length) add('fix', 'References', 'Citations not in the reference list', uniq.slice(0, 6).map(c => '(' + c.name + ', ' + c.year + ')').join(', ') + ' cited in the text but not found in the list.');
  }
  // Writing habits.
  const hype = [...new Set((all.match(HYPE_WORDS) || []).map(w => w.toLowerCase()))];
  if (hype.length) add('tip', 'Writing', 'Words reviewers dislike', hype.slice(0, 6).map(w => '"' + w + '"').join(', ') + '. Say it plainly and show the evidence.');
  const long = all.replace(/\[[^\]]*\]/g, '').split(/(?<=[.!?])\s+/).filter(s => wordCount(s) > 45);
  if (long.length) add('tip', 'Writing', plural2(long.length, 'very long sentence', 'very long sentences'), 'Sentences over 45 words are hard to follow. For example: "' + clip(long[0], 160) + '"');
  const cons = [...new Set((all.match(CONTRACTIONS) || []).map(w => w.toLowerCase()))];
  if (cons.length) add('tip', 'Writing', 'Short forms like "' + cons[0] + '"', 'Research papers usually write them out in full (do not, it is).');
  const sec = {};
  doc.sections.forEach(s => { sec[s.name] = s.text; });
  repeatedPhrases(sec, { outline: { title: doc.title } }).slice(0, 2).forEach(r => add('tip', 'Writing', 'A phrase used again and again', '"' + r.phrase + '" appears in ' + r.paras + ' paragraphs. Make the point once.'));
  return out;
}
function plural2(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
/** The reviewer's input for a draft the author wrote (the same reviewer and rubric as Forge's own papers). */
export function checkReviewInput(doc, findings) {
  const names = doc.sections.map(s => s.name), sections = {};
  doc.sections.forEach(s => { sections[s.name] = '## ' + s.name + '\n\n' + s.text; });
  const kind = /\b(survey|review|overview)\b/i.test(doc.title) ? 'survey' : names.some(n => /result|experiment|evaluation/i.test(n)) ? 'empirical' : 'position';
  return { outline: { title: doc.title || 'Untitled paper', kind: kind, question: '(as stated in the paper)', contributions: [], sections: names.map(n => ({ name: n, goal: '' })) },
    notes: 'The author wrote this paper themselves and asked for a check before submitting. There are no separate notes: judge the text as it is, and never ask for numbers the paper does not have.',
    abstract: doc.abstract, sections: sections, round: 1, findings: findings || [] };
}
const REF_STATUS = { found: 'Found', different: 'Wrong DOI', not_found: 'Not found', error: 'Not checked' };
/** Counts of the reference check: {total, found, different, notFound, error}. */
export function refCounts(refs) {
  const c = { total: (refs || []).length, found: 0, different: 0, notFound: 0, error: 0 };
  (refs || []).forEach(r => { if (r.status === 'found') c.found++; else if (r.status === 'different') c.different++; else if (r.status === 'not_found') c.notFound++; else c.error++; });
  return c;
}
/** The check as a Markdown report: the score, what to fix first, the references and the format and writing notes. */
export function checkReport(C, venueName) {
  const d = C.doc, rv = C.review, rules = C.rules || [], refs = C.refs || [], rc = refCounts(refs), L = [];
  L.push('# Check: ' + (d.title || C.name), '');
  L.push('**File:** ' + C.name + ' · **Checked against:** ' + venueName + ' · **Length:** about ' + d.words.toLocaleString() + ' words, ' + d.sections.length + ' sections, ' + rc.total + ' references', '');
  if (rv) { const b = bandPlain(rv.score); L.push('**Reviewer check:** ' + Math.round(rv.score) + ' out of 100 · ' + b.label + '. ' + b.says, ''); }
  L.push('## Summary', '');
  if (rc.total) L.push('- **References:** ' + rc.found + ' of ' + rc.total + ' found on Semantic Scholar or OpenAlex' + (rc.notFound ? ', **' + rc.notFound + ' not found**' : '') + (rc.different ? ', **' + rc.different + ' with a DOI of another paper**' : '') + (rc.error ? ', ' + rc.error + ' not checked' : '') + '.');
  else L.push('- **References:** no reference list was found' + (d.tex && /\[bibfile:/.test(d.refsText) ? ' (the references are in a separate .bib file: add it to Your sources to check it)' : '') + '.');
  const fix = rules.filter(r => r.level === 'fix'), chk = rules.filter(r => r.level === 'check'), tips = rules.filter(r => r.level === 'tip');
  L.push('- **Format and citations:** ' + (fix.length ? fix.length + ' to fix' : 'nothing to fix') + (chk.length ? ', ' + chk.length + ' to check' : '') + '.');
  if (tips.length) L.push('- **Writing tips:** ' + tips.length + '.');
  L.push('');
  if (rv) {
    L.push('## Reviewer check', '', 'An AI reviewer read the paper the way a strict conference reviewer would, and marked six parts out of 100. 80 or more means ready to submit.', '',
      '| Part | Score | What it asks |', '|---|---|---|', ...scoreParts(rv).map(p => '| ' + p.name + (p.weakest ? ' (weakest)' : '') + ' | ' + p.score + ' | ' + p.ask + ' |'), '');
    if (rv.summary) L.push('**In one line:** ' + rv.summary, '');
    if (rv.strengths.length) L.push('**What is already good**', '', ...rv.strengths.map(s => '- ' + s), '');
  }
  const first = (rv ? rv.weaknesses.map(w => (w.section ? '**' + w.section + ':** ' : '') + w.problem + (w.fix ? ' *Fix:* ' + w.fix : '')) : [])
    .concat(fix.map(r => '**' + r.title + ':** ' + r.detail))
    .concat(refs.filter(r => r.status === 'not_found' || r.status === 'different').slice(0, 3).map(r => '**Reference ' + r.n + '** ("' + clip(r.title || r.raw, 70) + '"): ' + r.note));
  if (first.length) L.push('## What to fix first', '', ...first.map((x, i) => (i + 1) + '. ' + x), '');
  if (refs.length) {
    const bad = refs.filter(r => r.status !== 'found');
    L.push('## References', '');
    if (bad.length) L.push('**To check**', '', ...bad.map(r => '- [' + r.n + '] ' + clip(r.raw || r.title, 220) + ' · *' + (REF_STATUS[r.status] || r.status) + ':* ' + r.note), '');
    const ok = refs.filter(r => r.status === 'found');
    const line = (r, p) => '- [' + r.n + '] ' + (p.title || clip(r.raw, 220)) + (p.year ? ' (' + p.year + ')' : '') + (p.venue ? ', ' + p.venue : '') + (p.url ? ' · ' + p.url : '') + (r.note ? ' · ' + r.note : '');
    if (ok.length) L.push('**Found**', '', ...ok.map(r => line(r, r.paper || r)), '');
  }
  if (chk.length || tips.length) L.push('## Format and writing', '', ...chk.map(r => '- **' + r.title + ':** ' + r.detail), ...tips.map(r => '- *Tip:* **' + r.title + ':** ' + r.detail), '');
  L.push('---', '', '*Forge didn\'t change your paper. This check is a guide to make it better, not a real journal\'s decision: read each point and decide.*');
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------- from a finished paper: slides, a poster, viva practice
const stripCites = t => String(t || '').replace(/\s*\[\s*@[^\]]*\]/g, '').replace(/\[\[fig\d+\]\]/g, '').replace(/^#{1,4}\s+.*$/gm, '').replace(/\*\*/g, '');
const sentences = t => stripCites(t).replace(/\n+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z])/).map(s => s.trim()).filter(s => wordCount(s) >= 4);
const short = (s, n) => { const w = String(s || '').split(/\s+/); return w.length > n ? w.slice(0, n).join(' ').replace(/[,;:]$/, '') + '…' : String(s || ''); };
/** The paper as plain text for the slide, poster and viva writers: the title, abstract and each section (cut to fit). */
function paperText(P, perSection) {
  const secs = P.outline.sections.map(s => '## ' + s.name + '\n' + clip(stripCites(P.sections[s.name] || ''), perSection || 1400)).join('\n\n');
  return '# ' + P.outline.title + '\n\n## Abstract\n' + String(P.abstract || '') + '\n\n' + secs;
}
/** Each bar or line figure as a Markdown table (the slides draw a chart from it; the numbers are the paper's own). */
export function figureTables(figures) {
  return (figures || []).filter(f => f.kind === 'bar' || f.kind === 'line').map(f => {
    const xs = f.kind === 'bar' ? f.categories : f.x;
    const head = '| ' + (f.x_label || 'Setting') + ' | ' + f.series.map(s => s.name).join(' | ') + ' |';
    return { caption: f.caption, table: [head, '|' + ' --- |'.repeat(f.series.length + 1), ...xs.map((x, i) => '| ' + x + ' | ' + f.series.map(s => s.values[i]).join(' | ') + ' |')].join('\n') };
  });
}
export function slidesSystem() {
  return ['You are the slide writer of Forge Paper. You turn a finished research paper into the slides for a 10-minute talk.',
    'Use only what the paper says: never add results, numbers or claims. Plain words, no hype.',
    'Format, exactly: slides separated by a line with only ---. Each slide starts with "# " and its title, then ONE sentence that is the slide\'s main point, then 3 to 5 bullets of at most 12 words each.',
    'A table given to you may be copied onto a slide as it is (it becomes a chart). No speaker notes, no images, no code.'].join('\n');
}
export function slidesPrompt(P) {
  const tables = figureTables(P.figures);
  return [paperText(P, 1400), '', tables.length ? '# Tables from the paper (copy them as they are)\n' + tables.map(t => t.caption + '\n' + t.table).join('\n\n') + '\n' : '',
    '# Your task now', 'Write 8 to 11 slides: a title slide (the paper\'s title, then one line saying what it is about), the problem, why it matters, what earlier work did, the approach, ' +
    (tables.length ? 'the results (with the table), ' : 'the main findings, ') + 'what it means, the limits, the conclusion, and a last slide "Thank you · Questions?".'].filter(Boolean).join('\n');
}
/** Slides built from the paper itself when the model's answer can't be used: a slide per section, its first sentences as bullets. */
export function slidesFromPaper(P) {
  const out = ['# ' + P.outline.title + '\n\n' + short(sentences(P.abstract)[0] || '', 24)];
  const ab = sentences(P.abstract);
  if (ab.length > 1) out.push('# In short\n\n' + short(ab[0], 20) + '\n\n' + ab.slice(1, 5).map(s => '- ' + short(s, 14)).join('\n'));
  P.outline.sections.filter(s => !s.extra && P.sections[s.name]).forEach(s => {
    const ss = sentences(P.sections[s.name]);
    if (ss.length) out.push('# ' + s.name + '\n\n' + short(ss[0], 20) + '\n\n' + ss.slice(1, 5).map(x => '- ' + short(x, 14)).join('\n'));
  });
  figureTables(P.figures).forEach(t => out.push('# ' + short(t.caption.replace(/\.$/, ''), 9) + '\n\n' + t.caption + '\n\n' + t.table));
  out.push('# Thank you · Questions?\n\n' + P.outline.title);
  return out.join('\n\n---\n\n');
}
export function posterSystem() {
  return ['You are the poster writer of Forge Paper. You turn a finished research paper into the text of a conference poster.',
    'Use only what the paper says: never add results, numbers or claims. Short, plain sentences.',
    'Format, exactly: first a line "TAKEAWAY: " with the one sentence a visitor should remember. Then 5 or 6 blocks, each starting with "## " and a short title, with 2 to 4 bullets of at most 18 words.'].join('\n');
}
export function posterPrompt(P) {
  return [paperText(P, 1200), '', '# Your task now', 'Write the poster text: TAKEAWAY, then blocks for the problem, the approach, the results, what it means, and the conclusion' +
    ((P.figures || []).length ? ' (the paper\'s figures are added to the poster by Forge)' : '') + '.'].join('\n');
}
/** {takeaway, blocks:[{title, points}]} from the poster writer's answer, or null when it has fewer than 3 blocks. */
export function parsePoster(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '');
  const takeaway = clip((/^\s*\**takeaway\**\s*[:—-]\s*(.+)$/im.exec(t) || [])[1] || '', 240);
  const blocks = [];
  t.split(/^#{2,3}\s+/m).slice(1).forEach(chunk => {
    const lines = chunk.split('\n'), title = clip(lines[0].replace(/\*\*/g, ''), 60);
    const points = lines.slice(1).map(l => l.trim()).filter(l => /^([-*•]|\d+[.)])\s+/.test(l)).map(l => clip(l.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/\*\*/g, ''), 220)).slice(0, 5);
    if (title && points.length) blocks.push({ title: title, points: points });
  });
  return blocks.length >= 3 ? { takeaway: takeaway, blocks: blocks.slice(0, 7) } : null;
}
/** Poster text from the paper itself: a block per main section, its first sentences as points. */
export function posterFromPaper(P) {
  const blocks = P.outline.sections.filter(s => !s.extra && P.sections[s.name]).slice(0, 6).map(s => ({ title: s.name, points: sentences(P.sections[s.name]).slice(0, 3).map(x => short(x, 18)) }))
    .filter(b => b.points.length);
  return { takeaway: short(sentences(P.abstract)[0] || P.outline.title, 26), blocks: blocks };
}
/** The poster as Markdown (the chat and the Document tab). */
export function posterMarkdown(P, poster) {
  return '# ' + P.outline.title + '\n\n' + (poster.takeaway ? '> **' + poster.takeaway + '**\n\n' : '') +
    poster.blocks.map(b => '## ' + b.title + '\n\n' + b.points.map(p => '- ' + p).join('\n')).join('\n\n') + '\n';
}
/**
 * The poster as LaTeX (tikzposter, A0 portrait, in TeX Live): the takeaway, the blocks, the paper's figures drawn
 * with pgfplots from the same data as the paper, and the first references. Things to fill in are in [brackets].
 */
export function posterLatex(P, poster) {
  const e = s => texEscape(String(s || ''));
  const figs = (P.figures || []).map(f => {
    const lines = figureTex(f, e(f.caption)).split('\n');
    const a = lines.indexOf('\\centering'), b = lines.findIndex(l => l.startsWith('\\caption'));
    const body = lines.slice(a + 1, b < 0 ? lines.length : b).filter(l => !l.startsWith('\\Description')).join('\n')
      .replace('height=5.2cm', 'height=12cm').replace(/text width=2\.2cm/, 'text width=6.5cm').replace(/font=\\small/g, 'font=\\normalsize');
    return '\\block{Figure ' + figureNumber(f) + '}{\n\\begin{tikzfigure}[' + e(f.caption) + ']\n' + body + '\n\\end{tikzfigure}\n}';
  });
  const block = b => '\\block{' + e(b.title) + '}{\n\\begin{itemize}\n' + b.points.map(p => '  \\item ' + e(p)).join('\n') + '\n\\end{itemize}\n}';
  const refs = refsInOrder(P).cited.slice(0, 8);
  const half = Math.ceil(poster.blocks.length / 2);
  const left = poster.blocks.slice(0, half).map(block), right = poster.blocks.slice(half).map(block).concat(figs);
  if (refs.length) right.push('\\block{References}{\\footnotesize\n' + refs.map((r, i) => '[' + (i + 1) + '] ' + e(authorsShort(r.authors) + ' (' + r.year + '). ' + r.title + '.' + (r.venue ? ' ' + r.venue + '.' : ''))).join('\\par\n') + '\n}');
  return ['% A0 poster made with Forge Paper mode from the paper "' + P.outline.title.replace(/[\r\n%]/g, ' ') + '".',
    '% Compile with pdfLaTeX (Overleaf: New Project, Upload Project). Fill in the [bracketed] parts.',
    '\\documentclass[25pt, a0paper, portrait, margin=0mm, innermargin=15mm, blockverticalspace=12mm, colspace=15mm]{tikzposter}',
    '\\usepackage[utf8]{inputenc}', '\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}', '\\usepackage{amsmath}', ...(figs.length ? [figurePreamble()] : []),
    '\\usetheme{Simple}', '\\tikzposterlatexaffectionproofoff', '', '\\title{' + e(P.outline.title) + '}', '\\author{[Author names]}', '\\institute{[Department, Organization, City]}', '',
    '\\begin{document}', '\\maketitle', '',
    ...(poster.takeaway ? ['\\block{}{\\centering\\LARGE\\bfseries ' + e(poster.takeaway) + '}', ''] : []),
    '\\begin{columns}', '\\column{0.5}', ...left, '\\column{0.5}', ...right, '\\end{columns}', '', '\\end{document}', ''].join('\n');
}
export function vivaSystem() {
  return ['You are the viva examiner of Forge Paper. You ask the author the questions an examiner or a reviewer would ask about their own paper, and give a model answer to each from the paper.',
    'Use only what the paper says. A model answer is 1 to 3 sentences in the author\'s voice ("We…"), and names the section it comes from.',
    'Reply with ONE JSON object and nothing else: {"questions": [{"q": "the question", "a": "the model answer", "section": "exact section name"}]}'].join('\n');
}
export function vivaPrompt(P) {
  return [paperText(P, 1200), '', '# Your task now', 'Write 10 questions: why the problem matters, what is new compared with earlier work, why this approach and not another, ' +
    'how the results support the claims, the weakest point, the limitations, what could go wrong in practice, and what comes next. Mix easy and hard ones. Reply with the JSON only.'].join('\n');
}
/** Flashcards {title, cards:[{front, back}]} from the examiner's answer, or null. */
export function parseViva(text, P) {
  const t = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '');
  let j = null;
  try { const m = /\{[\s\S]*\}/.exec(t); j = m ? JSON.parse(m[0]) : null; } catch (err) { j = null; }
  const qs = Array.isArray(j && j.questions) ? j.questions : [];
  const cards = qs.map(q => q && typeof q === 'object' ? { front: clip(q.q || q.question, 300), back: clip((q.a || q.answer || '') + (q.section ? ' (' + clip(q.section, 60) + ')' : ''), 600) } : null)
    .filter(c => c && c.front && c.back && c.back.length > 12).slice(0, 15);
  return cards.length >= 4 ? { title: 'Viva practice: ' + clip(P.outline.title, 80), cards: cards } : null;
}
/** Viva questions from the paper itself when the model's answer can't be used: the usual questions, answered from its own sentences. */
export function vivaFromPaper(P) {
  const find = re => P.outline.sections.find(s => re.test(s.name) && P.sections[s.name]);
  const first = (s, n) => (s ? sentences(P.sections[s.name]).slice(0, n || 2).join(' ') : '');
  const ab = sentences(P.abstract), intro = find(/intro/i), method = find(/method|approach|design|system/i), res = find(/result|evaluation|experiment|finding/i);
  const lim = find(/limitation|discussion/i), concl = find(/conclusion/i), rel = find(/related|background|literature/i);
  const qa = [
    ['In one or two sentences, what does your paper do?', ab.slice(0, 2).join(' '), 'Abstract'],
    ['Why does this problem matter?', first(intro), intro && intro.name],
    ['What is new compared with earlier work?', first(rel) || (P.outline.contributions || []).join('; '), rel && rel.name],
    ['Walk me through your approach.', first(method, 3), method && method.name],
    ['What are your main results?', first(res, 3), res && res.name],
    ['What is the weakest part of your work?', first(lim), lim && lim.name],
    ['What would you do next?', concl ? sentences(P.sections[concl.name]).slice(-2).join(' ') : '', concl && concl.name],
    ['What are your contributions?', (P.outline.contributions || []).join('; '), 'Introduction']
  ];
  const cards = qa.filter(x => x[1] && x[1].length > 12).map(([q, a, s]) => ({ front: q, back: clip(a, 560) + (s ? ' (' + s + ')' : '') }));
  return { title: 'Viva practice: ' + clip(P.outline.title, 80), cards: cards };
}
/** What a request in a paper chat asks for beyond the paper itself: 'slides', 'poster', 'viva', or ''. */
export function extraKind(text) {
  const t = String(text || '').toLowerCase();
  if (/\bposter\b/.test(t)) return 'poster';
  if (/\b(viva|defen[cs]e|mock interview|practice questions|questions (an |the )?(examiner|reviewer)s? (might|would|could) ask|prepare me for questions)\b/.test(t)) return 'viva';
  if (/\b(slides?|presentation|slide deck|deck|ppt|pptx|powerpoint)\b/.test(t) && !/\b(in|on|of) (the|my) slides?\b.*\b(section|paper)\b/.test(t)) return 'slides';
  return '';
}
