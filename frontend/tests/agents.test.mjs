// Agent Manager: what each project is doing, and comments pinned on screenshots of the preview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { taskState, groupTasks } from '../src/engine/agents.js';
import { elementAt, placeOf, describePin, pinsPrompt, nearestText } from '../src/engine/shots.js';

const user = text => ({ id: 'u' + text.length, role: 'user', text });
const chat = (messages, extra) => Object.assign({ id: 'c', title: 'Todo app', mode: 'code', messages, updated: 1000 }, extra || {});

test('a chat with no work has no task; a running one is working with its current step', () => {
  assert.equal(taskState(chat([])), null);
  assert.deepEqual(taskState(chat([user('hi')]), true), { state: 'working', text: 'Starting', prog: null });
  const ai = { role: 'ai', steps: [{ label: 'Making a plan', status: 'done' }, { label: 'Writing app.js', detail: '18 lines', status: 'running' }] };
  const t = taskState(chat([user('build'), ai]), true);
  assert.equal(t.state, 'working');
  assert.equal(t.text, 'Writing app.js · 18 lines');
});

test('a build shows its progress; a plan waiting for approval needs the person', () => {
  const run = { status: 'running', current: 1, steps: [{ title: 'Page', status: 'done' }, { title: 'Storage', status: 'running' }, { title: 'README', status: 'todo' }] };
  const t = taskState(chat([user('x'), { role: 'ai', kind: 'run', run, steps: [] }]), true);
  assert.deepEqual(t.prog, { done: 1, total: 3, title: 'Storage' });
  const plan = taskState(chat([user('x'), { role: 'ai', kind: 'run', run: { status: 'planning', steps: [{ title: 'a' }, { title: 'b' }] }, steps: [] }]), false);
  assert.equal(plan.state, 'needs');
  assert.equal(plan.why, 'plan');
  assert.match(plan.text, /2 steps/);
  assert.equal(plan.prog, null);
});

test('paused, failed, guardrail and stopped work', () => {
  const paused = taskState(chat([{ role: 'ai', paused: { code: 'quota', message: '**Quota** used up.\nMore text' } }]), false);
  assert.deepEqual([paused.state, paused.why, paused.text], ['needs', 'paused', 'Paused: Quota used up.']);
  const failed = taskState(chat([{ role: 'ai', kind: 'run', run: { status: 'failed', current: 0, steps: [{ title: 'a', status: 'failed' }], paused: { message: 'Network down' } } }]), false);
  assert.deepEqual([failed.state, failed.why], ['needs', 'error']);
  assert.match(failed.text, /Network down/);
  const guard = taskState(chat([{ role: 'ai', paused: { code: 'guardrail', message: 'Not allowed here' } }]), false);
  assert.equal(guard.state, 'stopped');   // Continue would only be stopped again
  assert.match(guard.text, /guardrails/);
  const stopped = taskState(chat([{ role: 'ai', note: 'Stopped. The files so far are kept.' }]), false);
  assert.equal(stopped.state, 'stopped');
});

test('a finished task says its first line of prose, not a file block or code', () => {
  const text = '<<<FILE path="frontend/app.js">>>\nconst a = 1;\n<<<END>>>\n```js\nlet b;\n```\n**Added** a [reset](#x) button.\nMore.';
  const t = taskState(chat([{ role: 'ai', kind: 'edit', text }]), false);
  assert.deepEqual([t.state, t.text], ['done', 'Added a reset button.']);
  const sum = taskState(chat([{ role: 'ai', kind: 'run', summary: 'Built in 2 steps.', text: 'plan', run: { status: 'done', current: 2, steps: [{ title: 'a', status: 'done' }, { title: 'b', status: 'done' }] } }]), false);
  assert.equal(sum.text, 'Built in 2 steps.');
  assert.deepEqual(sum.prog, { done: 2, total: 2, title: 'b' });
});

test('groups: waiting for you and working always; finished only recently; old waits and view-only chats left out', () => {
  const now = 10 * 24 * 3600e3;
  const plan = { role: 'ai', kind: 'run', run: { status: 'planning', steps: [{ title: 'a' }] } };
  const chats = [
    chat([user('a')], { id: 'w', running: {} }),
    chat([plan], { id: 'n1', updated: now - 1000 }),
    chat([plan], { id: 'n2', updated: now - 2000 }),
    chat([plan], { id: 'old', updated: now - 9 * 24 * 3600e3 }),
    chat([{ role: 'ai', text: 'Done.' }], { id: 'd1', updated: now - 60e3 }),
    chat([{ role: 'ai', text: 'Done.' }], { id: 'd0', updated: now - 2 * 24 * 3600e3 }),
    chat([{ role: 'ai', text: 'Done.' }], { id: 'ro', readOnly: true, updated: now }),
    chat([], { id: 'empty' })
  ];
  const g = groupTasks(chats, { now });
  assert.deepEqual(g.working.map(x => x.chat.id), ['w']);
  assert.deepEqual(g.needs.map(x => x.chat.id), ['n1', 'n2']);
  assert.deepEqual(g.recent.map(x => x.chat.id), ['d1']);
});

// [x, y, width, height, name, text] in page pixels, as the preview reports them
const MAP = [
  [0, 0, 600, 800, 'main', ''],
  [40, 40, 520, 40, 'h1', 'Tasks'],
  [40, 200, 100, 40, 'button', 'Add task'],
  [40, 300, 520, 70, 'li', 'Buy milk'],
  [140, 314, 80, 40, 'button.del', 'Delete']
];
const SHOT = { width: 600, height: 800, map: MAP };

test('a click finds the smallest element under it, a button over its list item', () => {
  assert.equal(elementAt(MAP, 150, 320)[4], 'button.del');
  assert.equal(elementAt(MAP, 60, 320)[4], 'li');
  assert.equal(elementAt(MAP, 300, 600)[4], 'main');
  assert.equal(elementAt(MAP, 700, 900), null);
  assert.equal(placeOf(10, 10, 600, 800), 'near the top left');
  assert.equal(placeOf(300, 400, 600, 800), 'in the middle');
  assert.equal(placeOf(580, 790, 600, 800), 'near the bottom right');
});

test('pins in words: the element, or the nearest named one for a click on empty space', () => {
  assert.equal(describePin({ x: 150, y: 330 }, SHOT), 'On button.del "Delete", near the middle left of the page');
  assert.equal(describePin({ x: 90, y: 250 }, SHOT), 'Next to button "Add task" (inside main), near the top left of the page');
  assert.equal(describePin({ x: 300, y: 700 }, SHOT), 'On main, near the bottom of the page');
  assert.equal(describePin({ x: 900, y: 900 }, { width: 1000, height: 1000, map: MAP }), 'Near the bottom right of the page (900, 900 px)');
  assert.equal(nearestText(MAP, 90, 250, 64)[5], 'Add task');
  assert.equal(nearestText(MAP, 300, 700, 64), null);
});

test('the change request lists each comment with its element, and skips empty ones', () => {
  const text = pinsPrompt([{ x: 150, y: 330, text: 'Make it red\n and smaller' }, { x: 10, y: 10, text: '  ' }, { x: 60, y: 60, text: 'Bigger title' }], SHOT);
  assert.equal(text, 'Changes from my comments on a screenshot of the preview:\n' +
    '1. On button.del "Delete", near the middle left of the page: Make it red and smaller\n' +
    '2. On h1 "Tasks", near the top left of the page: Bigger title');
  assert.equal(pinsPrompt([{ x: 1, y: 1, text: '' }], SHOT), '');
});
