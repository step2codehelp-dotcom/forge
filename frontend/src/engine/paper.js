// Paper mode: a research paper from an idea and the author's notes, written by a team of agents. An outline
// agent plans it and writes the literature searches; the references come from Semantic Scholar or OpenAlex
// (never from the model); a writer drafts each section citing only those references; a reviewer scores the
// draft on six axes and the weakest sections are revised, keeping a revision only when the score does not
// drop. Checks without a model catch invented citations and numbers that are not in the author's notes.
// Adapted from PaperOrchestra (Song et al., 2026, arXiv:2604.05018) and its open skill pack
// (github.com/Ar9av/PaperOrchestra, MIT): its pipeline, reviewer rubric, halt rules and failure-mode gates.

import { figureDataUrl, figureTex, figurePreamble, texUnicode } from './figures.js';
import { AI_USE } from './venues.js';

const NOTES_CHARS = 16000;
const ABSTRACT_CHARS = 280;

// ---------------------------------------------------------------- outline
export function outlineSystem(venue) {
  return [
    'You are the outline agent of Forge Paper. The author describes a research paper: the idea, and sometimes notes, data or results.',
    'Plan the paper. Reply with ONE JSON object and nothing else:',
    '{',
    '  "title": "a specific, informative title",',
    '  "kind": "empirical" (the notes contain the author\'s own results) | "survey" (a review of existing work) | "position" (an argument or a proposal without results),',
    '  "question": "the research question in one sentence",',
    '  "contributions": ["2 to 4 concrete contributions"],',
    '  "sections": [{"name": "Introduction", "goal": "what this section must achieve", "points": ["3 to 5 points to make"]}],',
    '  "queries": ["4 to 6 searches for related papers, 3 to 8 keywords each"],',
    '  "key_papers": [{"title": "the exact published title", "year": 2017}]',
    '}',
    'Rules:',
    '- 5 to 8 sections. The first is "Introduction", one is "Related Work", the last is "Conclusion". Do not list Abstract or References: Forge adds them.',
    '- "empirical" only when the notes contain the author\'s own numbers or results. Then plan "Method" and "Results" sections from them.',
    '- Without results, never plan a results section with numbers: a survey groups the literature into themes; a position paper argues and ends with an evaluation plan.',
    '- Queries name the topic in the words papers use (for example "retrieval augmented generation evaluation"), not questions.',
    '- "key_papers": up to 6 well-known papers this paper must cite, only when you are sure of the exact title. Forge looks each one up and drops it if it isn\'t found. Use [] when unsure.',
    venue && venue.outlineNote ? '- ' + venue.outlineNote : ''
  ].filter(Boolean).join('\n');
}
export function outlinePrompt(request) {
  return '# What the author wants\n' + String(request || '').slice(0, NOTES_CHARS) + '\n\nReply with the JSON outline only.';
}

const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
/** The first JSON object in a model's answer (it may add ``` fences or text around it), or null. */
export function firstJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const start = t.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try { return JSON.parse(t.slice(start, i + 1)); } catch (e) { return null; }
    }
  }
  return null;
}
/** Does the author's text contain their own results (numbers that are not years or list numbers)? */
export function hasResults(text) {
  const nums = String(text || '').match(/(?:\d+\.\d+|\d+(?:\.\d+)?\s?%|\b\d{3,}\b)/g) || [];
  return nums.filter(n => !/^(19|20)\d\d$/.test(n.trim())).length >= 3;
}
const words = s => clip(s, 200).split(' ').filter(w => w.length > 3);
function defaultOutline(request) {
  const topic = clip(String(request || '').split('\n')[0], 120) || 'The topic';
  const data = hasResults(request);
  const names = data ? ['Introduction', 'Related Work', 'Method', 'Results', 'Discussion', 'Conclusion']
    : ['Introduction', 'Background', 'Related Work', 'Main Approaches', 'Open Problems', 'Conclusion'];
  return {
    title: topic.charAt(0).toUpperCase() + topic.slice(1), kind: data ? 'empirical' : 'survey', question: topic, contributions: [],
    sections: names.map(n => ({ name: n, goal: '', points: [] })),
    queries: [words(topic).slice(0, 6).join(' ') || topic]
  };
}
/** The outline from the model's answer, cleaned up; a sensible default when the answer is not usable. */
export function parseOutline(text, request) {
  const j = firstJson(text), d = defaultOutline(request);
  if (!j || typeof j !== 'object') return Object.assign(d, { fallback: true });
  const list = (v, n, len) => (Array.isArray(v) ? v : []).map(x => clip(x, len)).filter(Boolean).slice(0, n);
  let sections = (Array.isArray(j.sections) ? j.sections : []).map(s => ({
    name: clip(typeof s === 'string' ? s : s && s.name, 80).replace(/^\d+(\.\d+)*[.)]?\s*/, ''),
    goal: clip(s && s.goal, 300), points: list(s && s.points, 6, 240)
  })).filter(s => s.name && !/^(abstract|references|bibliography|appendix)$/i.test(s.name)).slice(0, 8);
  if (sections.length < 3) sections = d.sections;
  if (!/^introduction$/i.test(sections[0].name)) sections.unshift({ name: 'Introduction', goal: '', points: [] });
  if (!sections.some(s => /related work|literature/i.test(s.name))) sections.splice(1, 0, { name: 'Related Work', goal: '', points: [] });
  if (!/conclusion/i.test(sections[sections.length - 1].name)) sections.push({ name: 'Conclusion', goal: '', points: [] });
  const data = hasResults(request);
  let kind = ['empirical', 'survey', 'position'].includes(j.kind) ? j.kind : d.kind;
  if (kind === 'empirical' && !data) kind = 'position';   // no results in the notes: never a results paper
  if (kind !== 'empirical') {
    sections.forEach(s => { if (/^(experimental )?(results?|experiments?|evaluation|findings)$/i.test(s.name)) { s.name = 'Evaluation Plan'; s.goal = 'How the idea could be tested: data, baselines and measures. No results.'; } });
  }
  const queries = list(j.queries, 6, 120);
  const keyPapers = (Array.isArray(j.key_papers) ? j.key_papers : []).map(k => ({ title: clip(typeof k === 'string' ? k : k && k.title, 300), year: Number(k && k.year) || null }))
    .filter(k => k.title.length >= 3).slice(0, 6).map(k => (k.year && k.year >= 1900 && k.year <= 2100 ? k : { title: k.title, year: null }));
  return {
    title: clip(j.title, 200) || d.title, kind: kind, question: clip(j.question, 300) || d.question,
    contributions: list(j.contributions, 4, 300), sections: sections.slice(0, 9),
    queries: queries.length ? queries : d.queries, keyPapers: keyPapers
  };
}
/** Sections a venue requires (ACL's Limitations, ICML's Impact Statement), added after the Conclusion. */
export function withVenueSections(outline, venue) {
  const extra = (venue && venue.extraSections) || [];
  if (!extra.length) return outline;
  const has = n => outline.sections.some(s => s.name.toLowerCase() === n.toLowerCase());
  return Object.assign({}, outline, { sections: outline.sections.concat(extra.filter(e => !has(e.name)).map(e => ({ name: e.name, goal: e.goal, points: [], extra: true }))) });
}
/** A date cutoff in the author's request ("papers before 2024", "up to 2022"): the last year to cite, or null. */
export function cutoffYear(text) {
  const t = String(text || '');
  let m = /\b(?:published |papers? |work |literature )?(?:before|prior to|earlier than)\s+(?:the end of\s+)?((?:19|20)\d\d)\b/i.exec(t);
  if (m && /\b(cite|citing|papers?|work|literature|references?|published|cutoff|cut-off|sources?)\b/i.test(t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 30))) return +m[1] - 1;
  m = /\b(?:cut-?off|knowledge cutoff|up to|until|through|no (?:papers?|work|references?) (?:after|newer than)|nothing after|published by)\s*(?:year\s*)?:?\s*((?:19|20)\d\d)\b/i.exec(t);
  if (m && /\b(cite|citing|papers?|work|literature|references?|published|cutoff|cut-off|sources?)\b/i.test(t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 30))) return +m[1];
  return null;
}

// ---------------------------------------------------------------- references
const ascii = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const STOP = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'for', 'and', 'to', 'with', 'towards', 'toward', 'via', 'from', 'by', 'is', 'are', 'at']);
export const normTitle = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** A BibTeX key such as "ruiz2019survey", unique among `used`. */
export function refKey(p, used) {
  const first = (p.authors && p.authors[0]) || 'anon';
  const last = ascii(first.split(/\s+/).filter(Boolean).pop()) || 'anon';
  const word = (String(p.title || '').split(/\s+/).map(ascii).find(w => w && !STOP.has(w)) || 'paper').slice(0, 14);
  let key = last + (p.year || '') + word, n = 0;
  while (used && used.has(key)) key = last + (p.year || '') + word + String.fromCharCode(98 + n++);
  if (used) used.add(key);
  return key;
}
/** Results of several searches in one list: no duplicates (same DOI or title), the best of each search first, each with a key. */
export function mergeRefs(lists, max) {
  const out = [], seen = new Set(), used = new Set();
  const longest = Math.max(0, ...lists.map(l => (l || []).length));
  for (let i = 0; i < longest && out.length < (max || 24); i++) {
    for (const l of lists) {
      const p = l && l[i];
      if (!p || !p.title || out.length >= (max || 24)) continue;
      const ids = [p.doi && 'doi:' + p.doi.toLowerCase(), 't:' + normTitle(p.title)].filter(Boolean);
      if (ids.some(x => seen.has(x))) continue;
      ids.forEach(x => seen.add(x));
      out.push(Object.assign({}, p, { key: refKey(p, used) }));
    }
  }
  return out;
}
const authorShort = a => (a.length > 2 ? a[0] + ' et al.' : a.join(' and '));
/** The references the writer may cite, as text. */
export function refsBlock(refs) {
  if (!refs.length) return '(No references were found. Do not cite anything, and do not mention specific papers.)';
  return refs.map(r => '[@' + r.key + '] ' + authorShort(r.authors) + ' (' + r.year + '). ' + r.title + '.' + (r.venue ? ' ' + r.venue + '.' : '') +
    (r.mine ? ' (The author chose this source: cite it where it fits.)' : '') +
    (r.abstract ? '\n    ' + clip(r.abstract, ABSTRACT_CHARS) : '')).join('\n');
}

// ---------------------------------------------------------------- writing
const PLAIN = 'Plain, precise academic English. Never use: groundbreaking, revolutionary, unprecedented, delve, tapestry, paradigm shift, game-changer, cutting-edge, "in today\'s world", "it is important to note".';
function rules(o) {
  const v = o.venue || {};
  return [
    'Rules you must follow:',
    '- Write only from the author\'s notes and the reference list below. Don\'t use what you remember about other papers, and never invent authors, affiliations, acknowledgements, funding, datasets, URLs or code links.',
    '- Write as the authors ("we train", "our model"). Never mention notes, "the author\'s notes", a reference list, a prompt, Forge or an AI writer in the paper.',
    '- Write every number in digits exactly as the notes give it (3e-5, 16,384, 41.2), never spelled out in words.',
    '- Use the author\'s names for datasets, tasks and methods exactly as written. Never spell out an abbreviation (such as a dataset name) or say what a dataset contains or measures unless the notes or a cited abstract says so.',
    '- Cite related work only with the keys from the reference list, written as [@key] or [@key1; @key2] before the full stop. Never cite a paper that is not on the list, never invent authors, titles or years, and only say what its title and abstract support.',
    o.kind === 'empirical'
      ? '- Every number about the author\'s own work must come from the author\'s notes, copied exactly. Never invent results, datasets, baselines or ablations, and never call something "essential" or "key to performance" unless the notes show a comparison without it.'
      : '- The notes contain no results of the author\'s own, so write no results and no made-up numbers. Where evidence is needed, describe how it could be evaluated.',
    '- Never call a result "surprising" or "unexpected", and never call part of the method "essential" or "critical" unless the notes compare results without it.',
    '- ' + PLAIN,
    '- Say each thing once, where it belongs. Don\'t restate the title, the research question or the contributions in every section, don\'t open paragraphs the same way, and never reuse a sentence or a stock phrase from an earlier section.',
    '- Markdown only: paragraphs, "### " subsections, lists where they help, and a Markdown table only for numbers from the notes. No images: Forge draws the figures and places them where you put their [[figN]] line.',
    v.anonymous ? '- ' + v.name + ' reviews anonymously: no author names, affiliations or acknowledgements, and refer to the author\'s own earlier work in the third person ("Ruiz et al. showed"), never "our previous work".' : '',
    ...(v.guidelines || []).map(g => '- ' + v.name + ': ' + g)
  ].filter(Boolean).join('\n');
}
export function sectionSystem(o) {
  return ['You are a section writer of Forge Paper, writing one section of a research paper at a time.', rules(o || {})].join('\n');
}
/**
 * The words a section should have, by model size and section; `perSection` (from the venue's page limit)
 * lowers it when the paper would not fit.
 */
export function sectionWords(name, tier, perSection) {
  let base = tier === 'small' ? 380 : tier === 'large' ? 700 : 520;
  if (perSection) base = Math.max(150, Math.min(base, Math.round(perSection)));
  if (/^(limitations|impact statement|broader impact)/i.test(name)) return Math.min(220, Math.round(base * 0.45));
  if (/conclusion/i.test(name)) return Math.round(base * 0.5);
  if (/introduction|related work|literature/i.test(name)) return Math.round(base * 1.2);
  return base;
}
/** Average words a section may have so the paper fits the venue's page limit (null when it has none). */
export function venueWordsPerSection(venue, outline, figures) {
  if (!venue || !venue.pages || !venue.wpp) return null;
  const pages = venue.pages - 0.45 - (figures || 0) * (venue.columns === 2 ? 0.28 : 0.38);   // title block, figures
  const weight = outline.sections.reduce((a, s) => a + (s.extra ? 0 : /conclusion/i.test(s.name) ? 0.5 : /introduction|related work|literature/i.test(s.name) ? 1.2 : 1), 0) || 1;
  return Math.max(150, pages * venue.wpp * 0.92 / weight);
}
/** A rough page count for the venue's format (text, figures and tables; references not counted). */
/**
 * Printed pages, from the words, figures and tables. The main text only (what a venue's page limit counts);
 * o.total adds the references and the extra sections (the whole PDF). o.ratio is what real PDFs of this venue
 * taught (real pages / estimate), so the estimate gets closer each time a PDF is made.
 */
export function pageEstimate(p, venue, o) {
  if (!venue || !venue.wpp) return null;
  const count = t => (String(t || '').replace(/\[\[fig\d+\]\]|\[\s*@[^\]]*\]/g, '').match(/\S+/g) || []).length;
  const main = p.outline.sections.filter(s => !s.extra).map(s => stripHeading(p.sections[s.name] || '')).join('\n');
  const words = count(main) + count(p.abstract);
  const tables = (main.match(/^\|?\s*:?-{3,}/gm) || []).length;
  const figs = (p.figures || []).filter(f => !/extra/.test(f.section)).length;
  let pages = 0.45 + words / venue.wpp + figs * (venue.columns === 2 ? 0.28 : 0.38) + tables * 0.22;
  if (o && o.total) {
    const extra = p.outline.sections.filter(s => s.extra).map(s => stripHeading(p.sections[s.name] || '')).join('\n');
    const cited = refsInOrder(p).cited.length;
    pages += count(extra) / venue.wpp + (cited ? 0.15 + cited / (venue.columns === 2 ? 30 : 20) : 0);
  }
  const ratio = o && o.ratio ? Math.min(1.5, Math.max(0.7, o.ratio)) : 1;
  return Math.round(pages * ratio * 10) / 10;
}
function paperHead(o) {
  const ol = o.outline;
  return ['# The paper', 'Title: ' + ol.title, 'Kind: ' + ol.kind, 'Research question: ' + ol.question,
    ol.contributions.length ? 'Contributions:\n' + ol.contributions.map(c => '- ' + c).join('\n') : '',
    '', '# Outline', ol.sections.map((s, i) => (i + 1) + '. ' + s.name + (s.goal ? ': ' + s.goal : '')).join('\n')].filter(x => x !== '').join('\n');
}
function figureLines(o, name) {
  const figs = (o.figures || []).filter(f => f.section === name);
  if (!figs.length) return '';
  return '# Figures in this section (Forge draws them from the notes)\n' + figs.map(f => 'Figure ' + f.id.slice(3) + ' [[' + f.id + ']]: ' + f.caption).join('\n') +
    '\nPut each figure\'s [[figN]] line on its own line after the paragraph that first discusses it, and refer to it in the text as "Figure N". Describe only what the figure shows.\n';
}
export function sectionPrompt(o) {
  const s = o.outline.sections[o.index], prev = o.index > 0 ? o.outline.sections[o.index - 1].name : null;
  return [paperHead(o), '', '# References you may cite', refsBlock(o.refs), '',
    '# The author\'s notes', String(o.notes || '').slice(0, NOTES_CHARS), '',
    prev && o.prevText ? '# The end of the previous section (' + prev + ')\n…' + String(o.prevText).slice(-1200) + '\n' : '',
    figureLines(o, s.name),
    '# Your task now',
    'Write section ' + (o.index + 1) + ' of ' + o.outline.sections.length + ': "' + s.name + '". Start with "## ' + s.name + '".' +
    (s.goal ? ' Goal: ' + s.goal + '.' : '') + (s.points.length ? ' Points to make:\n' + s.points.map(p => '- ' + p).join('\n') + '\n' : ' ') +
    'About ' + o.words + ' words.' + (/related work|literature/i.test(s.name) ? ' Group the references by theme and compare them with this paper. Together with the Introduction, cite at least 90% of the references on the list.' : '') +
    (/^limitations$/i.test(s.name) ? ' State the limitations that follow from the notes and the scope of the work: data, setting, what was not tested. Don\'t invent new weaknesses or results.' : '') +
    (/impact statement|broader impact/i.test(s.name) ? ' Discuss the potential broader impact of the work, positive and negative, briefly and without exaggeration.' : '') +
    (/introduction/i.test(s.name) ? ' End with the contributions as a short list.' : '') +
    ' Write only this section: no title, no abstract, no reference list.'].filter(Boolean).join('\n');
}
export function abstractPrompt(o) {
  const v = o.venue || {}, max = v.abstractMax || 220, min = Math.min(150, max - 60);
  const kw = v.keywords === null ? null : v.keywords || { label: 'Keywords', min: 4, max: 6 };   // NeurIPS, ICLR and ACL have none
  return [paperHead(o), '', '# The author\'s notes', String(o.notes || '').slice(0, NOTES_CHARS), '',
    '# The draft', o.outline.sections.map(s => '## ' + s.name + '\n' + clip(stripHeading(o.sections[s.name] || ''), 900)).join('\n\n'), '',
    '# Your task now', 'Write the abstract: one paragraph of ' + min + ' to ' + max + ' words saying the problem, the approach, what the paper finds or argues, and why it matters' +
    (o.outline.kind === 'empirical' ? ', with the main result from the notes' : '') + '. No heading, no citations, and no number that is not in the draft.' + (v.abstractNote ? ' ' + v.abstractNote : ''),
    kw ? 'After the abstract, on a new line: "Keywords: " and ' + kw.min + ' to ' + kw.max + ' keywords separated by semicolons.' : '',
    v.highlights ? 'Then a line "Highlights:" and 3 to 5 lines starting with "- ", each one finding of the paper in at most 85 characters.' : ''].filter(Boolean).join('\n');
}
/** The abstract, keywords and highlights from the abstract writer's answer. */
export function parseAbstract(text, venue) {
  let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^\s*#{1,3}\s*abstract\s*\n/i, '').trim();
  const pick = re => { const m = re.exec(t); if (!m) return ''; t = t.slice(0, m.index) + t.slice(m.index + m[0].length); return m[1]; };
  const hl = pick(/\n\s*\**highlights:?\**\s*\n((?:\s*[-*•][^\n]*\n?)+)/i);
  const kw = pick(/\n\s*\**(?:keywords|index terms|key words)\**\s*[:—-]\s*([^\n]+)/i);
  const keywords = kw.split(/[;,]/).map(k => clip(k.replace(/[.*]+$/, ''), 60)).filter(Boolean).slice(0, (venue && venue.keywords && venue.keywords.max) || 7);
  const highlights = hl.split('\n').map(h => clip(h.replace(/^\s*[-*•]\s*/, ''), 85)).filter(Boolean).slice(0, 5);
  return { abstract: t.trim().replace(/\s*\n\s*\n[\s\S]*$/, ''), keywords: venue && venue.keywords === null ? [] : keywords, highlights: venue && venue.highlights ? highlights : [] };
}

// ---------------------------------------------------------------- checks without a model
const CITE_RE = /\[\s*@[^\]]*\]/g;
/** Keys cited in a text. */
export function citedKeys(text) {
  const keys = [];
  (String(text || '').match(CITE_RE) || []).forEach(m => m.replace(/[[\]\s]/g, '').split(/[;,]/).forEach(k => { k = k.replace(/^@/, ''); if (k && !keys.includes(k)) keys.push(k); }));
  return keys;
}
/** The text with citations of unknown keys removed (the model cited a paper that is not in the references). */
export function cleanCites(text, refs) {
  const known = new Set(refs.map(r => r.key)), unknown = [];
  const out = String(text || '').replace(/([ \t]*)(\[\s*@[^\]]*\])/g, (m, space, cite) => {
    const keep = cite.replace(/[[\]\s]/g, '').split(/[;,]/).map(k => k.replace(/^@/, '')).filter(k => {
      if (known.has(k)) return true;
      if (k && !unknown.includes(k)) unknown.push(k);
      return false;
    });
    return keep.length ? space + '[' + keep.map(k => '@' + k).join('; ') + ']' : '';   // a removed one takes its space with it
  });
  return { text: out, unknown: unknown };
}
const HYPE = /\b(groundbreaking|revolutionary|unprecedented|delves?|tapestry|paradigm shift|game[- ]changer|cutting[- ]edge|surprisingly|unexpectedly)\b/gi;
/** Numbers in the paper that are not in the author's notes (possible invented results). */
export function unsupportedNumbers(text, notes) {
  const have = new Set((String(notes || '').match(/\d+(?:\.\d+)?/g) || []).map(n => String(parseFloat(n))));
  const out = [];
  String(text || '').replace(CITE_RE, '').split('\n').forEach(line => {
    if (/^#/.test(line.trim())) return;
    (line.match(/\b\d+(?:\.\d+)?\s?%|\b\d+\.\d+\b|\b\d{3,}\b/g) || []).forEach(n => {
      const v = String(parseFloat(n));
      if (/^(1[89]|20)\d\d$/.test(v) || have.has(v) || out.includes(n.trim())) return;
      out.push(n.trim());
    });
  });
  return out.slice(0, 12);
}
// Small words that don't make a phrase on their own ("of the work in the" is not a repeated phrase).
const SMALL = new Set(('a an the of on in for and or to with from by is are was were be been this that these those it its as at we our us ' +
  'which who whose than then also both each such can may not no more most other into over between while when where how what all one two').split(' '));
/**
 * Phrases the paper repeats across sections: the same words in many paragraphs read as filler ("Two lines of work
 * stand out" in every section). The paper's own names (words of the title, question, contributions and section
 * names) don't count, so a method's name can appear as often as it needs to. Returns [{ phrase, paras, sections }].
 */
export function repeatedPhrases(sections, o) {
  const ol = (o && o.outline) || {};
  const known = new Set((String(ol.title || '') + ' ' + (ol.question || '') + ' ' + (ol.contributions || []).join(' ') + ' ' + Object.keys(sections).join(' '))
    .toLowerCase().match(/[a-z][a-z0-9-]*/g) || []);
  const where = new Map();
  let total = 0;
  for (const name of Object.keys(sections)) {
    const paras = stripHeading(sections[name] || '').replace(CITE_RE, ' ').split(/\n\s*\n/)
      .filter(p => !/^\s*(#|\||\[\[|[-*] |\d+\. )/.test(p) && wordCount(p) >= 12);
    total += paras.length;
    for (const p of paras) {
      const w = p.toLowerCase().replace(/[^a-z0-9'\s-]/g, ' ').split(/\s+/).filter(Boolean), seen = new Set();
      for (let i = 0; i + 4 <= w.length; i++) {
        const g = w.slice(i, i + 4), content = g.filter(x => !SMALL.has(x) && !/^\d/.test(x));
        if (content.length < 2 || content.every(x => known.has(x))) continue;
        seen.add(g.join(' '));
      }
      seen.forEach(g => { const e = where.get(g) || { paras: 0, sections: [] }; e.paras++; if (!e.sections.includes(name)) e.sections.push(name); where.set(g, e); });
    }
  }
  const min = Math.max(3, Math.ceil(total * 0.2));
  const hits = [...where].filter(([, e]) => e.paras >= min && e.sections.length >= 3).sort((a, b) => b[1].paras - a[1].paras);
  // One repeated sentence makes many overlapping four-word phrases: they are joined back into one span.
  const out = [];
  for (const [g, e] of hits) {
    const w = g.split(' ');
    const run = out.find(r => r.words.join(' ').includes(w.slice(0, 3).join(' ')) || r.words.join(' ').includes(w.slice(1).join(' ')));
    if (!run) { out.push({ words: w, paras: e.paras, sections: e.sections }); continue; }
    const span = run.words;
    if (span.slice(-3).join(' ') === w.slice(0, 3).join(' ')) span.push(w[3]);
    else if (span.slice(0, 3).join(' ') === w.slice(1).join(' ')) span.unshift(w[0]);
  }
  return out.slice(0, 6).map(r => ({ phrase: r.words.length > 10 ? r.words.slice(0, 10).join(' ') + '…' : r.words.join(' '), paras: r.paras, sections: r.sections }));
}
/** What a check without a model finds in a draft: invented citations, unsupported numbers, hype words, repeated phrases. */
export function integrityFindings(sections, o) {
  const out = [];
  // A phrase repeated across the paper is reworded everywhere but where it first appears.
  const again = {};
  repeatedPhrases(sections, o).forEach(r => r.sections.slice(1).forEach(n => { (again[n] = again[n] || []).push(r.phrase); }));
  Object.keys(again).forEach(name => out.push({ section: name, problem: 'Phrases repeated from other sections: ' + again[name].map(x => '"' + x + '"').join(', ') + '.',
    fix: 'Reword them or leave them out here, so each point is made once.' }));
  Object.keys(sections).forEach(name => {
    const nums = unsupportedNumbers(sections[name], o.notes);
    if (nums.length) out.push({ section: name, problem: 'These numbers are not in the author\'s notes: ' + nums.join(', ') + '.', fix: 'Remove them or use numbers from the notes. Never invent results.' });
    const hype = [...new Set((sections[name].match(HYPE) || []).map(w => w.toLowerCase()))];
    if (hype.length) out.push({ section: name, problem: 'Hype or unsupported surprise words: ' + hype.join(', ') + '.', fix: 'Say it plainly, with evidence.' });
  });
  // PaperOrchestra's citation density: the Introduction and Related Work together cite at least 90% of the references.
  const front = Object.keys(sections).filter(n => /introduction|related work|literature|background/i.test(n)).map(n => sections[n]).join('\n');
  const known = new Set(o.refs.map(r => r.key)), used = citedKeys(front).filter(k => known.has(k)).length;
  const related = Object.keys(sections).find(n => /related work|literature/i.test(n));
  if (related && o.refs.length >= 4 && used < Math.ceil(o.refs.length * 0.9)) {
    out.push({ section: related, problem: 'Only ' + used + ' of ' + o.refs.length + ' references are cited in the Introduction and Related Work (at least 90% should be).', fix: 'Discuss more of the references, grouped by theme.' });
  }
  return out;
}
export const wordCount = t => (String(t || '').match(/\S+/g) || []).length;
/** The abstract cut to the venue's word limit at a sentence end (never below two sentences). */
export function fitAbstract(text, max) {
  const t = String(text || '').trim();
  if (!max || wordCount(t) <= max) return t;
  const sentences = t.split(/(?<=[.!?])\s+(?=[A-Z])/);
  while (sentences.length > 2 && wordCount(sentences.join(' ')) > max) sentences.pop();
  return sentences.join(' ');
}
/** PaperOrchestra's plateau halt: the last two kept revisions each gained less than 1 point. */
export function plateau(rounds) {
  const kept = (rounds || []).filter(r => r.kept).map(r => r.score);
  if (kept.length < 3) return false;
  const g = kept.slice(-3);
  return g[1] - g[0] < 1 && g[2] - g[1] < 1;
}

// ---------------------------------------------------------------- review and revision
export const AXES = [['depth', 'Scientific depth and soundness', 0.20], ['execution', 'Technical execution', 0.20], ['flow', 'Logical flow', 0.15],
  ['clarity', 'Writing clarity', 0.15], ['evidence', 'Evidence and citations', 0.20], ['style', 'Academic style', 0.10]];
export function reviewSystem() {
  return [
    'You are the reviewer of Forge Paper: a conservative peer reviewer for a good conference. Most drafts are not ready; high scores must be earned.',
    'Score the draft on six axes from 0 to 100: ' + AXES.map(a => a[0] + ' (' + a[1] + ')').join(', ') + '.',
    'Then list 2 to 5 weaknesses that a revision can fix, each tied to one section by its exact name.',
    'Reply with ONE JSON object and nothing else:',
    '{"scores": {"depth": 0, "execution": 0, "flow": 0, "clarity": 0, "evidence": 0, "style": 0}, "summary": "one sentence", "strengths": ["..."], "weaknesses": [{"section": "exact section name", "problem": "...", "fix": "..."}]}',
    'Judge it as the kind of paper it is (empirical, survey or position). Never ask for experiments or numbers the author does not have.',
    'Also read it as a devil\'s advocate, and list as weaknesses any: causal claims the evidence doesn\'t support; components called important with no ablation; comparisons that may be unfair to baselines; conclusions generalized beyond the data; novelty claimed for what the cited work already does. The fix is always to narrow the claim to what the evidence shows.'
  ].join('\n');
}
export function reviewPrompt(o) {
  return [paperHead(o), '', '# The author\'s notes (the only source for the author\'s own numbers)', String(o.notes || '').slice(0, NOTES_CHARS), '',
    '# The draft', '## Abstract\n' + (o.abstract || ''),
    o.outline.sections.map(s => clip(o.sections[s.name] || '## ' + s.name, 5000)).join('\n\n'), '',
    o.findings && o.findings.length ? '# Problems Forge\'s checks found (include them in your weaknesses)\n' + o.findings.map(f => '- ' + (f.section ? f.section + ': ' : '') + f.problem).join('\n') + '\n' : '',
    '# Your task now', 'Review round ' + o.round + '. Reply with the JSON review only.'].filter(Boolean).join('\n');
}
/** {score, scores, summary, strengths, weaknesses} from the reviewer's answer, or null. */
export function parseReview(text, sectionNames) {
  const j = firstJson(text);
  if (!j || typeof j !== 'object' || !j.scores) return null;
  const scores = {};
  for (const [k] of AXES) {
    const v = Number(j.scores[k] && typeof j.scores[k] === 'object' ? j.scores[k].score : j.scores[k]);
    scores[k] = Number.isFinite(v) ? Math.max(0, Math.min(100, v <= 10 ? v * 10 : v)) : 50;
  }
  const score = Math.round(AXES.reduce((a, [k, , w]) => a + scores[k] * w, 0) * 10) / 10;
  const names = sectionNames || [];
  const match = n => names.find(x => x.toLowerCase() === String(n || '').toLowerCase().replace(/^\d+(\.\d+)*[.)]?\s*/, '')) ||
    names.find(x => String(n || '').toLowerCase().includes(x.toLowerCase())) || '';
  const weaknesses = (Array.isArray(j.weaknesses) ? j.weaknesses : []).map(w => typeof w === 'string' ? { section: '', problem: clip(w, 400), fix: '' }
    : { section: match(w.section), problem: clip(w.problem || w.issue, 400), fix: clip(w.fix || w.suggestion, 400) }).filter(w => w.problem).slice(0, 6);
  return { score: score, scores: scores, summary: clip(j.summary, 400), strengths: (Array.isArray(j.strengths) ? j.strengths : []).map(s => clip(s, 300)).slice(0, 5), weaknesses: weaknesses };
}
/** Score band, as in the PaperOrchestra rubric. */
export function band(score) { return score >= 80 ? 'Accept' : score >= 65 ? 'Minor revision' : score >= 50 ? 'Major revision' : 'Reject'; }
/**
 * Keep a revision? PaperOrchestra's halt rules: keep it when the score rises, or ties with no net loss
 * across the axes; otherwise go back to the previous draft and stop.
 */
export function keepRevision(prev, curr) {
  if (curr.score > prev.score) return true;
  if (curr.score < prev.score) return false;
  return AXES.reduce((a, [k]) => a + (curr.scores[k] - prev.scores[k]), 0) >= 0;
}
/** The sections to revise: those with the most weaknesses (sections named by the reviewer first). */
export function sectionsToRevise(weaknesses, names, max) {
  const count = {};
  weaknesses.forEach(w => {
    const p = String(w.problem || '').toLowerCase();
    const n = w.section || names.find(x => p.includes(x.toLowerCase().slice(0, 5)));
    if (n) count[n] = (count[n] || 0) + 1;
  });
  if (!Object.keys(count).length && weaknesses.length) count[names[0]] = 1;
  return Object.keys(count).filter(n => names.includes(n)).sort((a, b) => count[b] - count[a] || names.indexOf(a) - names.indexOf(b)).slice(0, max || 2);
}
export function reviseSystem(o) {
  return ['You are a section writer of Forge Paper, revising one section after peer review. Fix every weakness listed, keep what works, and keep the same length or close to it.',
    'Safe revision: never add experiments, results, numbers or settings that aren\'t in the notes; where a reviewer asks for a new experiment, narrow the claim instead. Don\'t add new statements about limitations (they belong in a Limitations section). Keep every [[figN]] line.',
    rules(o || {})].join('\n');
}
export function revisePrompt(o) {
  return [paperHead(o), '', '# References you may cite', refsBlock(o.refs), '', '# The author\'s notes', String(o.notes || '').slice(0, NOTES_CHARS), '',
    '# The section as it is now', o.text, '', '# What to fix', o.weaknesses.map(w => '- ' + w.problem + (w.fix ? ' Fix: ' + w.fix : '')).join('\n'), '',
    '# Your task now', 'Rewrite the section "' + o.name + '" in full, starting with "## ' + o.name + '". Write only this section.'].join('\n');
}
/** A follow-up request in a paper chat: which sections it is about. */
export function editPlanSystem() {
  return 'You are the editor of Forge Paper. The author asks for a change to their paper. Reply with ONE JSON object and nothing else: {"sections": ["exact names of the sections to rewrite, at most 3"]}.';
}
export function editPlanPrompt(o, request) {
  return paperHead(o) + '\n\n# The author asks\n' + String(request || '').slice(0, 4000) + '\n\nReply with the JSON only.';
}
export function parseEditPlan(text, names, request) {
  const j = firstJson(text), t = String(request || '').toLowerCase();
  let picked = (j && Array.isArray(j.sections) ? j.sections : []).map(n => names.find(x => x.toLowerCase() === clip(n, 80).toLowerCase())).filter(Boolean);
  if (!picked.length) picked = names.filter(n => t.includes(n.toLowerCase()));
  if (!picked.length && /abstract/.test(t)) return { abstract: true, sections: [] };
  return { abstract: /abstract/.test(t), sections: [...new Set(picked.length ? picked : names)].slice(0, 3) };
}

// ---------------------------------------------------------------- the finished paper
/** A section's text without its "## Name" heading. */
export function stripHeading(text) { return String(text || '').replace(/^\s*#{1,3}[^\n]*\n+/, '').trim(); }
/** The section's text from the writer's answer: from its "## " heading on, without a reference list it added anyway. */
export function sectionFrom(answer, name) {
  let t = String(answer || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/m, '$1');
  const i = t.search(/^##\s+\S/m);
  if (i > 0) t = t.slice(i);
  t = t.replace(/\n#{1,3}\s*(references|bibliography|sources)\b[\s\S]*$/i, '');
  return '## ' + name + '\n\n' + stripHeading(t);
}
/** Number the citations in order of first use: [@a; @b] → [1, 2]. Returns the text and the cited references in that order. */
export function numberCites(text, refs) {
  const byKey = {}, order = [];
  refs.forEach(r => { byKey[r.key] = r; });
  const out = String(text || '').replace(/([ \t]*)(\[\s*@[^\]]*\])/g, (all, space, m) => {
    const nums = m.replace(/[[\]\s]/g, '').split(/[;,]/).map(k => k.replace(/^@/, '')).filter(k => byKey[k]).map(k => {
      let i = order.indexOf(k);
      if (i < 0) { order.push(k); i = order.length - 1; }
      return i + 1;
    });
    return nums.length ? space + '[' + nums.sort((a, b) => a - b).join(', ') + ']' : '';
  });
  return { text: out, cited: order.map(k => byKey[k]) };
}
const authorsList = a => (a.length > 6 ? a.slice(0, 6).join(', ') + ', et al.' : a.join(', '));
/** One reference in the list at the end of the paper. */
export function refLine(r, n) {
  return n + '. ' + authorsList(r.authors) + ' (' + r.year + '). ' + r.title + '.' + (r.venue ? ' *' + r.venue + '*.' : '') + (r.doi ? ' https://doi.org/' + r.doi : r.url ? ' ' + r.url : '');
}
// ---------------------------------------------------------------- reference styles (venues.js STYLES)
const nameParts = a => { const p = String(a || '').trim().replace(/\s+(Jr\.?|Sr\.?|II|III|IV)$/i, '').split(/\s+/).filter(Boolean); return { last: p.length ? p[p.length - 1] : String(a || ''), first: p.slice(0, -1) }; };
const initialsOf = first => first.map(w => w.split('-').map(x => (x ? x[0].toUpperCase() + '.' : '')).join('-')).join(' ');
const yearOf = r => (r.year ? String(r.year) : 'n.d.');
/** "Lee & Ng" (APA) or "Lee and Ng" (Harvard); three or more authors are "Lee et al.". */
function authorLabel(r, style) {
  const a = (r.authors || []).map(x => nameParts(x).last);
  if (!a.length) return clip(r.title, 40);
  if (a.length === 1) return a[0];
  if (a.length === 2) return a[0] + (style === 'apa' ? ' & ' : ' and ') + a[1];
  return a[0] + ' et al.';
}
/**
 * The citations in a reference style: IEEE numbers them [1] in order of first use; APA and Harvard write
 * (Lee & Ng, 2020) and (Lee and Ng, 2020), with 2020a and 2020b when two works would read the same. Returns
 * the text and the cited references in the order of the list (numbered order, or by author and year).
 */
export function styleCites(text, refs, style) {
  if (style !== 'apa' && style !== 'harvard') return numberCites(text, refs);
  const byKey = {}, seen = [];
  refs.forEach(r => { byKey[r.key] = r; });
  String(text || '').replace(CITE_RE, m => { m.replace(/[[\]\s]/g, '').split(/[;,]/).map(k => k.replace(/^@/, '')).forEach(k => { if (byKey[k] && !seen.includes(k)) seen.push(k); }); return m; });
  const cited = seen.map(k => byKey[k]).sort((a, b) => ascii(nameParts((a.authors || [])[0]).last).localeCompare(ascii(nameParts((b.authors || [])[0]).last)) || yearOf(a).localeCompare(yearOf(b)) || normTitle(a.title).localeCompare(normTitle(b.title)));
  const label = {}, groups = {};
  cited.forEach(r => { const g = authorLabel(r, style) + '|' + yearOf(r); (groups[g] = groups[g] || []).push(r); });
  Object.values(groups).forEach(list => list.forEach((r, i) => { label[r.key] = { who: authorLabel(r, style), year: yearOf(r) + (list.length > 1 ? 'abcdefghijklmnopqrstuvwxyz'[i] || '' : '') }; }));
  const out = String(text || '').replace(/([ \t]*)(\[\s*@[^\]]*\])/g, (all, space, m) => {
    const keys = m.replace(/[[\]\s]/g, '').split(/[;,]/).map(k => k.replace(/^@/, '')).filter(k => label[k]);
    return keys.length ? space + '(' + keys.map(k => label[k].who + ', ' + label[k].year).join('; ') + ')' : '';
  });
  return { text: out, cited: cited, years: label };
}
/** One entry of the reference list in a style: IEEE "[1] A. Lee and B. Ng, …", APA "Lee, A., & Ng, B. (2020). …", Harvard "Lee, A. and Ng, B. (2020) '…'". */
export function styleRefLine(r, n, style, year) {
  const people = (r.authors || []).map(nameParts), y = year || yearOf(r), link = r.doi ? 'https://doi.org/' + r.doi : r.url || '';
  const venue = r.venue ? '*' + r.venue + '*' : '';
  if (style === 'apa') {
    const names = people.map(p => p.last + (p.first.length ? ', ' + initialsOf(p.first) : ''));
    const who = names.length > 20 ? names.slice(0, 19).join(', ') + ', … ' + names[names.length - 1] : names.length > 1 ? names.slice(0, -1).join(', ') + ', & ' + names[names.length - 1] : names[0] || '';
    return (who ? who + ' (' + y + '). ' : '') + r.title.replace(/\.$/, '') + '.' + (who ? '' : ' (' + y + ').') + (venue ? ' ' + venue + '.' : '') + (link ? ' ' + link : '');
  }
  if (style === 'harvard') {
    const names = people.map(p => p.last + (p.first.length ? ', ' + initialsOf(p.first) : ''));
    const who = names.length > 3 ? names[0] + ' et al.' : names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || '';
    return (who ? who + ' ' : '') + '(' + y + ') \'' + r.title.replace(/\.$/, '') + '\'' + (venue ? ', ' + venue : '') + '.' + (link ? ' Available at: ' + link + '.' : '');
  }
  const names = people.map(p => (p.first.length ? initialsOf(p.first) + ' ' : '') + p.last);
  const who = names.length > 6 ? names[0] + ' et al.' : names.length > 2 ? names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1] : names.join(' and ');
  return '[' + n + '] ' + (who ? who + ', ' : '') + '"' + r.title.replace(/\.$/, '') + ',"' + (venue ? ' ' + venue + ',' : '') + ' ' + y + (r.doi ? ', doi: ' + r.doi : r.url ? '. [Online]. Available: ' + r.url : '') + '.';
}
// The front matter of a college project report, with [bracketed] parts for the student to fill in.
const REPORT_TITLE_LINES = ['*A project report submitted in partial fulfilment of the requirements for the award of the degree of*', '**[Degree, e.g. Bachelor of Technology]** in **[Branch, e.g. Computer Science and Engineering]**',
  'by **[Student name] ([Roll number])**', 'Under the guidance of **[Guide name], [Designation]**', '[Department], [College name], [University], [City]', '[Month Year]'];
const reportCertificate = title => 'This is to certify that the project report entitled "' + title + '", submitted by [Student name] ([Roll number]) in partial fulfilment of the requirements for the award of the degree of [Degree] in [Branch], is a record of bona fide work carried out under my guidance. [Check the exact wording your college asks for.]';
const REPORT_DECLARATION = 'I declare that this project report is my own work, that I have cited every source I used, and that it has not been submitted for any other degree or diploma.';
const REPORT_AI = 'I used Forge, an AI writing assistant, to draft and revise parts of the text from my own notes and results, and to find related work. I reviewed and edited all of it, and I take responsibility for the content. [Check this, make it true, and follow your college\'s rules on AI use.]';
const FIG_TOKEN = /^[ \t]*\[\[(fig\d+)\]\][ \t]*$/gm;
/** A section's text with its figures in place: at their [[figN]] lines, or at the end when the writer left the line out. */
export function placeFigures(text, name, figures, render) {
  const mine = (figures || []).filter(f => f.section === name), byId = {};
  (figures || []).forEach(f => { byId[f.id] = f; });
  const used = new Set();
  // A model sometimes puts the marker inside a sentence: the figure goes after that paragraph.
  const lifted = String(text || '').split(/\n{2,}/).map(par => {
    if (/^[ \t]*\[\[fig\d+\]\][ \t]*$/.test(par.trim())) return par;
    const ids = [];
    const rest = par.replace(/[ \t]*(?:\(\[\[(fig\d+)\]\]\)|\[\[(fig\d+)\]\])/g, (m, a, b) => { ids.push(a || b); return ''; });
    return ids.length ? [rest.replace(/[ \t]+$/gm, '')].concat(ids.map(id => '[[' + id + ']]')).join('\n\n') : par;
  }).join('\n\n');
  let t = lifted.replace(FIG_TOKEN, (m, id) => {
    const f = byId[id];
    if (!f || used.has(id)) return '';
    used.add(id);
    return render(f);
  });
  mine.filter(f => !used.has(f.id)).forEach(f => { t = t.replace(/\s*$/, '') + '\n\n' + render(f); });
  return t.replace(/\n{3,}/g, '\n\n');
}
export const figureNumber = f => +String(f.id).slice(3);
/** The paper as one Markdown document (the Document tab, Word and PDF). */
export function assemblePaper(p) {
  let num = 0;
  const fig = f => '![Figure ' + figureNumber(f) + '. ' + f.caption.replace(/[\[\]]/g, '') + '](' + figureDataUrl(f) + ')';
  const v = p.venue || {}, report = v.kind === 'report', style = v.style;
  const body = p.outline.sections.map(s => '## ' + (s.extra ? '' : (report ? 'Chapter ' + ++num + ': ' : ++num + '. ')) + s.name + '\n\n' +
    placeFigures(stripHeading(p.sections[s.name] || ''), s.name, p.figures, fig)).join('\n\n');
  const n = style ? styleCites(body, p.refs, style) : numberCites(body, p.refs);
  const abs = String(p.abstract || '').trim(), kw = (p.keywords || []).join('; ');
  const kwLabel = (v.keywords && v.keywords.label) || 'Keywords';
  const list = !n.cited.length ? '' : style ? n.cited.map((r, i) => styleRefLine(r, i + 1, style, n.years && n.years[r.key] && n.years[r.key].year)).join('\n\n')
    : n.cited.map((r, i) => refLine(r, i + 1)).join('\n');
  const front = report ? REPORT_TITLE_LINES.join('\n\n') + '\n\n## Certificate\n\n' + reportCertificate(p.outline.title) + '\n\n[Guide name], [Designation] · [Head of Department], [Department]\n\n' +
    '## Declaration\n\n' + REPORT_DECLARATION + '\n\n' + REPORT_AI + '\n\n[Student name] · [Date]\n\n## Acknowledgement\n\n[Thank your guide, the Head of Department, and anyone else who helped.]\n\n' : '';
  return '# ' + p.outline.title + '\n\n' + front + (abs ? '## Abstract\n\n' + abs + '\n\n' + (kw ? '**' + kwLabel + ':** ' + kw + '\n\n' : '') : '') +
    ((p.highlights || []).length ? '## Highlights\n\n' + p.highlights.map(h => '- ' + h).join('\n') + '\n\n' : '') + n.text.trim() +
    (list ? '\n\n## References\n\n' + list : '') + '\n';
}

/** The references in the order the paper numbers them, then the ones it doesn't cite. */
export function refsInOrder(p) {
  const body = p.outline.sections.map(s => p.sections[s.name] || '').join('\n');
  const cited = numberCites(body, p.refs).cited, keys = new Set(cited.map(r => r.key));
  return { cited: cited, rest: p.refs.filter(r => !keys.has(r.key)) };
}

// ---------------------------------------------------------------- LaTeX and BibTeX (for Overleaf)
const TEX_ESC = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
export const texEscape = s => texUnicode(String(s || '').replace(/[\\&%$#_{}~^]/g, c => TEX_ESC[c]));
/** Inline Markdown to LaTeX: escaping, **bold**, *italic*, `code` and [@key] citations, with the venue's citation command. */
export function texInline(s, cite) {
  const cites = [];
  let t = String(s || '').replace(CITE_RE, m => { cites.push(m.replace(/[[\]\s@]/g, '').split(/[;,]/).filter(Boolean).join(',')); return '\u0000' + (cites.length - 1) + '\u0000'; });
  t = texEscape(t).replace(/\*\*([^*]+)\*\*/g, '\\textbf{$1}').replace(/\*([^*]+)\*/g, '\\emph{$1}').replace(/`([^`]+)`/g, '\\texttt{$1}')
    .replace(/"([^"]+)"/g, '``$1\'\'');
  return t.replace(/\u0000(\d+)\u0000/g, (m, i) => '\\' + (cite || 'citep') + '{' + cites[+i] + '}');
}
/** A section's Markdown body to LaTeX: paragraphs, ### subsections, lists and tables (wide ones span both columns when `twoCol`). */
export function texBody(md, cite, twoCol, chapters) {
  const lines = String(md || '').split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], t = l.trim();
    if (!t) { out.push(''); continue; }
    let m;
    if ((m = /^(#{3,4})\s+(.*)$/.exec(t))) { out.push((m[1].length === 3 ? (chapters ? '\\section{' : '\\subsection{') : (chapters ? '\\subsection{' : '\\subsubsection{')) + texInline(m[2], cite) + '}'); continue; }
    if (/^\|/.test(t) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1].trim())) {
      const row = s => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => texInline(c.trim(), cite));
      const head = row(t), rows = [];
      i += 2;
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(row(lines[i++]));
      i--;
      const env = twoCol && head.length > 4 ? 'table*' : 'table';
      out.push('\\begin{' + env + '}[t]', '\\centering', '\\begin{tabular}{' + head.map((c, k) => (k ? 'r' : 'l')).join('') + '}', '\\toprule',
        head.join(' & ') + ' \\\\', '\\midrule', ...rows.map(r => r.join(' & ') + ' \\\\'), '\\bottomrule', '\\end{tabular}', '\\end{' + env + '}');
      continue;
    }
    if (/^([-*+]|\d+[.)])\s+/.test(t)) {
      const ordered = /^\d/.test(t), items = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].trim().replace(/^([-*+]|\d+[.)])\s+/, ''));
      i--;
      out.push('\\begin{' + (ordered ? 'enumerate' : 'itemize') + '}', ...items.map(x => '  \\item ' + texInline(x, cite)), '\\end{' + (ordered ? 'enumerate' : 'itemize') + '}');
      continue;
    }
    out.push(texInline(t, cite));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// The sections, with figures as pgfplots/TikZ at their [[figN]] lines and "Figure N" as a \ref.
function texSections(p, v) {
  const figs = p.figures || [], byId = {}, cite = v.cite || 'citep', twoCol = v.columns === 2;
  figs.forEach(f => { byId[f.id] = f; });
  return p.outline.sections.map(s => {
    let body = texBody(placeFigures(stripHeading(p.sections[s.name] || ''), s.name, figs, f => '[[' + f.id + ']]'), cite, twoCol, v.kind === 'report');
    body = body.replace(/\b(Figure|Fig\.)\s+(\d+)\b/g, (m, w, n) => (byId['fig' + n] ? w + '~\\ref{fig:fig' + n + '}' : m));
    body = body.replace(/^\[\[(fig\d+)\]\]$/gm, (m, id) => {
      const f = byId[id];
      return f ? figureTex(f, texInline(f.caption, cite), { wide: twoCol, description: v.kind === 'acm' ? texEscape(f.caption) : '' }) : '';
    });
    return (v.kind === 'report' ? '\\chapter' : '\\section') + (s.extra ? '*' : '') + '{' + texEscape(s.name) + '}\n' + body + '\n';
  }).join('\n');
}
const ifSty = (file, yes, no) => '\\IfFileExists{' + file + '}{' + yes + '}{' + no + '}';
/**
 * paper.tex in the venue's official format (see venues.js). Suspected problems from the integrity gate go at
 * the top as PaperOrchestra's "% WARNING" comments; things the author must fill in are in [square brackets].
 */
export function toLatex(p, venue) {
  const v = venue || { kind: 'article', cite: 'citep', name: 'Plain article', ai: 'comment' };
  const kind = v.kind || 'article', cite = v.cite || 'citep';
  const title = texEscape(p.outline.title), abs = texInline(String(p.abstract || '').trim(), cite);
  const kws = (p.keywords || []).map(k => texEscape(k)), hls = (p.highlights || []).map(h => texEscape(h));
  const figPre = (p.figures || []).length ? [figurePreamble()] : [];
  const body = texSections(p, v), ai = texEscape(AI_USE), sty = v.sty || '';
  const check = '% Forge wrote this statement: check it, and make it true, before you submit.';
  const aiComment = ['% AI use: ' + (v.aiNote || 'say how AI tools were used if your venue asks.') + ' A statement you can adapt:', '% ' + ai];
  const head = (p.warnings || []).length ? p.warnings.concat(['']) : [];
  const abstractEnv = ['\\begin{abstract}', abs, '\\end{abstract}'];
  const bib = name => ['\\bibliographystyle{' + name + '}', '\\bibliography{refs}'];
  // The reference style the author picked (a plain article or a college report): natbib with IEEEtranN,
  // apalike or agsm, all in TeX Live. Without one, a plain article keeps natbib's numbers and plainnat.
  const st = v.style, natbib = st === 'ieee' ? '\\usepackage[numbers,square,sort&compress]{natbib}' : st ? '\\usepackage[round]{natbib}' : '\\usepackage[numbers]{natbib}';
  const bst = st === 'ieee' ? 'IEEEtranN' : st === 'apa' ? 'apalike' : st === 'harvard' ? 'agsm' : 'plainnat';
  let doc;
  if (kind === 'ieee') {
    doc = ['\\documentclass[' + (v.journal ? 'journal' : 'conference') + ']{IEEEtran}', '\\usepackage{cite}', '\\usepackage{amsmath,amssymb}', '\\usepackage{graphicx}',
      '\\usepackage{booktabs}', '\\usepackage{url}', ...figPre, '', '\\begin{document}', '', '\\title{' + title + '}',
      ...(v.journal ? ['\\author{[Author names]% <- this % stops a space', '\\thanks{[Affiliations and funding.]}}', '\\markboth{[Journal name], Vol.~[X], No.~[Y], [Month Year]}{[Short title]}']
        : ['\\author{\\IEEEauthorblockN{[Author names]}', '\\IEEEauthorblockA{\\textit{[Department]} \\\\ \\textit{[Organization]} \\\\ {[City, Country]} \\\\ {[email]}}}']),
      '', '\\maketitle', '', ...abstractEnv, '', '\\begin{IEEEkeywords}', kws.join(', '), '\\end{IEEEkeywords}', '', body,
      '\\section*{Acknowledgment}', check, ai, '', ...bib('IEEEtran')];
  } else if (kind === 'lncs') {
    doc = ['\\documentclass[runningheads]{llncs}', '% For llncs.cls older than 2.23 (2023), which has no credits environment:',
      '\\ifdefined\\credits\\else\\newenvironment{credits}{\\par\\addvspace{\\medskipamount}\\small}{\\par}\\fi', '\\providecommand{\\discintname}{Disclosure of Interests}',
      '\\usepackage[T1]{fontenc}', '\\usepackage{graphicx}', '\\usepackage{booktabs}', '\\usepackage{amsmath}', '\\usepackage{url}', ...figPre,
      '', '\\begin{document}', '', '\\title{' + title + '}', '\\author{[Author names]}', '\\authorrunning{[Short author list]}', '\\institute{[Organization, City, Country] \\email{[email]}}', '',
      '\\maketitle', '', '\\begin{abstract}', abs, '', '\\keywords{' + kws.join(' \\and ') + '}', '\\end{abstract}', '', body,
      '\\begin{credits}', ...aiComment, '\\subsubsection{\\discintname}', '% Required by Springer: fill in before you submit.', '[The authors have no competing interests to declare that are relevant to the content of this article.]',
      '\\end{credits}', '', ...bib('splncs04')];
  } else if (kind === 'sn') {
    doc = ['% Needs sn-jnl.cls and the sn-*.bst files from the official Springer Nature template (see README.md).',
      '\\documentclass[pdflatex,sn-mathphys-num]{sn-jnl}', '\\usepackage{graphicx}', '\\usepackage{booktabs}', '\\usepackage{amsmath}', ...figPre, '', '\\begin{document}', '',
      '\\title{' + title + '}', '\\author*[1]{\\fnm{[First name]} \\sur{[Last name]}}\\email{[email]}', '\\affil*[1]{\\orgdiv{[Department]}, \\orgname{[Organization]}, \\orgaddress{\\city{[City]}, \\country{[Country]}}}', '',
      '\\abstract{' + abs + '}', '', '\\keywords{' + kws.join(', ') + '}', '', '\\maketitle', '', body, '\\backmatter', '',
      '\\section*{Declarations}', '% Required by Springer Nature: fill in each item (write "Not applicable" where it doesn\'t apply).', '\\begin{itemize}',
      '\\item Funding: [...]', '\\item Competing interests: [...]', '\\item Ethics approval and consent to participate: [...]', '\\item Data availability: [...]',
      '\\item Code availability: [...]', '\\item Author contributions: [...]', check, '\\item AI Use Declaration: ' + ai, '\\end{itemize}', '', '\\bibliography{refs}'];
  } else if (kind === 'acm') {
    doc = ['\\documentclass[sigconf,review,anonymous]{acmart}', '% Final version: remove review,anonymous. ACM sends the \\setcopyright and \\acmConference lines after acceptance.',
      '\\usepackage{booktabs}', ...figPre, '', '\\begin{document}', '', '\\title{' + title + '}', '\\author{[Author names]}', '\\email{[email]}',
      '\\affiliation{\\institution{[Organization]}\\city{[City]}\\country{[Country]}}', '\\renewcommand{\\shortauthors}{[Short author list]}', '', ...abstractEnv, '',
      '% CCS concepts (required): generate them at https://dl.acm.org/ccs and paste the CCSXML block and \\ccsdesc lines here.', '', '\\keywords{' + kws.join(', ') + '}', '',
      '\\maketitle', '', body, ...aiComment, '% \\begin{acks}', '% [Acknowledgements, in the final version only.]', '% \\end{acks}', '', ...bib('ACM-Reference-Format')];
  } else if (kind === 'elsevier') {
    doc = ['\\documentclass[preprint,12pt]{elsarticle}', '\\usepackage{amsmath}', '\\usepackage{booktabs}', ...figPre, '\\journal{[Journal name]}', '', '\\begin{document}', '',
      '\\begin{frontmatter}', '\\title{' + title + '}', '\\author[1]{[Author names]}', '\\affiliation[1]{organization={[Organization]}, city={[City]}, country={[Country]}}', '',
      ...abstractEnv, '', ...(hls.length ? ['% Elsevier also asks for the highlights as a separate file when you submit.', '\\begin{highlights}', ...hls.map(h => '\\item ' + h), '\\end{highlights}', ''] : []),
      '\\begin{keyword}', kws.join(' \\sep '), '\\end{keyword}', '\\end{frontmatter}', '', body,
      '\\section*{Declaration of competing interest}', '[...]', '', '\\section*{CRediT authorship contribution statement}', '[...]', '', '\\section*{Data availability}', '[...]', '',
      '\\section*{Declaration of generative AI and AI-assisted technologies in the manuscript preparation process}',
      '% Elsevier gives a set wording for this statement: check it in the journal\'s Guide for Authors.', check,
      'During the preparation of this work the authors used Forge in order to draft and revise the text from their own notes and results and to find related work. After using this tool, the authors reviewed and edited the content as needed and take full responsibility for the content of the publication.',
      '', ...bib('elsarticle-num')];
  } else if (kind === 'neurips') {
    doc = ['\\documentclass{article}', '% Uses the official ' + sty + '.sty when it is next to this file (see README.md); otherwise a plain layout.',
      ifSty(sty + '.sty', '\\usepackage{' + sty + '}', '\\usepackage[margin=1in]{geometry}\\usepackage{natbib}'),
      '% Final version: \\usepackage[main,final]{' + sty + '}. arXiv version: \\usepackage[preprint]{' + sty + '}.',
      '\\usepackage[utf8]{inputenc}', '\\usepackage[T1]{fontenc}', '\\usepackage{hyperref}', '\\usepackage{url}', '\\usepackage{booktabs}', '\\usepackage{amsmath}', '\\usepackage{microtype}', ...figPre, '',
      '\\title{' + title + '}', '\\author{[Author names] \\\\ {[Organization]} \\\\ \\texttt{[email]}}', '', '\\begin{document}', '\\maketitle', '', ...abstractEnv, '', body, ...aiComment, '',
      ...bib('plainnat'), '', '\\newpage', ifSty('checklist.tex', '\\input{checklist.tex}',
        '\\section*{NeurIPS Paper Checklist}\\textbf{[Add checklist.tex from the NeurIPS 2026 style files here and answer every question. A paper without the checklist is rejected without review.]}')];
  } else if (kind === 'icml') {
    doc = ['\\documentclass{article}', '\\usepackage{microtype}', '\\usepackage{graphicx}', '\\usepackage{booktabs}', '\\usepackage{hyperref}', '\\usepackage{amsmath}',
      '% Uses the official ' + sty + '.sty when it is next to this file (see README.md); otherwise a plain layout. Final version: \\usepackage[accepted]{' + sty + '}.',
      ifSty(sty + '.sty', '\\usepackage{' + sty + '}\\icmltitlerunning{' + title + '}', '\\usepackage[margin=1in]{geometry}\\usepackage{natbib}'), ...figPre, '', '\\begin{document}', '',
      ifSty(sty + '.sty', '%\n\\twocolumn[\n\\icmltitle{' + title + '}\n\\begin{icmlauthorlist}\n\\icmlauthor{[Author names]}{org}\n\\end{icmlauthorlist}\n\\icmlaffiliation{org}{[Organization, City, Country]}\n' +
        '\\icmlcorrespondingauthor{[Author names]}{[email]}\n\\icmlkeywords{' + kws.join(', ') + '}\n\\vskip 0.3in\n]\n\\printAffiliationsAndNotice{}\n', '\\title{' + title + '}\\author{[Author names]}\\date{}\\maketitle'),
      '', ...abstractEnv, '', body, '\\section*{' + v.aiTitle + '}', check, ai, '', ifSty(sty + '.bst', '\\bibliographystyle{' + sty + '}', '\\bibliographystyle{plainnat}'), '\\bibliography{refs}'];
  } else if (kind === 'iclr') {
    doc = ['\\documentclass{article}', '% Uses the official ' + sty + '.sty when it is next to this file (see README.md); otherwise a plain layout.',
      ifSty(sty + '.sty', '\\usepackage{' + sty + ',times}', '\\usepackage[margin=1in]{geometry}\\usepackage{natbib}'),
      '\\usepackage{hyperref}', '\\usepackage{url}', '\\usepackage{booktabs}', '\\usepackage{amsmath}', ...figPre, '',
      '\\title{' + title + '}', '\\author{[Author names] \\\\ {[Organization]} \\\\ \\texttt{[email]}}', '% \\iclrfinalcopy % the camera-ready version only', '',
      '\\begin{document}', '\\maketitle', '', ...abstractEnv, '', body, '\\section*{' + v.aiTitle + '}', check, ai, '',
      ifSty(sty + '.bst', '\\bibliographystyle{' + sty + '}', '\\bibliographystyle{plainnat}'), '\\bibliography{refs}'];
  } else if (kind === 'acl') {
    doc = ['\\documentclass[11pt]{article}', '% Uses the official acl.sty when it is next to this file (see README.md); otherwise a plain layout.',
      ifSty('acl.sty', '\\usepackage[review]{acl}', '\\usepackage[a4paper,margin=1in]{geometry}\\usepackage{natbib}'),
      '% Final version: \\usepackage{acl}. arXiv version: \\usepackage[preprint]{acl}.',
      '\\usepackage{times}', '\\usepackage{latexsym}', '\\usepackage[T1]{fontenc}', '\\usepackage[utf8]{inputenc}', '\\usepackage{microtype}', '\\usepackage{inconsolata}',
      '\\usepackage{booktabs}', '\\usepackage{amsmath}', ...figPre, '', '\\title{' + title + '}', '\\author{[Author names] \\\\ {[Organization]} \\\\ \\texttt{[email]}}', '',
      '\\begin{document}', '\\maketitle', '', ...abstractEnv, '', body, ...aiComment, '', '% acl.sty sets the bibliography style (acl_natbib) itself.',
      ifSty('acl.sty', '', '\\bibliographystyle{plainnat}'), '\\bibliography{refs}'];
  } else if (kind === 'report') {
    const front = (name, lines) => ['\\chapter*{' + name + '}', '\\addcontentsline{toc}{chapter}{' + name + '}', ...lines, ''];
    doc = ['% A college project report. Fill in every [bracketed] part, and check your college\'s own format (margins, font,',
      '% spacing, the certificate\'s wording) in its project report guidelines.',
      '\\documentclass[12pt,a4paper,oneside]{report}', '\\usepackage[utf8]{inputenc}', '\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}',
      '\\usepackage[a4paper,left=1.5in,right=1in,top=1in,bottom=1in]{geometry}', '\\usepackage{setspace}', '\\onehalfspacing',
      '\\usepackage{booktabs}', '\\usepackage{amsmath}', '\\usepackage{graphicx}', ...figPre, natbib, '\\usepackage[hidelinks]{hyperref}', '\\renewcommand{\\bibname}{References}', '',
      '\\begin{document}', '', '\\begin{titlepage}', '\\centering', '{\\LARGE\\bfseries ' + title + '\\par}', '\\vspace{1.5cm}',
      '{\\large A project report submitted in partial fulfilment of the requirements for the award of the degree of\\par}', '\\vspace{0.6cm}',
      '{\\large\\bfseries [Degree, e.g. Bachelor of Technology]\\par}', '{\\large in\\par}', '{\\large\\bfseries [Branch, e.g. Computer Science and Engineering]\\par}', '\\vspace{1.5cm}',
      '{\\large by\\par}', '\\vspace{0.3cm}', '{\\large [Student name] ([Roll number])\\par}', '\\vspace{1.5cm}', '{\\large Under the guidance of\\par}', '{\\large [Guide name], [Designation]\\par}',
      '\\vfill', '% [Your college\'s logo: \\includegraphics[width=3cm]{logo.png}]', '{\\large [Department]\\par [College name]\\par [University], [City]\\par\\vspace{0.4cm} [Month Year]\\par}', '\\end{titlepage}', '',
      '\\pagenumbering{roman}', '\\setcounter{page}{2}', '',
      ...front('Certificate', [texInline(reportCertificate(p.outline.title)), '', '\\vspace{2.5cm}', '\\noindent\\begin{tabular}{@{}p{0.48\\textwidth}p{0.48\\textwidth}@{}}',
        '{[Guide name]} & {[Head of Department]} \\\\', '{[Designation]} & {[Department]} \\\\', '\\end{tabular}']),   // braces: "\\\\[" would read as a spacing
      ...front('Declaration', [texEscape(REPORT_DECLARATION), '', check, texEscape(REPORT_AI), '', '\\vspace{2cm}', '\\noindent [Student name] \\hfill [Date]']),
      ...front('Acknowledgement', ['[Thank your guide, the Head of Department, and anyone else who helped.]']),
      ...front('Abstract', [abs, ...(kws.length ? ['', '\\noindent\\textbf{Keywords:} ' + kws.join('; ')] : [])]),
      '\\tableofcontents', ...((p.figures || []).length ? ['\\listoffigures'] : []), '\\clearpage', '\\pagenumbering{arabic}', '', body, ...bib(bst)];
  } else {
    doc = ['\\documentclass[11pt]{article}', '\\usepackage[utf8]{inputenc}', '\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}', '\\usepackage[margin=1in]{geometry}',
      '\\usepackage{booktabs}', '\\usepackage{amsmath}', ...figPre, natbib, '\\usepackage{hyperref}', '',
      '\\title{' + title + '}', '\\author{[Author names]}', '\\date{\\today}', '', '\\begin{document}', '\\maketitle', '', ...abstractEnv,
      ...(kws.length ? ['\\noindent\\textbf{Keywords:} ' + kws.join('; ')] : []), '', body, ...aiComment, '', ...bib(bst)];
  }
  return head.concat(doc, ['', '\\end{document}', '']).join('\n').replace(/\n{3,}/g, '\n\n');
}

// BibTeX reads bytes, so a name starting with "Ł" or "É" lost its initial ("ukasz Nowak"): accented letters go in
// braces as TeX accents ({\'E}, {\L}), which BibTeX treats as one letter.
const BIB_MARK = { '\u0301': "'", '\u0300': '`', '\u0302': '^', '\u0308': '"', '\u0303': '~', '\u0327': 'c ', '\u030c': 'v ', '\u0304': '=', '\u0306': 'u ', '\u030a': 'r ', '\u0328': 'k ', '\u0307': '.', '\u030b': 'H ' };
const BIB_LETTER = { 'Ł': '{\\L}', 'ł': '{\\l}', 'Ø': '{\\O}', 'ø': '{\\o}', 'ß': '{\\ss}', 'Æ': '{\\AE}', 'æ': '{\\ae}', 'Œ': '{\\OE}', 'œ': '{\\oe}', 'ı': '{\\i}', 'Đ': 'D', 'đ': 'd' };
const bibAccents = s => String(s).replace(/[ŁłØøßÆæŒœıĐđ]/g, c => BIB_LETTER[c]).normalize('NFD')
  .replace(/([A-Za-z])([\u0300-\u036f])/g, (m, ch, mark) => (BIB_MARK[mark] ? '{\\' + BIB_MARK[mark] + (ch === 'i' ? '\\i' : ch) + '}' : ch)).replace(/[\u0300-\u036f]/g, '').normalize('NFC');
const bibEsc = s => texUnicode(bibAccents(String(s || '').replace(/[{}]/g, '').replace(/([&%$#_])/g, '\\$1')));
/** refs.bib: the references the paper cites. */
export function toBibtex(refs, text) {
  const used = new Set(citedKeys(text));
  return refs.filter(r => !text || used.has(r.key)).map(r => {
    const f = [['title', '{' + bibEsc(r.title) + '}'], ['author', bibEsc(r.authors.join(' and '))], ['year', String(r.year)]];
    if (r.venue) f.push([/arxiv/i.test(r.venue) ? 'journal' : 'booktitle', bibEsc(r.venue)]);
    if (r.doi) f.push(['doi', bibEsc(r.doi)]);
    if (r.url) f.push(['url', r.url.replace(/[{}\s]/g, '')]);
    const type = !r.venue ? 'misc' : /arxiv/i.test(r.venue) ? 'article' : 'inproceedings';
    return '@' + type + '{' + r.key + ',\n' + f.map(([k, v]) => '  ' + k + ' = {' + v + '}').join(',\n') + '\n}';
  }).join('\n\n') + '\n';
}
export const OVERLEAF_README = '# Your paper\n\nMade with Forge Paper mode.\n\n1. On overleaf.com choose New Project, Upload Project, and upload this ZIP.\n' +
  '2. Put your names in \\author{...} in paper.tex.\n3. Read every section and check every reference before you submit: you are the author.\n';
