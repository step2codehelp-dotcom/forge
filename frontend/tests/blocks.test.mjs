import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, applyEdit, applyEditBlock, cleanPath, parsePlan, planIntro } from '../src/engine/blocks.js';

test('files, edits and runs in order, with drafts', () => {
  const a = 'I will add a server.\n<<<FILE path="server/index.js">>>\nconst x = 1;\n<<<END FILE>>>\nThen edit:\n' +
    '<<<EDIT path="client/App.jsx">>>\n<<<SEARCH>>>\nold\n<<<REPLACE>>>\nnew\n<<<END EDIT>>>\n<<<RUN>>>npm test<<<END RUN>>>\n' +
    '<<<FILE path=\'README.md\'>>>\n# Hi\npartial';
  const r = parseBlocks(a);
  assert.deepEqual(r.segments.map(s => s.type), ['text', 'file', 'text', 'edit', 'text', 'run', 'text', 'file']);
  assert.equal(r.files[0].path, 'server/index.js');
  assert.equal(r.files[0].content, 'const x = 1;\n');
  assert.equal(r.files[0].closed, true);
  assert.deepEqual(r.edits[0].pairs, [{ search: 'old', replace: 'new' }]);
  assert.equal(r.runs[0].cmd, 'npm test');
  assert.equal(r.files[1].closed, false);
  assert.equal(r.files[1].content, '# Hi\npartial');
  assert.match(r.prose, /I will add a server\./);
  assert.doesNotMatch(r.prose, /const x/);
});

test('fenced content and half markers', () => {
  const r = parseBlocks('<<<FILE path="a.js">>>\n```js\nlet a = 1;\n```\n<<<END FILE>>>\nDone <<<FI');
  assert.equal(r.files[0].content, 'let a = 1;\n');
  assert.equal(r.prose, 'Done');
});

test('unsafe paths are rejected', () => {
  assert.equal(cleanPath('../etc/passwd'), null);
  assert.equal(cleanPath('C:/Windows/x'), null);
  assert.equal(cleanPath('./src//App.jsx'), 'src/App.jsx');
  assert.equal(cleanPath(String.fromCharCode(92) + 'server' + String.fromCharCode(92) + 'db.js'), 'server/db.js');
  assert.equal(parseBlocks('<<<FILE path="../x">>>\nhi\n<<<END FILE>>>').files[0].path, null);
});

test('plan and template', () => {
  const t = 'Here is the plan.\nTEMPLATE: react-express-sqlite\n- [ ] 1. Create the **schema**\n- [x] 2) Backend API\n* [ ] UI';
  const r = parseBlocks(t);
  assert.equal(r.template, 'react-express-sqlite');
  assert.deepEqual(r.plan, [{ title: 'Create the schema', done: false }, { title: 'Backend API', done: true }, { title: 'UI', done: false }]);
  assert.equal(planIntro(t), 'Here is the plan.');
  assert.equal(parsePlan('no plan').length, 0);
});

test('edits must match exactly once', () => {
  assert.deepEqual(applyEdit('a\nb\nc\n', 'b', 'B'), { ok: true, content: 'a\nB\nc\n' });
  assert.equal(applyEdit('x x', 'x', 'y').reason, 'ambiguous');
  assert.equal(applyEdit('abc', 'zzz', 'y').reason, 'not_found');
  assert.equal(applyEdit('abc', '  ', 'y').reason, 'empty');
  // trailing spaces and CRLF are forgiven
  assert.deepEqual(applyEdit('one  \r\ntwo\r\nthree', 'one\ntwo', 'ONE\nTWO'), { ok: true, content: 'ONE\nTWO\nthree' });
  assert.equal(applyEdit('a $& b', 'a', '$&$1').content, '$&$1 $& b');
  assert.deepEqual(applyEditBlock('a b', [{ search: 'a', replace: 'A' }, { search: 'q', replace: 'Q' }]), { ok: false, reason: 'not_found', pair: 1 });
});
