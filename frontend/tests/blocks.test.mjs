import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBlocks, applyEdit, applyEditBlock, cleanPath, parsePlan, planIntro, UNREAD_BLOCK, bareCode, fragmentFile } from '../src/engine/blocks.js';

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

// What a small model (nemotron nano) really wrote: ">>" instead of ">>>", END SEARCH, a forgotten END.
test('slightly wrong markers from smaller models are still read', () => {
  const a = 'Scaffold the project.\n<<<FILE path="index.html">>\n<!DOCTYPE html>\n<html lang="en"></html>\n<<<END FILE>>\n' +
    '<<<FILE path="app.js">>>\nconst display = 1;\n' +            // no END: the next block starts
    '<<< FILE path="style.css" >>>\nbody { margin: 0; }\n<<<END_FILE>>>\n' +
    '<<<EDIT path="README.md">>\n<<<SEARCH>>>\n## Run it\nOpen it.\n<<<END SEARCH>>>\n<<<REPLACE>>>\n## Run it\nOpen index.html.\n<<<END REPLACE>>>\n<<<END EDIT>>\n' +
    '<<<FILE path="notes.txt">>>\nhi\n<<<END>>>\nDone.';
  const r = parseBlocks(a);
  assert.deepEqual(r.files.map(f => [f.path, f.closed]), [['index.html', true], ['app.js', true], ['style.css', true], ['notes.txt', true]]);
  assert.equal(r.files[0].content, '<!DOCTYPE html>\n<html lang="en"></html>\n');
  assert.equal(r.files[1].content, 'const display = 1;\n');
  assert.equal(r.files[2].content, 'body { margin: 0; }\n');
  assert.deepEqual(r.edits[0].pairs, [{ search: '## Run it\nOpen it.', replace: '## Run it\nOpen index.html.' }]);
  assert.equal(r.edits[0].closed, true);
  assert.equal(r.prose, 'Scaffold the project.\n\nDone.');
  assert.equal(UNREAD_BLOCK.test(r.prose), false);
});

test('a block Forge still cannot read is noticed', () => {
  const r = parseBlocks('Here it is: <<<FILE "index.html">>> <p>hi</p>');
  assert.equal(r.files.length, 0);
  assert.equal(UNREAD_BLOCK.test(r.prose), true);
});

test('a half-written ">>" marker is hidden while streaming, a complete one is not', () => {
  const r = parseBlocks('<<<FILE path="a.js">>\nlet a = 1;\n<<<END FI');
  assert.equal(r.files[0].closed, false);
  assert.equal(r.files[0].content, 'let a = 1;\n');
});

test('a plan answer with every part numbered still gives every step and the template', () => {
  const t = '1. I will build a to-do app with filters.\n2. TEMPLATE: react-express-sqlite\n3. - [ ] 1. Scaffold the frontend\n- [ ] 2. Add backend routes\n- [ ] 3. Update the README';
  const b = parseBlocks(t);
  assert.equal(b.template, 'react-express-sqlite');
  assert.deepEqual(b.plan.map(p => p.title), ['Scaffold the frontend', 'Add backend routes', 'Update the README']);
  assert.equal(planIntro(t), 'I will build a to-do app with filters.');
  assert.equal(parseBlocks('Plan below.\n**TEMPLATE:** `static`\n- [ ] 1. Page').template, 'static');
});

test('paths with stray quotes or brackets, and merge-conflict style edits', () => {
  assert.equal(cleanPath('"backend/db.js")'), 'backend/db.js');
  assert.equal(cleanPath('`frontend/src/App.jsx`'), 'frontend/src/App.jsx');
  assert.equal(cleanPath('(src/app.js),'), 'src/app.js');
  const b = parseBlocks('<<<EDIT path="backend/db.js")>>>\n<<<<<<< SEARCH\nconst a = 1;\n=======\nconst a = 2;\n>>>>>>> REPLACE\n<<<<<<< SEARCH\nlet b;\n=======\nlet b = 3;\n>>>>>>> REPLACE\n<<<END EDIT>>>');
  assert.equal(b.edits[0].path, 'backend/db.js');
  assert.deepEqual(b.edits[0].pairs, [{ search: 'const a = 1;', replace: 'const a = 2;' }, { search: 'let b;', replace: 'let b = 3;' }]);
  assert.deepEqual(applyEditBlock('const a = 1;\nlet b;\n', b.edits[0].pairs), { ok: true, content: 'const a = 2;\nlet b = 3;\n' });
  // An edit with nothing readable in it has no pairs: Forge asks again instead of reporting "0 changes".
  assert.deepEqual(parseBlocks('<<<EDIT path="a.js">>>\nchange the title to Notes\n<<<END EDIT>>>').edits[0].pairs, []);
});

test("a model's slips never become files or prose", () => {
  // Seen in a live build: a FILE block with the path "..." made a junk file named "...".
  for (const p of ['...', 'src/.../x.js', '-', 'a/__/b']) assert.equal(cleanPath(p), null, p);
  assert.equal(cleanPath('.env.example'), '.env.example');
  assert.equal(cleanPath('src/_app.jsx'), 'src/_app.jsx');
  assert.equal(cleanPath('données/é.txt'), 'données/é.txt');
  // An extra end marker after the block stayed in the step's summary.
  const r = parseBlocks('<<<FILE path="a.js">>>\nlet a = 1;\n<<<END FILE>>>\n<<<END FILE>>>\nAdded the **list** view.');
  assert.equal(r.prose, 'Added the **list** view.');
});

test('code with no file block around it is caught, and traced to its file', () => {
  // What a thinking model sent live: the middle of App.jsx, no markers, cut off at the end.
  const row = n => '              <div className="stat card" style={{ padding: 16, display: \'flex\', gap: 16 }}>\n' +
    '                <div className="stat-label" style={{ fontSize: 12 }}>Stat ' + n + '</div>\n' +
    '                <div className="stat-value">{formatMoney(total' + n + ')}</div>\n              </div>\n';
  const answer = ' 16, marginBottom: 24 }}>\n' + row(1) + row(2) + row(3) + '                <div className="stat-value">{topCategory.name';
  const p = parseBlocks(answer);
  assert.equal(bareCode(p), true);
  const files = { 'frontend/src/App.jsx': 'export default function App() {\n  return (<main>\n' + row(1) + row(2) + row(3) + '</main>);\n}\n',
    'frontend/src/App.css': '.stat { padding: 16px; }\n', 'node_modules/x/App.jsx': row(1) + row(2) + row(3) };
  assert.equal(fragmentFile(files, answer), 'frontend/src/App.jsx');
  assert.equal(fragmentFile(files, 'nothing from this project here at all, nothing'), null);
  // An explanation with code in a fence, prose, or a proper FILE block is not bare code.
  assert.equal(bareCode(parseBlocks('The error comes from the summary call. Change it like this:\n```jsx\n' + row(1) + row(2) + row(3) + '```\nThen reload the preview.')), false);
  assert.equal(bareCode(parseBlocks('The preview runs without the backend, so the calls fail there.\nRun npm run dev to try the real API.')), false);
  assert.equal(bareCode(parseBlocks('<<<FILE path="a.jsx">>>\n' + row(1) + row(2) + row(3) + '<<<END FILE>>>')), false);
});
