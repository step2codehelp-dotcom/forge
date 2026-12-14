// What a person asked Agent mode for, read from their own words: the kind of result (slides, a document
// or a spreadsheet), the file they want (PDF, Word, PowerPoint, Excel, CSV) and the length. Also a short
// name for the chat, and the contents list of a long document written in parts.

const NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12,
  fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, forty: 40, fifty: 50 };
const NUM = '(\\d{1,3}|' + Object.keys(NUM_WORDS).sort((a, b) => b.length - a.length).join('|') + ')';
const num = s => NUM_WORDS[String(s).toLowerCase()] || parseInt(s, 10);

const SLIDES = /\b(slides?|slide ?deck|deck|presentation|ppt|pptx|power ?point|keynote)\b/i;
const SHEET = /\b(spread ?sheets?|excel|xlsx|csv|google sheets?|tracker)\b/i;
const CHEAT_SHEET = /\bcheat ?sheets?\b/i;
const DOC = new RegExp('\\b(pdf|docx?|word (?:file|doc|document|format)|ms word|microsoft word|report|document|notes|essay|article|' +
  'research paper|white ?paper|e-?book|handbook|brochure|cover letter|letter|invoice|quotation|receipt|certificate|resume|cv|chapter|guide (?:to|on|for)|' +
  '(?:a|an|the|full|complete|detailed|short|quick|study) guide|' + NUM + '[\\s-]*(?:to|-|–)?[\\s-]*(?:\\d{1,3})?[\\s-]*pages?)\\b', 'i');
const TABLE = /\btable\b(?!\s+of\s+contents)/i;
// A form people fill in (Forge can make it a Google Form): "a Google Form", "a feedback form", "make a survey".
const GOOGLE_FORM = /\bgoogle forms?\b/i;
const FORM = new RegExp('\\b((?:survey|questionnaire|quiz|feedback|registration|sign[ -]?up|rsvp|application|order|booking|enquiry|inquiry|contact|attendance|' +
  'poll|intake|evaluation|admission|enrol?ment|volunteer|nomination|request|leave|complaint|exit|interest|event|job|membership)\\s+forms?|' +
  '(?:create|make|build|design|draft|set up|prepare)\\s+(?:me\\s+)?(?:a|an|the|my|our)?\\s*(?:\\w+\\s+){0,3}?(?:forms?|survey|questionnaire|poll))\\b', 'i');
const GOOGLE = /\bgoogle (?:sheets?|spread ?sheets?|forms?)\b/i;
// Interactive cards (engine/cards.js): a quiz or flashcards, a trip or day plan, options to pick one from.
const QUIZ = /\b(quiz(?:zes)? (?:me|us|on|about|for)|(?:a|an|short|quick|small|fun|\d+[- ]questions?) quiz|test (?:me|my knowledge)|mcqs?|multiple[- ]choice (?:questions|quiz|test)|practi[cs]e questions|flash ?cards?)\b/i;
const PLAN = new RegExp('\\b(itinerar(?:y|ies)|(?:trip|travel|tour|vacation|holiday|weekend|sightseeing|day[- ]?out) plan|' +
  'plan (?:a |my |our |the )?(?:(?:\\d+|one|two|three|four|five|six|seven)[- ]days? |weekend |day |family |solo |)(?:trip|visit|tour|vacation|holiday|outing|day out|getaway)|' +
  '(?:\\d+|one|two|three|four|five|six|seven)[- ]days? (?:trip|tour|itinerary|in [A-Z]\\w*)|day[- ]by[- ]day (?:plan|itinerary))\\b', 'i');
const PICK = /\b(suggest|recommend|give me|come up with|brainstorm)\b[^.?!]{0,40}\b(names?|titles?|ideas|options|taglines?|slogans?|themes?|topics?|headlines?|subject lines?|captions?)\b|\b(name|title|tagline|slogan) ideas\b/i;
const AS_FILE = /\b(pdf|docx?|word|worksheet|document|report|handout|print(?:able)?|spread ?sheet|excel)\b/i;
// Documents that are short by nature: no default length for these.
const SHORT = /\b(short|brief|quick|concise|one[\s-]?pager|summary|summari[sz]e|abstract|outline|cover letter|letter|resume|cv|memo|e-?mail|invoice|receipt|flyer|certificate|cheat ?sheets?)\b/i;

/** {kind: 'slides'|'document'|'sheet'|'form'|'quiz'|'plan'|'choices'|null, file: 'pdf'|'word'|'pptx'|'excel'|'csv'|null, pages, words, slides, short, google} */
export function askedFormat(text) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const out = { kind: null, file: null, pages: null, words: null, slides: null, short: false, google: GOOGLE.test(t) };
  if (SLIDES.test(t)) out.kind = 'slides';
  else if (GOOGLE_FORM.test(t) || (FORM.test(t) && !DOC.test(t) && !SHEET.test(t))) out.kind = 'form';
  else if (QUIZ.test(t) && !AS_FILE.test(t)) out.kind = 'quiz';
  else if (PLAN.test(t) && !AS_FILE.test(t)) out.kind = 'plan';
  else if (SHEET.test(t) && !CHEAT_SHEET.test(t)) out.kind = 'sheet';
  else if (DOC.test(t) || CHEAT_SHEET.test(t)) out.kind = 'document';
  else if (TABLE.test(t)) out.kind = 'sheet';
  else if (PICK.test(t)) out.kind = 'choices';
  const files = [];
  if (/\bpdf\b/i.test(t)) files.push('pdf');
  if (/(\bdocx\b|\.doc\b|\bword (?:file|doc|document|format)\b|\bms word\b|\bmicrosoft word\b|\b(?:in|as|into) word\b)/i.test(t)) files.push('word');
  if (/\b(pptx?|power ?point)\b/i.test(t)) files.push('pptx');
  if (/\b(excel|xlsx)\b/i.test(t)) files.push('excel');
  if (/\bcsv\b/i.test(t)) files.push('csv');
  if (files.length === 1) out.file = files[0];
  if (!out.kind && out.file) out.kind = { pdf: 'document', word: 'document', pptx: 'slides', excel: 'sheet', csv: 'sheet' }[out.file];
  out.short = out.kind === 'document' && SHORT.test(t);
  const pages = new RegExp(NUM + '\\s*(?:\\+|-|–|to)?\\s*(\\d{1,3})?[\\s-]*pages?\\b', 'i').exec(t);
  if (pages) out.pages = Math.min(60, Math.max(1, num(pages[2] || pages[1])));
  const words = /\b(\d{1,2}[,.]\d{3}|\d{3,5})\s*-?\s*words?\b/i.exec(t);
  if (words) out.words = Math.min(30000, parseInt(words[1].replace(/[,.]/g, ''), 10));
  const slides = new RegExp(NUM + '[\\s-]*(?:slides?|slide deck)\\b', 'i').exec(t);
  if (slides) out.slides = Math.min(30, Math.max(2, num(slides[1])));
  else if (out.kind === 'slides' && out.pages) out.slides = Math.min(30, Math.max(2, out.pages));
  return out;
}

export const WORDS_PER_PAGE = 400;
// A document with no length named is about this many pages (a letter, a CV or a summary is not).
export const DEFAULT_PAGES = 7;
/** The length asked for, in words (null: the model chooses, for short documents and for anything not a document). */
export function targetWords(ask) {
  if (!ask || ask.kind !== 'document') return null;
  if (ask.words) return ask.words;
  if (ask.pages) return ask.pages * WORDS_PER_PAGE;
  return ask.short ? null : DEFAULT_PAGES * WORDS_PER_PAGE;
}

/** A long document is written in parts: the first part names every section, later parts write the rest. */
export function longPlan(ask) {
  const words = targetWords(ask);
  if (!words || words <= 2400) return null;
  const parts = Math.min(8, Math.max(2, Math.ceil(words / 2000)));
  const sections = Math.min(16, Math.max(parts + 2, Math.round(words / 600)));
  return { words: words, parts: parts, sections: sections, perPart: Math.ceil(sections / parts) };
}

// ---- the chat's name
const KEEP_UPPER = ['ai', 'ml', 'ui', 'ux', 'api', 'apis', 'ev', 'evs', 'seo', 'hr', 'iot', 'crm', 'erp', 'saas', 'b2b', 'b2c', 'faq', 'faqs',
  'usa', 'us', 'uk', 'uae', 'eu', 'gst', 'upi', 'llm', 'llms', 'nlp', 'gpt', 'pdf', 'csv', 'sql', 'css', 'html', 'js', 'kpi', 'kpis', 'roi', 'ceo', 'mvp'];
const LEAD = [/^(hi|hello|hey)\b[\s,!.]*/i, /^(please|pls|kindly)\s+/i,
  /^(can|could|would|will) you\s+(please\s+)?/i, /^(i want you to|i want|i need|i'd like|i would like|help me( to)?|let'?s)\s+/i,
  /^(give|make|get|show|send|build|create|write|generate|prepare|draft|design|produce|do|tell|explain)(\s+me)?\s+/i,
  /^(a|an|the|some|me|my)\s+/i];
const TAIL = new RegExp('[\\s,.-]*(?:in|as|into|of|with|for|around|about|approx\\.?|approximately|roughly|nearly|at least|~)?\\s*(?:a\\s+|an\\s+)?' +
  '(?:' + NUM + '\\s*(?:-|–|to)?\\s*\\d*\\s*-?\\s*(?:pages?|slides?|words?)|pdf|word(?: file| doc(?:ument)?| format)?|docx|pptx?|power ?point|excel|xlsx|csv|format|file|document)' +
  '[\\s.,!?]*$', 'i');

/** A short name for a chat, from the first message: "give me notes for ai around 20 pages pdf" → "Notes for AI". */
export function chatTitle(text, max) {
  max = max || 48;
  let t = String(text || '').split('\n').find(l => l.trim()) || '';
  t = t.replace(/\s+/g, ' ').trim();
  const original = t;
  for (let k = 0; k < 6; k++) { const before = t; LEAD.forEach(re => { t = t.replace(re, ''); }); if (t === before) break; }
  for (let k = 0; k < 6; k++) { const before = t; t = t.replace(TAIL, ''); if (t === before) break; }
  t = t.replace(/[\s,.:;!?-]+$/, '').trim();
  if (t.length < 3) t = original;
  t = t.split(' ').map(w => KEEP_UPPER.includes(w.toLowerCase()) ? w.toUpperCase() : w).join(' ');
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return shorten(t, max);
}
export function shorten(t, max) {
  t = String(t || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1).replace(/\s+\S*$/, '');
  return (cut.length > max / 2 ? cut : t.slice(0, max - 1)).replace(/[\s,.:;-]+$/, '') + '…';
}

// ---- long documents: the contents list and which sections are written
const normName = s => String(s || '').toLowerCase().replace(/[*_`]/g, '').replace(/^(?:section|chapter|part)\s+\d+\s*[:.)\-–—]?\s*/, '')
  .replace(/^\d+(?:\.\d+)*[.)]?\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** The section names in a "## Contents" list (null when there is none). */
export function parseContents(text) {
  const lines = String(text || '').split('\n');
  const i = lines.findIndex(l => /^#{1,3}\s*(?:table of )?contents\b/i.test(l.trim()));
  if (i < 0) return null;
  const names = [];
  for (let j = i + 1; j < lines.length; j++) {
    const raw = lines[j], t = raw.trim();
    if (!t) continue;
    if (/^#{1,6}\s/.test(t) || /^---+$/.test(t)) break;
    const m = /^(?:\d+[.)]|[-*+])\s+(.*)$/.exec(t);
    if (!m) { if (names.length) break; continue; }
    if (/^\s{2,}\S/.test(raw) && names.length) continue;   // a sub-item
    const name = m[1].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/^(?:section|chapter|part)\s+\d+\s*[:.)\-–—]\s*/i, '').trim();
    if (name) names.push(name.slice(0, 140));
  }
  return names.length >= 3 ? names : null;
}

/** How many sections of `names` the text has written, counting up to the last one it has a heading for. */
export function sectionsWritten(text, names) {
  const heads = String(text || '').split('\n').filter(l => /^##\s+\S/.test(l.trim())).map(l => normName(l.trim().replace(/^##\s+/, '')));
  let last = -1;
  names.forEach((n, i) => {
    const k = normName(n);
    if (k && heads.some(h => h === k || (k.length > 3 && (h.includes(k) || k.includes(h)) && h.length > 3))) last = i;
  });
  return last + 1;
}

/** The title and contents (everything before the first section), for the later parts' context. */
export function frontMatter(text) {
  const lines = String(text || '').split('\n');
  const i = lines.findIndex(l => /^#{1,3}\s*(?:table of )?contents\b/i.test(l.trim()));
  if (i < 0) return '';
  let j = i + 1;
  while (j < lines.length && !/^#{1,6}\s/.test(lines[j].trim())) j++;
  return lines.slice(0, j).join('\n').trim();
}
