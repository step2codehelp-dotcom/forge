import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimsChange, saysNoChange, asksForChange, missedFiles } from '../src/engine/claims.js';
import { editRetryPrompt } from '../src/engine/prompts.js';

const files = {
  'frontend/src/App.jsx': 'x', 'frontend/src/App.css': 'x', 'frontend/src/components/Header.jsx': 'x',
  'backend/app.js': 'x', 'backend/db.js': 'x', 'README.md': 'x', 'FORGE.md': 'x', 'DESIGN.md': 'x', 'package.json': '{}'
};

test('an answer that says it made a change', () => {
  assert.ok(claimsChange("I'll add a dark mode toggle to the header."));
  assert.ok(claimsChange('I have updated the login form so it checks the email.'));
  assert.ok(claimsChange('Added a search box above the list.'));
  assert.ok(claimsChange('- Updated the colours\n- Fixed the footer'));
  assert.ok(claimsChange("Here's the updated header with the new button."));
  assert.ok(claimsChange('Done!'));
  // Explanations and advice are not claims.
  assert.ok(!claimsChange('The login works by sending the email and password to /api/login, which checks them.'));
  assert.ok(!claimsChange('To add a toggle, you would change the header component.'));
  assert.ok(!claimsChange("I'll make sure to explain each part."));
});

test('an answer that says nothing needs to change', () => {
  assert.ok(saysNoChange('The app already has a dark mode toggle in the header, so no changes are needed.'));
  assert.ok(saysNoChange('Nothing needs to change: the list is sorted by date already.'));
  assert.ok(saysNoChange("Header.jsx doesn't need to change."));
  assert.ok(saysNoChange('App.css can stay as it is.'));
  assert.ok(!saysNoChange('I added the toggle to the header.'));
});

test('a request for a change, a question, or neither', () => {
  assert.equal(asksForChange('Add a login page'), true);
  assert.equal(asksForChange('please make the buttons bigger'), true);
  assert.equal(asksForChange('Can you add dark mode?'), true);
  assert.equal(asksForChange('I want you to remove the footer'), true);
  assert.equal(asksForChange('login page add pannu'), true);
  assert.equal(asksForChange('color ah blue ku maathu'), true);
  assert.equal(asksForChange('How does the login work?'), false);
  assert.equal(asksForChange('What does App.jsx do'), false);
  assert.equal(asksForChange('show me how the API is called'), false);
  assert.equal(asksForChange('let me know what this file does'), null);
  assert.equal(asksForChange('the header looks too big'), null);
  assert.equal(asksForChange(''), null);
});

test('files the answer says it changed but did not', () => {
  const prose = "I'll add a dark mode toggle to Header.jsx and style it in `App.css`. Following DESIGN.md, the colours come from the theme.";
  assert.deepEqual(missedFiles(prose, files, ['frontend/src/App.css']).map(m => m.path), ['frontend/src/components/Header.jsx']);
  // Everything it named was written.
  assert.deepEqual(missedFiles(prose, files, ['frontend/src/App.css', 'frontend/src/components/Header.jsx']), []);
  // Files named without changing them, or guides, are not counted.
  assert.deepEqual(missedFiles('I updated App.jsx. Header.jsx already imports the theme, so it stays the same.', files, ['frontend/src/App.jsx']), []);
  assert.deepEqual(missedFiles('I added the route, as FORGE.md says, in backend/app.js.', files, ['backend/app.js']), []);
  // A new file it says it created but didn't write.
  assert.deepEqual(missedFiles('I created frontend/src/Login.jsx and linked it from App.jsx.', files, ['frontend/src/App.jsx']).map(m => m.path), ['frontend/src/Login.jsx']);
  // Code in the answer is not read as a claim.
  assert.deepEqual(missedFiles('Updated App.jsx.\n```\n// I changed db.js too\n```', files, ['frontend/src/App.jsx']), []);
  // A name that matches two files can't be told apart: not counted.
  assert.deepEqual(missedFiles('I updated app.js.', { 'backend/app.js': 'x', 'frontend/app.js': 'x' }, []), []);
});

test('asking again says what was missing, and allows "no change needed"', () => {
  const p = editRetryPrompt([{ path: 'frontend/src/components/Header.jsx', reason: 'claimed' }], 'Add dark mode');
  assert.match(p, /Header\.jsx: your answer says this file changes, but it had no FILE or EDIT block for it/);
  assert.match(p, /If one of them does not need to change after all, say so/);
  const q = editRetryPrompt([{ path: 'the files for this request', reason: 'said_done' }], 'Add dark mode');
  assert.match(q, /says the change is made, but it had no FILE or EDIT block/);
  assert.match(q, /do the whole request again:\nAdd dark mode/);
  assert.match(q, /nothing needs to change, say so in one sentence/);
  // A build step (strict) gets no way out.
  assert.doesNotMatch(editRetryPrompt([{ path: 'x', reason: 'no_change' }], 'Step 2'), /nothing needs to change/);
});
