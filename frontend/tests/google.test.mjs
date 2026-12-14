import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as GF from '../src/engine/gforms.js';
import * as A2 from '../src/engine/a2ui.js';
import { makeGoogle, apiError, cellValue, SCOPE } from '../src/engine/google.js';
import { askedFormat } from '../src/engine/request.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

test('a form request is told apart from a document, a sheet and everything else', () => {
  const k = s => { const a = askedFormat(s); return [a.kind, a.google]; };
  assert.deepEqual(k('Create a Google Form for event registration'), ['form', true]);
  assert.deepEqual(k('make a feedback form for my cafe'), ['form', false]);
  assert.deepEqual(k('build me a short customer satisfaction survey'), ['form', false]);
  assert.deepEqual(k('Make a job application form with 10 questions'), ['form', false]);
  assert.deepEqual(k('a monthly budget as a Google Sheet'), ['sheet', true]);
  assert.deepEqual(k('make a spreadsheet of form submissions'), ['sheet', false]);
  assert.equal(k('write a report on registration form usability')[0], 'document');
  for (const s of ['fill in this form', 'form a team plan', 'Find cinemas near T Nagar']) assert.equal(k(s)[0], null, s);
  assert.equal(k('quiz me on biology')[0], 'quiz', 'a quiz in the chat, not a form');
});

const ANSWER = 'Here is the form.\n\n```form\n' + JSON.stringify({
  title: '  Cafe   feedback ', description: 'Two minutes.\n\n\n\nThanks!',
  questions: [
    { title: 'Your name', type: 'Short answer', required: true },
    { question: 'How was the coffee?', type: 'rating', low: 1, high: 7, lowLabel: 'Poor', highLabel: 'Great' },
    { title: 'Would you come back?', type: 'yes/no' },
    { title: 'Which did you order?', type: 'checkbox', options: ['Latte', 'latte', 'Mocha', '', { value: 'Tea' }] },
    { title: 'A pick with nothing to pick', type: 'dropdown', options: [] },
    { title: 'Visit date', type: 'date', help: 'Roughly is fine' },
    { title: 'Anything else?', type: 'long answer' },
    { type: 'short' }
  ]
}).replace(/]}$/, '],}') + '\n```\n\nAsk me to change anything.';

test('the form block is read, cleaned and capped, even with a stray comma', () => {
  const f = GF.parseForm(ANSWER);
  assert.equal(f.title, 'Cafe feedback');
  assert.equal(f.description, 'Two minutes.\n\nThanks!');
  assert.deepEqual(f.questions.map(q => q.type), ['short', 'scale', 'choice', 'checkboxes', 'short', 'date', 'paragraph']);
  assert.deepEqual(f.questions[1], { title: 'How was the coffee?', type: 'scale', required: false, low: 1, high: 7, lowLabel: 'Poor', highLabel: 'Great' });
  assert.deepEqual(f.questions[2].options, ['Yes', 'No']);
  assert.deepEqual(f.questions[3].options, ['Latte', 'Mocha', 'Tea'], 'duplicates and blanks go');
  assert.equal(f.questions[0].required, true);
  assert.equal(f.questions[5].help, 'Roughly is fine');
  const many = GF.parseForm('```form\n' + JSON.stringify({ title: 'Big', questions: Array.from({ length: 90 }, (_, i) => 'Q' + i) }) + '\n```');
  assert.equal(many.questions.length, GF.MAX_QUESTIONS);
  assert.equal(GF.parseForm('```json\n{"title":"T","questions":[{"title":"A"}]}\n```').title, 'T', 'a json block with questions works too');
  assert.equal(GF.parseForm('```form\n{"title":"T","questions":[]}\n```'), null);
  assert.equal(GF.parseForm('No form here.'), null);
});

test('the chat shows the words around the form, not its JSON, also while it is still being written', () => {
  assert.equal(GF.visibleText(ANSWER), 'Here is the form.\n\nAsk me to change anything.');
  assert.equal(GF.visibleText('Here it comes.\n\n```form\n{"title": "Half'), 'Here it comes.');
  assert.ok(GF.writesForm('x\n```form\n{'));
  assert.match(GF.visibleText('Code:\n```js\nlet a = 1;\n```'), /let a = 1/, 'other code blocks stay');
});

test('the preview is an A2UI surface: every question is a working field', () => {
  const f = GF.parseForm(ANSWER);
  const read = A2.checkMessages(GF.toA2ui(f));
  assert.deepEqual(read.errors, []);
  const { state, errors } = A2.applyMessages(null, read.messages);
  assert.deepEqual(errors, []);
  const html = A2.renderAll(state, { mid: 'm1', esc: esc });
  assert.match(html, /Cafe feedback/);
  assert.match(html, /Your name <i>\*<\/i>/);
  assert.match(html, /type="range"[^>]*min="1" max="7"/);
  assert.match(html, /How was the coffee\? \(1 = Poor, 7 = Great\)/);
  assert.match(html, /role="radiogroup"[\s\S]*Yes[\s\S]*No/);
  assert.match(html, /role="group"[\s\S]*Latte[\s\S]*Mocha[\s\S]*Tea/);
  assert.match(html, /type="date"/);
  assert.match(html, /<textarea/);
  assert.match(html, /Roughly is fine/);
  assert.doesNotMatch(html, /a2-btn/, 'a preview sends nothing: no buttons');
  assert.ok(A2.setField(state, 'form', '/answers/q0', 'Asha'));
  assert.match(A2.renderAll(state, { mid: 'm1', esc: esc }), /value="Asha"/);
});

test('the Forms API gets the title first, then every question in one batch', () => {
  const f = GF.parseForm(ANSWER);
  assert.deepEqual(GF.createBody(f), { info: { title: 'Cafe feedback', documentTitle: 'Cafe feedback' } });
  const reqs = GF.batchRequests(f);
  assert.deepEqual(reqs[0], { updateFormInfo: { info: { description: 'Two minutes.\n\nThanks!' }, updateMask: 'description' } });
  const items = reqs.slice(1).map(r => r.createItem);
  assert.deepEqual(items.map(i => i.location.index), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(items[0].item, { title: 'Your name', questionItem: { question: { required: true, textQuestion: { paragraph: false } } } });
  assert.deepEqual(items[1].item.questionItem.question.scaleQuestion, { low: 1, high: 7, lowLabel: 'Poor', highLabel: 'Great' });
  assert.deepEqual(items[3].item.questionItem.question.choiceQuestion, { type: 'CHECKBOX', options: [{ value: 'Latte' }, { value: 'Mocha' }, { value: 'Tea' }] });
  assert.equal(items[5].item.description, 'Roughly is fine');
  assert.deepEqual(items[5].item.questionItem.question.dateQuestion, { includeYear: true, includeTime: false });
  assert.deepEqual(items[6].item.questionItem.question.textQuestion, { paragraph: true });
});

test('the no-setup Apps Script makes the same form and is valid JavaScript', () => {
  const f = GF.normForm({ title: 'Say "hi"', description: 'Line one\nLine two', questions: [
    { title: 'Name', type: 'short', required: true }, { title: 'Pick', type: 'choice', options: ['A', 'B\'s'] },
    { title: 'Rate', type: 'scale', low: 0, high: 10, lowLabel: 'No', highLabel: 'Yes' }, { title: 'When', type: 'time' }] });
  const s = GF.appsScript(f);
  assert.match(s, /FormApp\.create\("Say \\"hi\\""\)/);
  assert.match(s, /form\.setDescription\("Line one\\nLine two"\)/);
  assert.match(s, /form\.addTextItem\(\)\.setTitle\("Name"\)\.setRequired\(true\);/);
  assert.match(s, /form\.addMultipleChoiceItem\(\)\.setTitle\("Pick"\)\.setChoiceValues\(\["A", "B's"\]\);/);
  assert.match(s, /form\.addScaleItem\(\)\.setTitle\("Rate"\)\.setBounds\(0, 10\)\.setLabels\("No", "Yes"\);/);
  assert.match(s, /form\.addTimeItem\(\)\.setTitle\("When"\);/);
  assert.match(s, /getPublishedUrl\(\)/);
  assert.doesNotThrow(() => new Function(s), 'it parses');
  assert.match(GF.asText(f), /^# Say "hi"[\s\S]*1\. Name \* \(short\)[\s\S]*- B's/);
});

// A pretend Google: sign-in and the Sheets / Forms APIs, recording what Forge sent.
function fakeGoogle(reply) {
  const calls = [], signIns = [];
  let n = 0, clock = 1000;
  const oauth2 = {
    initTokenClient: cfg => ({ requestAccessToken: () => { signIns.push(cfg); n++; cfg.callback({ access_token: 'tok' + n, expires_in: 3600, scope: SCOPE }); } }),
    hasGrantedAllScopes: (r, s) => r.scope === s
  };
  const fetch = async (url, o) => {
    const body = o.body ? JSON.parse(o.body) : undefined;
    calls.push({ url: url, method: o.method, auth: o.headers.Authorization, body: body });
    const r = reply(url, o.method, body, calls.length) || {};
    return { ok: (r.status || 200) < 300, status: r.status || 200, json: async () => r.json || {} };
  };
  const g = makeGoogle({ fetch: fetch, oauth2: () => oauth2, now: () => clock });
  return { g: g, calls: calls, signIns: signIns, tick: ms => { clock += ms; } };
}

test('a Google Sheet: made, filled (numbers as numbers, formulas, text kept as text) and tidied', async () => {
  const fg = fakeGoogle(url => (url.endsWith('/spreadsheets') ? { json: { spreadsheetId: 'S1', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/S1/edit', sheets: [{ properties: { sheetId: 7 } }] } } : {}));
  const table = { title: "Mum's budget", cols: [{ name: 'Item', type: 'text' }, { name: 'Budget', type: 'num', fmt: 'money', sym: '₹' }, { name: 'Left', type: 'calc' }],
    rows: [['Rent', '₹18,000', { v: 0, f: 'B2-C2' }], ['=HYPERLINK("x")', '1200.5', { v: 3, f: 'B3-C3' }]] };
  const r = await fg.g.createSheet('cid.apps.googleusercontent.com', table);
  assert.deepEqual(r, { id: 'S1', url: 'https://docs.google.com/spreadsheets/d/S1/edit' });
  assert.equal(fg.signIns.length, 1);
  assert.equal(fg.signIns[0].scope, 'https://www.googleapis.com/auth/drive.file', 'only files Forge makes');
  assert.equal(fg.signIns[0].client_id, 'cid.apps.googleusercontent.com');
  const [made, fill, looks] = fg.calls;
  assert.equal(made.method, 'POST');
  assert.equal(made.auth, 'Bearer tok1');
  assert.deepEqual(made.body.properties, { title: "Mum's budget" });
  assert.equal(made.body.sheets[0].properties.title, 'Mum s budget');
  assert.equal(fill.method, 'PUT');
  assert.equal(fill.url, 'https://sheets.googleapis.com/v4/spreadsheets/S1/values/' + encodeURIComponent("'Mum s budget'!A1") + '?valueInputOption=USER_ENTERED');
  assert.deepEqual(fill.body.values, [['Item', 'Budget', 'Left'], ['Rent', 18000, '=B2-C2'], ["'=HYPERLINK(\"x\")", 1200.5, '=B3-C3']]);
  assert.match(looks.url, /S1:batchUpdate$/);
  assert.equal(looks.body.requests[0].repeatCell.range.sheetId, 7);
  assert.equal(looks.body.requests[1].repeatCell.cell.userEnteredFormat.numberFormat.pattern, '"₹"#,##0.00');
  // The sign-in is kept for about an hour, then asked for again.
  await fg.g.createSheet('cid.apps.googleusercontent.com', table);
  assert.equal(fg.signIns.length, 1);
  fg.tick(3600 * 1000);
  await fg.g.createSheet('cid.apps.googleusercontent.com', table);
  assert.equal(fg.signIns.length, 2);
});

test('an expired sign-in is renewed once; a turned-off API says what to do', async () => {
  const fg = fakeGoogle((url, method, body, n) => (n === 1 ? { status: 401 } : url.endsWith('/spreadsheets') ? { json: { spreadsheetId: 'S2' } } : {}));
  const r = await fg.g.createSheet('cid', { title: 'T', cols: [{ name: 'A' }], rows: [['x']] });
  assert.equal(r.url, 'https://docs.google.com/spreadsheets/d/S2/edit');
  assert.equal(fg.signIns.length, 2);
  assert.equal(fg.calls[1].auth, 'Bearer tok2');
  const off = fakeGoogle(() => ({ status: 403, json: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Google Forms API has not been used in project 123 before or it is disabled.', details: [{ reason: 'SERVICE_DISABLED' }] } } }));
  await assert.rejects(off.g.createForm('cid', GF.normForm({ title: 'T', questions: ['A'] })), e => e.kind === 'setup' && /Google Forms API is turned off/.test(e.message));
  assert.match(apiError(429, {}, 'https://sheets.googleapis.com/v4/spreadsheets').message, /busy/);
});

test('a cancelled sign-in makes nothing', async () => {
  const calls = [];
  const g = makeGoogle({ fetch: async () => { calls.push(1); return { ok: true, status: 200, json: async () => ({}) }; },
    oauth2: () => ({ initTokenClient: cfg => ({ requestAccessToken: () => cfg.callback({ error: 'access_denied' }) }) }) });
  await assert.rejects(g.createSheet('cid', { title: 'T', cols: [{ name: 'A' }], rows: [] }), e => e.kind === 'signin' && /cancelled/.test(e.message));
  assert.equal(calls.length, 0);
  const blocked = makeGoogle({ fetch: async () => ({}), oauth2: () => ({ initTokenClient: cfg => ({ requestAccessToken: () => cfg.error_callback({ type: 'popup_failed_to_open' }) }) }) });
  await assert.rejects(blocked.createForm('cid', GF.normForm({ title: 'T', questions: ['A'] })), /blocked Google's sign-in window/);
});

test('a Google Form: created, questions added, published; the share and edit links come back', async () => {
  const fg = fakeGoogle((url, method) => (url.endsWith('/v1/forms') ? { json: { formId: 'F1', responderUri: 'https://docs.google.com/forms/d/e/abc/viewform' } }
    : url.endsWith(':setPublishSettings') ? { status: 400, json: { error: { message: 'not needed' } } } : {}));
  const f = GF.parseForm(ANSWER);
  const r = await fg.g.createForm('cid', f);
  assert.deepEqual(r, { id: 'F1', url: 'https://docs.google.com/forms/d/e/abc/viewform', editUrl: 'https://docs.google.com/forms/d/F1/edit' });
  assert.deepEqual(fg.calls.map(c => c.method + ' ' + c.url.replace('https://forms.googleapis.com/v1/', '')),
    ['POST forms', 'POST forms/F1:batchUpdate', 'POST forms/F1:setPublishSettings']);
  assert.deepEqual(fg.calls[0].body, { info: { title: 'Cafe feedback', documentTitle: 'Cafe feedback' } });
  assert.equal(fg.calls[1].body.requests.length, 8);
  assert.deepEqual(fg.calls[2].body.publishSettings.publishState, { isPublished: true, isAcceptingResponses: true });
});

test('cells for Sheets: money and numbers become numbers, text that looks like a formula stays text', () => {
  assert.equal(cellValue('$1,200.50', { type: 'num', fmt: 'money' }), 1200.5);
  assert.equal(cellValue('12%', { type: 'num' }), '12%');
  assert.equal(cellValue('+91 98400', { type: 'text' }), "'+91 98400");
  assert.equal(cellValue({ v: 5, f: 'B2-C2' }), '=B2-C2');
  assert.equal(cellValue({ v: 5 }), 5);
  assert.equal(cellValue(null), '');
});

test('a sign-in window that never answers can be replaced by pressing again, or gives up', async () => {
  const pending = [];
  const oauth2 = { initTokenClient: cfg => ({ requestAccessToken: () => pending.push(cfg) }), hasGrantedAllScopes: () => true };
  const g = makeGoogle({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }), oauth2: () => oauth2, signInWait: 50 });
  const first = g.signIn('cid');
  await new Promise(r => setTimeout(r, 5));
  const second = g.signIn('cid');   // the button pressed again
  await assert.rejects(first, e => e.kind === 'superseded');
  await new Promise(r => setTimeout(r, 5));
  pending[1].callback({ access_token: 't2', expires_in: 3600 });
  assert.equal(await second, 't2');
  assert.ok(g.signedIn('cid'));
  pending[0].callback({ access_token: 'late' });   // the old window answering late changes nothing
  assert.equal(await g.signIn('cid'), 't2');
  const slow = makeGoogle({ fetch: async () => ({}), oauth2: () => ({ initTokenClient: () => ({ requestAccessToken: () => {} }) }), signInWait: 20 });
  await assert.rejects(slow.signIn('cid'), e => e.kind === 'signin' && /didn't finish/.test(e.message));
});
