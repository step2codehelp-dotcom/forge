// Agent mode's forms: the model writes a form as one ```form block of JSON, Forge reads it, shows a preview
// (drawn with the A2UI renderer, so it can be tried in the chat), and turns it into a Google Form: with the
// Forms API after Google sign-in (google.js), or as an Apps Script the person pastes into script.google.com.
//
// The format the model writes:
//   {"title": "...", "description": "...", "questions": [
//     {"title": "Full name", "type": "short", "required": true, "help": "..."},
//     {"title": "Pick one", "type": "choice", "options": ["A", "B"]}, ...]}
// Types: short, paragraph, choice, checkboxes, dropdown, scale (low 0|1, high 2-10, lowLabel, highLabel), date, time.

export const TYPES = ['short', 'paragraph', 'choice', 'checkboxes', 'dropdown', 'scale', 'date', 'time'];
export const MAX_QUESTIONS = 60;
const MAX_OPTIONS = 30;
const ALIASES = {
  short: 'short', text: 'short', short_answer: 'short', short_text: 'short', shorttext: 'short', string: 'short', email: 'short',
  phone: 'short', number: 'short', name: 'short', url: 'short',
  paragraph: 'paragraph', long: 'paragraph', long_text: 'paragraph', longtext: 'paragraph', long_answer: 'paragraph', textarea: 'paragraph', paragraph_text: 'paragraph',
  choice: 'choice', radio: 'choice', multiple_choice: 'choice', multiplechoice: 'choice', mcq: 'choice', single: 'choice', single_choice: 'choice', yes_no: 'choice',
  checkbox: 'checkboxes', checkboxes: 'checkboxes', multi: 'checkboxes', multiple: 'checkboxes', multi_select: 'checkboxes', multiselect: 'checkboxes', multiple_select: 'checkboxes',
  dropdown: 'dropdown', drop_down: 'dropdown', select: 'dropdown', list: 'dropdown',
  scale: 'scale', linear_scale: 'scale', rating: 'scale', range: 'scale',
  date: 'date', birthday: 'date', time: 'time'
};
const CHOICES = ['choice', 'checkboxes', 'dropdown'];

const clean = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanLong = (v, max) => (typeof v === 'string' ? v.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');

function normQuestion(q) {
  if (typeof q === 'string') q = { title: q };
  if (!q || typeof q !== 'object') return null;
  const title = clean(q.title || q.question || q.label || q.text || q.name, 300);
  if (!title) return null;
  const key = String(q.type || q.kind || '').toLowerCase().replace(/[\s/-]+/g, '_');
  const raw = Array.isArray(q.options) ? q.options : Array.isArray(q.choices) ? q.choices : [];
  const seen = new Set(), options = [];
  for (const o of raw) {
    const v = clean(o && typeof o === 'object' ? o.value || o.label : o, 200);
    if (v && !seen.has(v.toLowerCase()) && options.length < MAX_OPTIONS) { seen.add(v.toLowerCase()); options.push(v); }
  }
  let type = ALIASES[key] || (options.length ? 'choice' : 'short');
  if (key === 'yes_no' && !options.length) options.push('Yes', 'No');
  if (CHOICES.includes(type) && !options.length) type = 'short';
  const out = { title: title, type: type, required: q.required === true || q.required === 'true' };
  const help = clean(q.help || q.description || q.hint, 500);
  if (help) out.help = help;
  if (CHOICES.includes(type)) out.options = options;
  if (type === 'scale') {
    out.low = +q.low === 0 || +q.min === 0 ? 0 : 1;
    const high = Math.round(+(q.high != null ? q.high : q.max));
    out.high = high >= 2 && high <= 10 ? high : 5;
    const lo = clean(q.lowLabel || q.low_label || q.minLabel, 100), hi = clean(q.highLabel || q.high_label || q.maxLabel, 100);
    if (lo) out.lowLabel = lo;
    if (hi) out.highLabel = hi;
  }
  return out;
}

/** A form from parsed JSON, cleaned and capped; null when it has no questions. */
export function normForm(o) {
  if (!o || typeof o !== 'object') return null;
  const qs = Array.isArray(o.questions) ? o.questions : Array.isArray(o.items) ? o.items : Array.isArray(o.fields) ? o.fields : null;
  if (!qs) return null;
  const questions = qs.slice(0, MAX_QUESTIONS).map(normQuestion).filter(Boolean);
  if (!questions.length) return null;
  const form = { title: clean(o.title || o.name, 200) || 'Untitled form', questions: questions };
  const d = cleanLong(o.description || o.intro, 1500);
  if (d) form.description = d;
  return form;
}

function parseJson(s) {
  try { return JSON.parse(s); } catch { /* models sometimes leave a comma before } or ] */ }
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
}
const BLOCK = /```[ \t]*(form|json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g;

/** The form in an answer: its ```form block (or a ```json block with questions); null when there is none. */
export function parseForm(text) {
  const t = String(text || '');
  let fallback = null;
  for (const m of t.matchAll(BLOCK)) {
    if (m[1] === 'form') { const f = normForm(parseJson(m[2])); if (f) return f; }
    else if (!fallback && /"questions"\s*:/.test(m[2])) fallback = normForm(parseJson(m[2]));
  }
  return fallback;
}
/** The answer without its form block (also one still being written), for showing above the form card. */
export function visibleText(text) {
  return String(text || '')
    .replace(BLOCK, (all, lang, body) => (lang === 'form' || /"questions"\s*:/.test(body) ? '' : all))
    .replace(/```[ \t]*form[\s\S]*$/, '')
    .replace(/\n{3,}/g, '\n\n').trim();
}
export const writesForm = text => /```[ \t]*form\b/.test(String(text || ''));

// ---- The preview: the form as an A2UI surface (engine/a2ui.js draws it; answers stay in the chat).
export function toA2ui(form, sid) {
  const id = sid || 'form', comps = [], kids = [];
  const add = c => { comps.push(c); return c.id; };
  kids.push(add({ id: 'title', component: 'Text', text: form.title, variant: 'h3' }));
  if (form.description) kids.push(add({ id: 'desc', component: 'Text', text: form.description, variant: 'caption' }));
  form.questions.forEach((q, i) => {
    const path = '/answers/q' + i, base = { id: 'q' + i, label: q.title, value: { path: path } };
    if (q.required) base.checks = [{ call: 'required' }];
    let c;
    if (q.type === 'paragraph') c = Object.assign(base, { component: 'TextField', variant: 'longText' });
    else if (CHOICES.includes(q.type)) c = Object.assign(base, { component: 'ChoicePicker', variant: q.type === 'checkboxes' ? 'multipleSelection' : 'mutuallyExclusive',
      options: q.options.map(v => ({ label: v, value: v })) });
    else if (q.type === 'scale') c = Object.assign(base, { component: 'Slider', min: q.low, max: q.high,
      label: q.title + (q.lowLabel || q.highLabel ? ' (' + q.low + (q.lowLabel ? ' = ' + q.lowLabel : '') + ', ' + q.high + (q.highLabel ? ' = ' + q.highLabel : '') + ')' : '') });
    else if (q.type === 'date') c = Object.assign(base, { component: 'DateTimeInput', enableDate: true });
    else if (q.type === 'time') c = Object.assign(base, { component: 'DateTimeInput', enableDate: false, enableTime: true });
    else c = Object.assign(base, { component: 'TextField' });
    if (q.help) { const box = 'qb' + i; add({ id: 'qh' + i, component: 'Text', text: q.help, variant: 'caption' }); add(c); kids.push(add({ id: box, component: 'Column', children: [c.id, 'qh' + i] })); }
    else kids.push(add(c));
  });
  comps.unshift({ id: 'root', component: 'Card', child: 'body' }, { id: 'body', component: 'Column', children: kids });
  return [{ version: '1.0', createSurface: { surfaceId: id, catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json', components: comps, dataModel: { answers: {} } } }];
}

// ---- Google Forms API (forms.create takes only the title; the questions go in one batchUpdate).
function questionOf(q) {
  if (q.type === 'paragraph') return { textQuestion: { paragraph: true } };
  if (CHOICES.includes(q.type)) return { choiceQuestion: { type: { choice: 'RADIO', checkboxes: 'CHECKBOX', dropdown: 'DROP_DOWN' }[q.type], options: q.options.map(v => ({ value: v })) } };
  if (q.type === 'scale') return { scaleQuestion: Object.assign({ low: q.low, high: q.high }, q.lowLabel ? { lowLabel: q.lowLabel } : {}, q.highLabel ? { highLabel: q.highLabel } : {}) };
  if (q.type === 'date') return { dateQuestion: { includeYear: true, includeTime: false } };
  if (q.type === 'time') return { timeQuestion: { duration: false } };
  return { textQuestion: { paragraph: false } };
}
export function createBody(form) { return { info: { title: form.title, documentTitle: form.title } }; }
export function batchRequests(form) {
  const out = [];
  if (form.description) out.push({ updateFormInfo: { info: { description: form.description }, updateMask: 'description' } });
  form.questions.forEach((q, i) => {
    const item = { title: q.title, questionItem: { question: Object.assign({ required: !!q.required }, questionOf(q)) } };
    if (q.help) item.description = q.help;
    out.push({ createItem: { item: item, location: { index: i } } });
  });
  return out;
}

// ---- The no-setup way: an Apps Script that makes the same form in the person's own account.
export function appsScript(form) {
  const s = v => JSON.stringify(String(v));
  const lines = ['// Makes the form "' + form.title.replace(/[\r\n]/g, ' ') + '" in your Google account.',
    '// Paste this into a new project at script.google.com, press Run, allow access, then open the link in the log.',
    'function makeForm() {',
    '  var form = FormApp.create(' + s(form.title) + ');'];
  if (form.description) lines.push('  form.setDescription(' + s(form.description) + ');');
  for (const q of form.questions) {
    const add = { short: 'addTextItem', paragraph: 'addParagraphTextItem', choice: 'addMultipleChoiceItem', checkboxes: 'addCheckboxItem',
      dropdown: 'addListItem', scale: 'addScaleItem', date: 'addDateItem', time: 'addTimeItem' }[q.type];
    let line = '  form.' + add + '().setTitle(' + s(q.title) + ')';
    if (q.help) line += '.setHelpText(' + s(q.help) + ')';
    if (q.options) line += '.setChoiceValues([' + q.options.map(s).join(', ') + '])';
    if (q.type === 'scale') line += '.setBounds(' + q.low + ', ' + q.high + ')' + (q.lowLabel || q.highLabel ? '.setLabels(' + s(q.lowLabel || '') + ', ' + s(q.highLabel || '') + ')' : '');
    if (q.required) line += '.setRequired(true)';
    lines.push(line + ';');
  }
  lines.push('  try { form.setPublished(true); } catch (e) { /* older forms are always published */ }',
    '  Logger.log(\'Share this link: \' + form.getPublishedUrl());',
    '  Logger.log(\'Edit the form: \' + form.getEditUrl());',
    '}', '');
  return lines.join('\n');
}

/** The form as plain text (for Copy). */
export function asText(form) {
  const out = ['# ' + form.title];
  if (form.description) out.push('', form.description);
  form.questions.forEach((q, i) => {
    out.push('', (i + 1) + '. ' + q.title + (q.required ? ' *' : '') + ' (' + q.type + ')');
    if (q.help) out.push('   ' + q.help);
    if (q.options) q.options.forEach(o => out.push('   - ' + o));
    if (q.type === 'scale') out.push('   ' + q.low + ' (' + (q.lowLabel || '') + ') to ' + q.high + ' (' + (q.highLabel || '') + ')');
  });
  return out.join('\n');
}
