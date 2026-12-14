import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as CD from '../src/engine/cards.js';
import * as A2 from '../src/engine/a2ui.js';
import { askedFormat } from '../src/engine/request.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const block = (kind, o) => 'Lead.\n\n```' + kind + '\n' + JSON.stringify(o) + '\n```\n\nTail.';
// A card as the app makes it: Forge's own surface, checked and applied.
function draw(card) {
  const read = A2.checkMessages(CD.cardA2ui(card));
  assert.deepEqual(read.errors, []);
  const { state, errors } = A2.applyMessages(null, read.messages, 'forge');
  assert.deepEqual(errors, []);
  return { state: state, html: A2.renderAll(state, { mid: 'm1', esc: esc }) };
}
// The id of the button with this label (its own data-a2-c, not its label's).
const buttons = (html, label) => [...html.matchAll(/<button[^>]*data-act="a2-act" data-a2-c="([^"]+)"[^>]*><div[^>]*>([^<]*)</g)].filter(m => m[2] === label).map(m => m[1]);
const button = (html, label) => { const b = buttons(html, label); assert.ok(b.length, 'button ' + label); return b[0]; };

test('requests for a quiz, a plan or options are told apart', () => {
  const k = s => askedFormat(s).kind;
  assert.equal(k('Quiz me on photosynthesis'), 'quiz');
  assert.equal(k('flashcards for spanish verbs'), 'quiz');
  assert.equal(k('make a quiz worksheet as pdf'), 'document', 'a file is a document');
  assert.equal(k('Create a quiz form in Google Forms'), 'form');
  assert.equal(k('Plan a 3 day trip to Ooty'), 'plan');
  assert.equal(k('3 days in Jaipur with kids'), 'plan');
  assert.equal(k('write a business plan for my cafe'), null);
  assert.equal(k('suggest 5 names for my bakery'), 'choices');
  assert.equal(k('Make a pitch deck on EV'), 'slides');
  assert.equal(k('an invoice for web design work'), 'document');
});

test('every card kind is read from its block, cleaned, and hidden from the text', () => {
  const quiz = CD.parseCard(block('quiz', { title: 'Q', questions: [
    { question: 'Two plus two?', options: ['3', '4', '5'], answer: '4', explain: 'Count.' },
    { question: 'Letter answer', options: ['a', 'b'], answer: 'B' },
    { question: 'Index answer', options: ['x', 'y'], answer: 0 },
    { question: 'No right answer given', options: ['x', 'y'], answer: 'z' },
    { question: 'One option only', options: ['x'], answer: 'x' }] }));
  assert.equal(quiz.kind, 'quiz');
  assert.deepEqual(quiz.spec.questions.map(q => q.answer), [1, 1, 0], 'unclear questions are left out');
  const cards = CD.parseCard(block('quiz', { title: 'F', cards: [{ front: 'hola', back: 'hello' }, { front: '', back: 'x' }] })).spec;
  assert.deepEqual(cards.cards, [{ front: 'hola', back: 'hello' }]);
  const plan = CD.parseCard(block('plan', { title: 'Trip', city: 'Goa', days: [{ stops: [{ name: 'Fort Aguada', time: '9:00', cost: '₹50' }, { note: 'no name' }] }, { title: 'Empty', stops: [] }] })).spec;
  assert.deepEqual(plan, { title: 'Trip', place: 'Goa', days: [{ title: 'Day 1', stops: [{ time: '9:00', name: 'Fort Aguada', cost: '₹50' }] }] });
  const choices = CD.parseCard(block('choices', { question: 'Which?', options: ['One', { title: 'Two', detail: 'why' }] })).spec;
  assert.deepEqual(choices.options, [{ title: 'One' }, { title: 'Two', detail: 'why' }]);
  assert.equal(CD.parseCard(block('choices', { options: ['Only one'] })), null, 'one option is not a choice');
  assert.equal(CD.parseCard(block('brief', { questions: [{ title: 'Who?', type: 'radio', options: ['A', 'B'] }] })).spec.title, 'A few details first');
  assert.equal(CD.visibleText(block('plan', { title: 'x' })), 'Lead.\n\nTail.');
  assert.equal(CD.visibleText('Writing…\n\n```quiz\n{"title": "Hal'), 'Writing…');
  assert.ok(CD.writesCard('x ```choices\n{'));
});

test('a brief: required answers first, then its answers become the next message; once sent its buttons go', () => {
  const spec = CD.parseCard(block('brief', { title: 'Details', questions: [
    { title: 'Who is it for?', type: 'choice', options: ['Students', 'Managers'], required: true },
    { title: 'Tone', type: 'checkboxes', options: ['Formal', 'Friendly'] }, { title: 'Must cover', type: 'paragraph' }] })).spec;
  const card = { kind: 'brief', spec: spec, st: {} };
  const { state, html } = draw(card);
  const go = button(html, 'Write it');
  assert.ok(button(html, 'Skip, just write it'));
  assert.match(A2.actionFor(state, 'brief', go, '').error, /Who is it for\?/);
  const skip = button(html, 'Skip, just write it');
  assert.equal(A2.actionFor(state, 'brief', skip, '', { noChecks: !CD.needsAnswers('brief_skip') }).action.name, 'brief_skip', 'skipping needs no answers');
  assert.ok(CD.needsAnswers('brief_submit'));
  A2.toggleChoice(state, 'brief', '/answers/q0', 'Students', true);
  A2.toggleChoice(state, 'brief', '/answers/q1', 'Formal', false);
  A2.toggleChoice(state, 'brief', '/answers/q1', 'Friendly', false);
  const r = A2.actionFor(state, 'brief', go, '');
  assert.equal(r.action.name, 'brief_submit');
  assert.deepEqual(r.action.context.answers, { q0: ['Students'], q1: ['Formal', 'Friendly'] }, 'A2UI keeps picks as lists');
  assert.equal(CD.briefMessage(spec, r.action.context.answers), 'Here are the details:\n- Who is it for?: Students\n- Tone: Formal, Friendly\n\nNow write it.');
  assert.equal(CD.briefMessage(spec, {}), 'No particular details: use sensible choices.\n\nNow write it.');
  const sent = draw({ kind: 'brief', spec: spec, st: { answers: r.action.context.answers, sent: true } }).html;
  assert.doesNotMatch(sent, /Write it/);
  assert.match(sent, /Sent: it&#39;s written|Sent: it's written/);
  assert.match(sent, /a2-chip on[^>]*>Students/, 'the answers stay');
});

test('options: one card each, and "Use this" says which', () => {
  const spec = CD.parseCard(block('choices', { question: 'Name?', options: [{ title: 'Crumb & Co.', detail: 'Warm' }, { title: 'Rise' }] })).spec;
  const { state, html } = draw({ kind: 'choices', spec: spec, st: {} });
  assert.equal((html.match(/a2-card/g) || []).length, 2);
  const ids = buttons(html, 'Use this');
  assert.equal(ids.length, 2);
  const r = A2.actionFor(state, 'choices', ids[1], '');
  assert.deepEqual([r.action.name, r.action.context.option], ['pick', 1]);
  assert.equal(CD.pickMessage(spec, 1), 'I pick option 2: Rise. Go with it.');
});

test('a quiz is checked in the chat: score, right answers and why; then practice on what was missed', () => {
  const spec = CD.parseCard(block('quiz', { title: 'Sums', questions: [
    { question: '2+2?', options: ['3', '4'], answer: '4', explain: 'Count them.' }, { question: '3+3?', options: ['6', '7'], answer: '6' },
    { question: '1+1?', options: ['2', '3'], answer: '2' }] })).spec;
  const before = draw({ kind: 'quiz', spec: spec, st: {} }).html;
  assert.ok(button(before, 'Check my answers'));
  assert.doesNotMatch(before, /Count them/, 'no answers before checking');
  const answers = { q0: ['4'], q1: '7' };
  assert.deepEqual(CD.scoreQuiz(spec, answers), { right: 1, total: 3, results: [{ picked: 1, ok: true }, { picked: 1, ok: false }, { picked: -1, ok: false }] });
  const after = draw({ kind: 'quiz', spec: spec, st: { answers: answers, checked: true } }).html;
  assert.match(after, /You got 1 of 3 right\./);
  assert.match(after, /✓ Right\. Count them\./);
  assert.match(after, /✗ The answer: 6\./);
  assert.match(after, /– Not answered\. The answer: 2\./);
  assert.ok(button(after, 'Practise what I missed'));
  assert.ok(button(after, 'Try again'));
  assert.equal(CD.quizMoreMessage(spec, answers), 'Quiz me again on what I got wrong:\n- 3+3? (answer: 6)\n- 1+1? (answer: 2)\n\nAsk new questions about the same ideas.');
  assert.match(CD.quizMoreMessage(spec, { q0: '4', q1: '6', q2: '2' }), /harder questions/);
});

test('flashcards flip one at a time or all at once', () => {
  const spec = { title: 'Verbs', cards: [{ front: 'hablar', back: 'to speak' }, { front: 'comer', back: 'to eat' }] };
  const closed = draw({ kind: 'quiz', spec: spec, st: {} });
  assert.doesNotMatch(closed.html, /to speak/);
  const flip = buttons(closed.html, 'Show the answer');
  assert.deepEqual(A2.actionFor(closed.state, 'quiz', flip[1], '').action.context, { card: 1 });
  const one = draw({ kind: 'quiz', spec: spec, st: { flipped: { 1: true } } }).html;
  assert.match(one, /to eat/);
  assert.doesNotMatch(one, /to speak/);
  assert.match(one, /Show all answers/);
  const all = draw({ kind: 'quiz', spec: spec, st: { flipped: { 0: true, 1: true } } }).html;
  assert.doesNotMatch(all, /Show all answers|Show the answer/, 'nothing left to flip');
});

test('a plan: a card a day, a trusted Google Maps link per stop, estimates marked as such', () => {
  const spec = CD.parseCard(block('plan', { title: 'Chennai', place: 'Chennai', days: [{ title: 'Day 1', stops: [
    { time: '8:00', name: 'Kapaleeshwarar Temple', where: 'Mylapore', note: 'Temple tank', cost: '₹0' }, { name: 'Marina Beach' }] }], total: '₹1,500', tips: ['Start early.'] })).spec;
  const { html } = draw({ kind: 'plan', spec: spec, st: {} });
  assert.match(html, /8:00 · Kapaleeshwarar Temple/);
  assert.match(html, /Temple tank · Free/, 'nothing to pay is "Free", not "About ₹0"');
  assert.match(html, /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Kapaleeshwarar%20Temple%2C%20Mylapore"/);
  assert.match(html, /query=Marina%20Beach%2C%20Chennai/);
  assert.doesNotMatch(html, /unchecked/, 'Forge made these links');
  assert.match(html, /Rough total: ₹1,500\. Costs and times are the model&#39;s estimates|Rough total: ₹1,500\. Costs and times are the model's estimates/);
  assert.ok(button(html, 'Make it a document'));
});
