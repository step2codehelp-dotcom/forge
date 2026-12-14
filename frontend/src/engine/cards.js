// Agent mode's interactive cards, drawn with the A2UI renderer (engine/a2ui.js). The model writes a small JSON
// block; Forge checks it and builds the A2UI surface itself, so the cards look and behave the same with any model.
//   ```brief    a few questions before writing a document or slides (also invoices, resumes, letters)
//   ```choices  options to pick one from ("Use this" sends the pick as the next message)
//   ```quiz     multiple-choice questions checked in the chat, or flashcards to flip
//   ```plan     a trip or day plan, with a Google Maps link for every stop
// Buttons that only change the card (check a quiz, flip a card) stay in the chat; the rest send a message.

import { normForm, toA2ui as formA2ui } from './gforms.js';
import { mapsSearch } from './liveapps.js';

export const KINDS = ['brief', 'choices', 'quiz', 'plan'];
/** Is this a button that needs the card's required answers first? Only "Write it" does. */
export const needsAnswers = name => name === 'brief_submit';
const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const clean = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = v => (Array.isArray(v) ? v : []);

function parseJson(s) {
  try { return JSON.parse(s); } catch { /* a stray comma before } or ] */ }
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
}
const BLOCK = /```[ \t]*(brief|choices|quiz|plan)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g;

/** The first card in an answer: {kind, spec}, or null. */
export function parseCard(text) {
  for (const m of String(text || '').matchAll(BLOCK)) {
    const spec = NORM[m[1]](parseJson(m[2]));
    if (spec) return { kind: m[1], spec: spec };
  }
  return null;
}
export const writesCard = text => /```[ \t]*(brief|choices|quiz|plan)\b/.test(String(text || ''));
/** The answer without its card block (also one still being written). */
export function visibleText(text) {
  return String(text || '').replace(BLOCK, '').replace(/```[ \t]*(brief|choices|quiz|plan)\b[\s\S]*$/, '').replace(/\n{3,}/g, '\n\n').trim();
}

// ---- Checking what the model wrote
function normBrief(o) {
  const f = normForm(o);
  if (!f) return null;
  f.questions = f.questions.slice(0, 8);
  if (!o.title) f.title = 'A few details first';
  return f;
}
function normChoices(o) {
  if (!o || typeof o !== 'object') return null;
  const options = list(o.options || o.choices).map(x => (typeof x === 'string' ? { title: clean(x, 160) } : x && typeof x === 'object'
    ? { title: clean(x.title || x.name || x.label, 160), detail: clean(x.detail || x.description || x.why, 400) } : null))
    .filter(x => x && x.title).slice(0, 6);
  if (options.length < 2) return null;
  options.forEach(x => { if (!x.detail) delete x.detail; });
  return { question: clean(o.question || o.title, 200) || 'Pick one', options: options };
}
// The right answer as an index: the option's text (asked for), a letter, or a 0-based number.
function answerIndex(a, options) {
  if (typeof a === 'number') return a >= 0 && a < options.length ? Math.floor(a) : -1;
  const s = clean(a, 300);
  const exact = options.findIndex(o => o.toLowerCase() === s.toLowerCase());
  if (exact >= 0) return exact;
  const letter = /^\(?([A-Fa-f])[).:]?(\s|$)/.exec(s);
  if (letter) { const i = letter[1].toUpperCase().charCodeAt(0) - 65; if (i < options.length) return i; }
  const starts = options.findIndex(o => s && o.toLowerCase().startsWith(s.toLowerCase()));
  return starts;
}
function normQuiz(o) {
  if (!o || typeof o !== 'object') return null;
  const title = clean(o.title, 160) || 'Quiz';
  const cards = list(o.cards || o.flashcards).map(c => c && typeof c === 'object' ? { front: clean(c.front || c.term || c.question, 300), back: clean(c.back || c.definition || c.answer, 600) } : null)
    .filter(c => c && c.front && c.back).slice(0, 30);
  if (cards.length) return { title: title, cards: cards };
  const questions = [];
  for (const q of list(o.questions).slice(0, 25)) {
    if (!q || typeof q !== 'object') continue;
    const options = [...new Set(list(q.options || q.choices).map(x => clean(x && typeof x === 'object' ? x.text || x.value : x, 200)).filter(Boolean))].slice(0, 6);
    const answer = answerIndex(q.answer != null ? q.answer : q.correct, options);
    const question = clean(q.question || q.q || q.title, 400);
    if (!question || options.length < 2 || answer < 0) continue;   // a question with no clear right answer is left out
    const out = { question: question, options: options, answer: answer };
    const why = clean(q.explain || q.explanation || q.why, 500);
    if (why) out.explain = why;
    questions.push(out);
  }
  return questions.length ? { title: title, questions: questions } : null;
}
function normPlan(o) {
  if (!o || typeof o !== 'object') return null;
  const days = list(o.days).slice(0, 14).map((d, i) => {
    if (!d || typeof d !== 'object') return null;
    const stops = list(d.stops || d.items || d.places).slice(0, 12).map(s => (s && typeof s === 'object' ? {
      time: clean(s.time, 30), name: clean(s.name || s.place || s.title, 160), where: clean(s.where || s.area || s.address, 160),
      note: clean(s.note || s.detail || s.why, 300), cost: clean(s.cost, 60) } : typeof s === 'string' ? { name: clean(s, 160) } : null))
      .filter(s => s && s.name).map(s => { for (const k of Object.keys(s)) if (!s[k]) delete s[k]; return s; });
    return stops.length ? { title: clean(d.title || d.name, 120) || 'Day ' + (i + 1), stops: stops } : null;
  }).filter(Boolean);
  if (!days.length) return null;
  const out = { title: clean(o.title, 160) || 'Plan', place: clean(o.place || o.city || o.destination, 120), days: days };
  const tips = list(o.tips).map(t => clean(t, 300)).filter(Boolean).slice(0, 8);
  if (tips.length) out.tips = tips;
  const total = clean(o.total || o.budget, 120);
  if (total) out.total = total;
  if (!out.place) delete out.place;
  return out;
}
const NORM = { brief: normBrief, choices: normChoices, quiz: normQuiz, plan: normPlan };
export const normCard = (kind, o) => (NORM[kind] ? NORM[kind](o) : null);

// ---- Drawing (A2UI v1.0 messages; engine/a2ui.js checkMessages + applyMessages(…, 'forge') make them a card)
function surface(sid, comps, data) {
  return [{ version: '1.0', createSurface: { surfaceId: sid, catalogId: CATALOG, components: comps, dataModel: data || {} } }];
}
const btn = (id, label, event, context, primary) => [
  { id: id, component: 'Button', child: id + '_t', variant: primary ? 'primary' : undefined, action: { event: Object.assign({ name: event }, context ? { context: context } : {}) } },
  { id: id + '_t', component: 'Text', text: label }];

/** The brief: the questions as a form, with "Write it" and "Skip, just write it". */
export function briefA2ui(form, answers, sent) {
  const msgs = formA2ui(form, 'brief'), cs = msgs[0].createSurface;
  const body = cs.components.find(c => c.id === 'body');
  if (sent) cs.components.push({ id: 'acts', component: 'Text', variant: 'caption', text: 'Sent: it\'s written with these details.' });
  else cs.components.push(...btn('go', 'Write it', 'brief_submit', { answers: { path: '/answers' } }, true), ...btn('skip', 'Skip, just write it', 'brief_skip'),
    { id: 'acts', component: 'Row', children: ['go', 'skip'] });
  body.children.push('acts');
  if (answers) cs.dataModel = { answers: answers };
  return msgs;
}
/** The brief's answers as the next message: what the person said, question by question. */
export function briefMessage(form, answers) {
  const a = answers || {}, lines = [];
  form.questions.forEach((q, i) => {
    let v = a['q' + i];
    if (Array.isArray(v)) v = v.join(', ');
    v = clean(v == null ? '' : v, 600);
    if (v) lines.push('- ' + q.title + ': ' + v);
  });
  return (lines.length ? 'Here are the details:\n' + lines.join('\n') : 'No particular details: use sensible choices.') + '\n\nNow write it.';
}

/** Options to pick from: one card each with "Use this". */
export function choicesA2ui(spec) {
  const comps = [{ id: 'root', component: 'Column', children: ['q'].concat(spec.options.map((_, i) => 'o' + i)) }, { id: 'q', component: 'Text', text: spec.question, variant: 'h4' }];
  spec.options.forEach((o, i) => {
    const kids = ['o' + i + 'h'].concat(o.detail ? ['o' + i + 'd'] : [], ['o' + i + 'b']);
    comps.push({ id: 'o' + i, component: 'Card', child: 'o' + i + 'c' }, { id: 'o' + i + 'c', component: 'Column', children: kids },
      { id: 'o' + i + 'h', component: 'Text', text: o.title, variant: 'h5' }, ...btn('o' + i + 'b', 'Use this', 'pick', { option: i }));
    if (o.detail) comps.push({ id: 'o' + i + 'd', component: 'Text', text: o.detail, variant: 'caption' });
  });
  return surface('choices', comps);
}
export const pickMessage = (spec, i) => 'I pick option ' + (i + 1) + ': ' + spec.options[i].title + '. Go with it.';

/** A quiz's score from the picked answers ({q0: 'option text', …}). */
export function scoreQuiz(spec, answers) {
  const a = answers || {};
  const results = spec.questions.map((q, i) => {
    const v = Array.isArray(a['q' + i]) ? a['q' + i][0] : a['q' + i];   // A2UI keeps a pick as a one-item list
    const picked = q.options.indexOf(String(v == null ? '' : v));
    return { picked: picked, ok: picked === q.answer };
  });
  return { right: results.filter(r => r.ok).length, total: results.length, results: results };
}
/** A quiz (checked or not) or flashcards (some flipped). st: {answers, checked, flipped: {i: true}}. */
export function quizA2ui(spec, st) {
  const s = st || {}, comps = [], kids = ['t'];
  comps.push({ id: 't', component: 'Text', text: spec.title, variant: 'h3' });
  if (spec.cards) {
    comps.push({ id: 'hint', component: 'Text', text: plural(spec.cards.length, 'card') + '. Think of the answer, then flip.', variant: 'caption' });
    kids.push('hint');
    spec.cards.forEach((c, i) => {
      const open = s.flipped && s.flipped[i], inner = ['c' + i + 'f'].concat(open ? ['c' + i + 'k'] : ['c' + i + 'b']);
      comps.push({ id: 'c' + i, component: 'Card', child: 'c' + i + 'x' }, { id: 'c' + i + 'x', component: 'Column', children: inner },
        { id: 'c' + i + 'f', component: 'Text', text: (i + 1) + '. ' + c.front, variant: 'h5' });
      if (open) comps.push({ id: 'c' + i + 'k', component: 'Text', text: c.back });
      else comps.push(...btn('c' + i + 'b', 'Show the answer', 'flip', { card: i }));
      kids.push('c' + i);
    });
    if (spec.cards.some((_, i) => !(s.flipped && s.flipped[i]))) { comps.push(...btn('all', 'Show all answers', 'flip_all')); kids.push('all'); }
  } else {
    const score = s.checked ? scoreQuiz(spec, s.answers) : null;
    if (score) { comps.push({ id: 'score', component: 'Text', text: 'You got ' + score.right + ' of ' + score.total + ' right.', variant: 'h4' }); kids.push('score'); }
    spec.questions.forEach((q, i) => {
      const inner = ['q' + i + 't', 'q' + i];
      comps.push({ id: 'q' + i + 'c', component: 'Card', child: 'q' + i + 'x' },
        { id: 'q' + i + 't', component: 'Text', text: (i + 1) + '. ' + q.question, variant: 'h5' },
        { id: 'q' + i, component: 'ChoicePicker', variant: 'mutuallyExclusive', value: { path: '/answers/q' + i }, options: q.options.map(o => ({ label: o, value: o })) });
      if (score) {
        const r = score.results[i];
        comps.push({ id: 'q' + i + 'r', component: 'Text', variant: 'caption',
          text: (r.ok ? '✓ Right.' : r.picked < 0 ? '– Not answered. The answer: ' + q.options[q.answer] + '.' : '✗ The answer: ' + q.options[q.answer] + '.') + (q.explain ? ' ' + q.explain : '') });
        inner.push('q' + i + 'r');
      }
      comps.push({ id: 'q' + i + 'x', component: 'Column', children: inner });
      kids.push('q' + i + 'c');
    });
    if (!score) comps.push(...btn('check', 'Check my answers', 'quiz_check', null, true));
    else comps.push(...btn('again', 'Try again', 'quiz_again'), ...(score.right < score.total ? btn('more', 'Practise what I missed', 'quiz_more', null, true) : btn('more', 'Harder questions', 'quiz_more', null, true)));
    comps.push({ id: 'acts', component: 'Row', children: score ? ['more', 'again'] : ['check'] });
    kids.push('acts');
  }
  comps.unshift({ id: 'root', component: 'Column', children: kids });
  return surface('quiz', comps, { answers: (s.answers) || {} });
}
/** What "Practise what I missed" (or "Harder questions") sends. */
export function quizMoreMessage(spec, answers) {
  const sc = scoreQuiz(spec, answers), missed = spec.questions.filter((q, i) => !sc.results[i].ok);
  return missed.length ? 'Quiz me again on what I got wrong:\n' + missed.map(q => '- ' + q.question + ' (answer: ' + q.options[q.answer] + ')').join('\n') + '\n\nAsk new questions about the same ideas.'
    : 'I got them all right. Quiz me again on "' + spec.title + '" with harder questions.';
}

/** A trip or day plan: a card per day, a Google Maps link for every stop. */
export function planA2ui(spec) {
  const comps = [{ id: 't', component: 'Text', text: spec.title, variant: 'h3' }], kids = ['t'];
  if (spec.place) { comps.push({ id: 'p', component: 'Text', text: spec.place, variant: 'caption' }); kids.push('p'); }
  spec.days.forEach((d, i) => {
    const inner = ['d' + i + 't'];
    comps.push({ id: 'd' + i, component: 'Card', child: 'd' + i + 'x' }, { id: 'd' + i + 't', component: 'Text', text: d.title, variant: 'h4' });
    d.stops.forEach((st, j) => {
      const id = 'd' + i + 's' + j, words = [st.time, st.name].filter(Boolean).join(' · ');
      comps.push({ id: id, component: 'Column', children: [id + 'n'].concat(st.note || st.cost ? [id + 'd'] : [], [id + 'm']) },
        { id: id + 'n', component: 'Text', text: words, variant: 'h5' },
        { id: id + 'm', component: 'Button', child: id + 'mt', variant: 'borderless', action: { functionCall: { call: 'openUrl', args: { url: mapsSearch([st.name, st.where || spec.place].filter(Boolean).join(', ')) } } } },
        { id: id + 'mt', component: 'Text', text: 'Map' });
      if (st.note || st.cost) comps.push({ id: id + 'd', component: 'Text', variant: 'caption', text: [st.note, costText(st.cost)].filter(Boolean).join(' · ') });
      inner.push(id);
    });
    comps.push({ id: 'd' + i + 'x', component: 'Column', children: inner });
    kids.push('d' + i);
  });
  const foot = [spec.total ? 'Rough total: ' + spec.total + '.' : '', 'Costs and times are the model\'s estimates: check them before you go.'].concat(spec.tips || []).filter(Boolean);
  comps.push({ id: 'f', component: 'Text', variant: 'caption', text: foot.join(' ') }, ...btn('doc', 'Make it a document', 'plan_doc'));
  kids.push('f', 'doc');
  comps.unshift({ id: 'root', component: 'Column', children: kids });
  return surface('plan', comps);
}

/** The A2UI messages for a card in its current state. */
export function cardA2ui(card) {
  if (card.kind === 'brief') return briefA2ui(card.spec, card.st && card.st.answers, card.st && card.st.sent);
  if (card.kind === 'choices') return choicesA2ui(card.spec);
  if (card.kind === 'quiz') return quizA2ui(card.spec, card.st);
  return planA2ui(card.spec);
}
// "₹200" → "About ₹200"; nothing to pay → "Free".
function costText(c) {
  if (!c) return '';
  const v = c.replace(/^(about|approx\.?|around|~)\s*/i, '');
  return /^(free|no (?:entry )?(?:fee|charge)|(?:₹|rs\.?|\$|€|£)?\s*0(?:\.0+)?)$/i.test(v) ? 'Free' : 'About ' + v;
}
function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
