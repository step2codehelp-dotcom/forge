// Select code and ask: references from editor selections, and how they reach the prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRef, refLabel, addRef, relocate, refsPrompt, MAX_REFS, MAX_REF_CHARS } from '../src/engine/refs.js';
import { handoff } from '../src/engine/prompts.js';

const DOC = 'const a = 1;\nfunction add(x, y) {\n  return x + y;\n}\n\nconsole.log(add(a, 2));\n';

test('a selection becomes whole line numbers and the selected text', () => {
  const from = DOC.indexOf('function'), to = DOC.indexOf('}') + 1;
  const r = makeRef('src/math.js', DOC, from, to);
  assert.deepEqual(r, { path: 'src/math.js', start: 2, end: 4, code: 'function add(x, y) {\n  return x + y;\n}' });
  assert.equal(refLabel(r), 'math.js · lines 2–4');
  // Selected backwards, and ending just after a line break: the same lines.
  const back = makeRef('src/math.js', DOC, DOC.indexOf('}') + 2, from);
  assert.equal(back.start, 2); assert.equal(back.end, 4);
  // Part of one line.
  const one = makeRef('a.js', DOC, DOC.indexOf('x + y'), DOC.indexOf('x + y') + 5);
  assert.deepEqual([one.start, one.end, one.code], [3, 3, 'x + y']);
  assert.equal(refLabel(one), 'a.js · line 3');
  // Only spaces: nothing to ask about.
  assert.equal(makeRef('a.js', DOC, DOC.indexOf('\n\n'), DOC.indexOf('\n\n') + 2), null);
});

test('a very long selection is cut, and says how much', () => {
  const big = Array.from({ length: 2000 }, (_, i) => 'line ' + i + ' ' + 'x'.repeat(20)).join('\n');
  const r = makeRef('big.txt', big, 0, big.length);
  assert.ok(r.code.length <= MAX_REF_CHARS);
  assert.equal(r.start, 1); assert.equal(r.end, 2000);
  assert.ok(r.cut > 1000);
  assert.match(refsPrompt([r]), /more selected lines are not shown/);
});

test('the same lines twice count once; past the limit the oldest goes', () => {
  const r = i => ({ path: 'a.js', start: i, end: i, code: 'x' });
  let list = addRef([], r(1));
  list = addRef(list, r(1));
  assert.equal(list.length, 1);
  for (let i = 2; i <= MAX_REFS + 1; i++) list = addRef(list, r(i));
  assert.equal(list.length, MAX_REFS);
  assert.equal(list[0].start, 2);
});

test('a reference follows its code when lines move, and says when the code changed', () => {
  const r = makeRef('a.js', DOC, DOC.indexOf('function'), DOC.indexOf('}') + 1);
  assert.deepEqual(relocate(r, DOC), r);
  const moved = '// a comment\n// another\n' + DOC;
  const m = relocate(r, moved);
  assert.deepEqual([m.start, m.end, m.gone], [4, 6, undefined]);
  const changed = relocate(r, DOC.replace('x + y', 'x - y'));
  assert.equal(changed.gone, true);
  assert.equal(changed.start, 2);
  assert.equal(relocate(r, undefined).missing, true);
  // Of two copies, the one nearest the old place.
  const two = 'function add(x, y) {\n  return x + y;\n}\n' + DOC + 'function add(x, y) {\n  return x + y;\n}\n';
  assert.equal(relocate(Object.assign({}, r, { start: 6, end: 8 }), two).start, 5);
});

test('the prompt shows the excerpts before the task, with their whole files', () => {
  const files = { 'src/math.js': DOC, 'index.html': '<p>hi</p>', 'README.md': '# x' };
  const r = makeRef('src/math.js', DOC, DOC.indexOf('function'), DOC.indexOf('}') + 1);
  const p = handoff({ goal: 'A calculator', files: files, request: 'Why does this ignore negative numbers?', recent: ['src/math.js'], refs: [r] });
  assert.match(p, /# Code the user selected in the editor/);
  assert.match(p, /Excerpt of src\/math\.js, lines 2-4:\n```js\nfunction add\(x, y\) \{\n {2}return x \+ y;\n\}\n```/);
  assert.ok(p.indexOf('# Code the user selected') < p.indexOf('# Your task now'));
  assert.ok(p.indexOf('<<<FILE path="src/math.js">>>') >= 0 && p.indexOf('<<<FILE path="src/math.js">>>') < p.indexOf('# Code the user selected'));
  // Code with ``` inside gets a longer fence; a changed or deleted file says so.
  const md = refsPrompt([{ path: 'README.md', start: 1, end: 3, code: '```js\nx\n```', gone: true }, { path: 'old.py', start: 1, end: 1, code: 'pass', missing: true }]);
  assert.match(md, /````markdown\n```js\nx\n```\n````/);
  assert.match(md, /as it was when selected: the file has changed since/);
  assert.match(md, /```python\npass\n```/);
  assert.match(md, /no longer in the project/);
  assert.equal(handoff({ goal: 'g', files: files, request: 'r' }).includes('Code the user selected'), false);
});
