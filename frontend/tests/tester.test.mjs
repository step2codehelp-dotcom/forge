// The tester: the checks a model writes, how Forge reads them, what goes back to the builder when one
// fails, and the runner that does them inside the preview. The runner itself is tried in a real browser
// (see the live checks); here it is checked to be self-contained and present in every preview.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStep, parseTests, stepText, outlineText, canTest, testerSystem, testerPrompt, screenCode, testFixPrompt, testSummary, MAX_TESTS, MAX_STEPS } from '../src/engine/tester.js';
import { forgeTest } from '../src/engine/runner.js';
import { buildPreview } from '../src/engine/preview.js';

test('steps are read the way models write them', () => {
  assert.deepEqual(parseStep('type "Exercise" = Bench press 3x10'), { op: 'type', target: 'Exercise', value: 'Bench press 3x10' });
  assert.deepEqual(parseStep('Type `Item` = "Milk".'), { op: 'type', target: 'Item', value: 'Milk' });
  assert.deepEqual(parseStep('type "Milk" into "Item"'), { op: 'type', target: 'Item', value: 'Milk' });
  assert.deepEqual(parseStep('fill in "Email" = a@b.co'), { op: 'type', target: 'Email', value: 'a@b.co' });
  assert.deepEqual(parseStep('select "Category" = Garden'), { op: 'select', target: 'Category', value: 'Garden' });
  assert.deepEqual(parseStep('click "Add task"'), { op: 'click', target: 'Add task' });
  assert.deepEqual(parseStep('Click on "Save" button'), { op: 'click', target: 'Save' });
  assert.deepEqual(parseStep('click "Delete" next to "Buy milk"'), { op: 'click', target: 'Delete', near: 'Buy milk' });
  assert.deepEqual(parseStep('click "Remove" in the row with "Buy milk".'), { op: 'click', target: 'Remove', near: 'Buy milk' });
  assert.deepEqual(parseStep('check "Buy milk"'), { op: 'check', target: 'Buy milk' });
  assert.deepEqual(parseStep('uncheck "Done" next to "Buy milk"'), { op: 'uncheck', target: 'Done', near: 'Buy milk' });
  assert.deepEqual(parseStep('press Enter'), { op: 'press', target: 'Enter' });
  assert.deepEqual(parseStep('enter'), { op: 'press', target: 'Enter' });
  assert.deepEqual(parseStep('see "2 tasks"'), { op: 'see', target: '2 tasks' });
  assert.deepEqual(parseStep('expect "Saved"'), { op: 'see', target: 'Saved' });
  assert.deepEqual(parseStep('not see "Buy milk"'), { op: 'notsee', target: 'Buy milk' });
  assert.deepEqual(parseStep("don't see \"Buy milk\""), { op: 'notsee', target: 'Buy milk' });
  assert.deepEqual(parseStep('wait 2s'), { op: 'wait', value: 2000 });
  // Not steps: a sentence, a type with nothing to type into, a click on nothing.
  for (const s of ['The app should work', 'type something', 'click', 'see', 'Make sure it saves']) assert.equal(parseStep(s), null, s);
});

test('a tester answer becomes checks, with limits', () => {
  const tests = parseTests([
    'Here are my checks:',
    '**TEST 1: Add a task**',
    '1. type "New task" = Water the plants',
    '2. click "Add"',
    '3. see "Water the plants"',
    '',
    '### Check 2 - Delete it',
    '* click "Delete" next to "Water the plants"',
    '* not see "Water the plants"',
    'TEST: Only waits',
    '- wait 500',
    'TEST: Nothing Forge can do',
    '- open the settings and feel happy',
    'TEST: Third',
    '- see "Tasks"',
    'TEST: Fourth',
    '- see "More"'
  ].join('\n'));
  assert.deepEqual(tests.map(t => t.name), ['Add a task', 'Delete it', 'Third']);
  assert.equal(tests.length, MAX_TESTS);
  assert.equal(tests[1].steps[0].near, 'Water the plants');
  const long = parseTests('TEST: Long\n' + Array.from({ length: 12 }, (_, i) => '- see "' + i + '"').join('\n'));
  assert.equal(long[0].steps.length, MAX_STEPS);
  assert.deepEqual(parseTests('The app looks fine, nothing to check.'), []);
  assert.equal(stepText({ op: 'click', target: 'Delete', near: 'Buy milk' }), 'click "Delete" next to "Buy milk"');
  assert.equal(stepText({ op: 'type', target: 'Task', value: 'Milk' }), 'type "Milk" into "Task"');
});

test('the tester sees the page outline, the request and the screens', () => {
  const outline = { headings: ['Tasks'], fields: [{ name: 'New task', type: 'text' }, { name: 'Show', type: 'select', options: ['All', 'Done'] }], controls: ['Add task', 'Delete'], text: 'Tasks\n2 tasks' };
  assert.ok(canTest(outline));
  assert.ok(!canTest({ fields: [], controls: ['Home', 'About'] }), 'two links are nothing to try');
  assert.ok(!canTest(null));
  const o = outlineText(outline);
  assert.match(o, /Fields: "New task" \(text\), "Show" \(select: "All", "Done"\)/);
  assert.match(o, /Buttons and links: "Add task", "Delete"/);
  const files = { 'frontend/index.html': '<h1>Tasks</h1>', 'frontend/app.js': 'draw()', 'backend/app.py': 'SECRET', 'frontend/node_modules/x/index.js': 'x', 'frontend/vite.config.js': 'v' };
  const code = screenCode(files, 9000);
  assert.match(code, /## frontend\/index\.html/);
  assert.match(code, /## frontend\/app\.js/);
  assert.doesNotMatch(code, /SECRET|node_modules|vite\.config/);
  assert.ok(screenCode({ 'src/App.jsx': 'x'.repeat(20000) }, 5000).length <= 5000);
  const p = testerPrompt({ goal: 'A task list', focus: 'Add a Clear all button', outline: outline, code: code });
  assert.match(p, /# What the user asked for\nA task list/);
  assert.match(p, /# The change just made\nAdd a Clear all button\nCheck this change first/);
  assert.match(p, /# The page in the preview now/);
  assert.doesNotMatch(testerPrompt({ goal: 'x', outline: outline }), /The change just made/);
  const sys = testerSystem();
  assert.match(sys, /TEST: <what it checks/);
  assert.match(sys, /next to/);
  assert.match(sys, /never a pop-up, a download/);
});

test('a failed check goes back to the builder with its reason and the page', () => {
  const tests = [
    { name: 'Add a task', steps: [{ op: 'type', target: 'New task', value: 'Milk' }, { op: 'click', target: 'Add' }, { op: 'see', target: 'Milk' }] },
    { name: 'Delete it', steps: [{ op: 'click', target: 'Delete', near: 'Milk' }, { op: 'notsee', target: 'Milk' }] }
  ];
  const results = [
    { ok: true, steps: [{ ok: true }, { ok: true }, { ok: true }], errors: [], page: '' },
    { ok: false, steps: [{ ok: true }, { ok: false, why: '"Milk" is still on the page' }], errors: ['items.remove is not a function'], page: 'Tasks\nMilk Delete' }
  ];
  const req = testFixPrompt(tests, results);
  assert.doesNotMatch(req, /TEST: Add a task/, 'passed checks are left out');
  assert.match(req, /TEST: Delete it\n  passed: click "Delete" next to "Milk"\n  FAILED: no longer see "Milk": "Milk" is still on the page/);
  assert.match(req, /Errors in the page during this check: items\.remove is not a function/);
  assert.match(req, /The page showed:\n    Tasks\n    Milk Delete/);
  assert.match(req, /write no files and say so/);
  assert.equal(testSummary(tests, results), 'The tester tried the app in the preview: 1 of 2 checks passed. Still failing: Delete it.');
  assert.equal(testSummary(tests, [results[0], results[0]], { fixes: 1 }), 'The tester tried the app in the preview: all 2 checks passed, after 1 fix round (Add a task; Delete it).');
  assert.equal(testSummary([tests[0]], [results[0]]), 'The tester tried the app in the preview: the check passed (Add a task).');
});

test('the runner is self-contained and in every preview', async () => {
  // It is sent into the page as text, so it may use nothing from its module.
  const fn = new Function('return (' + forgeTest.toString() + ')')();
  assert.equal(typeof fn, 'function');
  let listener = null;
  const posted = [];
  const win = {
    document: { querySelectorAll: () => [], body: { innerText: 'Hello' }, title: 'T', documentElement: {} },
    parent: { postMessage: m => posted.push(m) },
    addEventListener: (type, f) => { if (type === 'message') listener = f; },
    getComputedStyle: () => ({ visibility: 'visible', display: 'block' })
  };
  fn(win);
  assert.equal(typeof listener, 'function');
  listener({ source: win.parent, data: { forgeOutline: 'o1' } });
  assert.equal(posted[0].type, 'outline');
  assert.equal(posted[0].id, 'o1');
  assert.equal(posted[0].forgePreview, 1);
  assert.deepEqual(posted[0].outline.fields, []);
  listener({ source: {}, data: { forgeOutline: 'o2' } });   // not from Forge: ignored
  assert.equal(posted.length, 1);
  const r = await buildPreview({ 'index.html': '<html><head></head><body><p>Hi</p></body></html>' });
  assert.ok(r.html.includes('forgeOutline') && r.html.includes('forgeTest'), 'the runner is in the page');
});
