import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askedFormat, targetWords, longPlan, chatTitle, parseContents, sectionsWritten, frontMatter } from '../src/engine/request.js';

test('the format the person asked for wins', () => {
  const a = askedFormat('give me notes for ai and its application around 20 pages pdf');
  assert.equal(a.kind, 'document'); assert.equal(a.file, 'pdf'); assert.equal(a.pages, 20);
  assert.deepEqual([askedFormat('Make a pitch deck on the EV market in India').kind, askedFormat('Make a pitch deck on the EV market in India').file], ['slides', null]);
  assert.deepEqual(['slides', 'pdf'], [askedFormat('make 12 slides on climate change as a PDF').kind, askedFormat('make 12 slides on climate change as a PDF').file]);
  assert.equal(askedFormat('make 12 slides on climate change').slides, 12);
  assert.equal(askedFormat('a budget tracker for my trip in excel').kind, 'sheet');
  assert.equal(askedFormat('a budget tracker for my trip in excel').file, 'excel');
  assert.equal(askedFormat('write a report on solar energy in word format').file, 'word');
  assert.equal(askedFormat('write a report on solar energy').kind, 'document');
  assert.equal(askedFormat('a python cheat sheet').kind, 'document');
  assert.equal(askedFormat('make a table of the top 10 cities by population').kind, 'sheet');
  assert.equal(askedFormat('essay with a table of contents').kind, 'document');
  assert.equal(askedFormat('just a pdf about rust').kind, 'document');
  assert.equal(askedFormat('a powerpoint about cats').kind, 'slides');
  assert.equal(askedFormat('two page summary of the french revolution').pages, 2);
  assert.equal(askedFormat('an article of 1,500 words on sleep').words, 1500);
});

test('nothing asked: the model chooses, as before', () => {
  assert.deepEqual(askedFormat('what is the capital of france?'), { kind: null, file: null, pages: null, words: null, slides: null, short: false, google: false });
  assert.equal(askedFormat('hello').kind, null);
});

test('length: pages become words, and long documents are written in parts', () => {
  assert.equal(targetWords(askedFormat('notes on ai, 20 pages')), 8000);
  assert.equal(targetWords(askedFormat('make slides')), null);
  const p = longPlan(askedFormat('notes on ai, 20 pages'));
  assert.equal(p.parts, 4); assert.equal(p.sections, 13); assert.equal(p.perPart, 4);
  assert.equal(longPlan(askedFormat('a 5 page report')), null);
});

test('chats get a short name from the first message', () => {
  assert.equal(chatTitle('give me notes for ai and its application around 20 pages pdf'), 'Notes for AI and its application');
  assert.equal(chatTitle('Make a pitch deck on the EV market in India'), 'Pitch deck on the EV market in India');
  assert.equal(chatTitle('can you please build a to-do app with filters'), 'To-do app with filters');
  assert.equal(chatTitle('hi'), 'Hi');
  assert.ok(chatTitle('write a very long and detailed report about the history of every single programming language ever made').length <= 48);
});

test('the contents of a long document, and how far it got', () => {
  const doc = '# AI\n\n## Contents\n1. Executive summary\n2. **History of AI**\n   1. Early days\n3. Machine learning\n4. Conclusion\n\n## Executive summary\nText.\n\n## 2. History of AI\nMore.';
  assert.deepEqual(parseContents(doc), ['Executive summary', 'History of AI', 'Machine learning', 'Conclusion']);
  assert.equal(sectionsWritten(doc, parseContents(doc)), 2);
  assert.equal(frontMatter(doc), '# AI\n\n## Contents\n1. Executive summary\n2. **History of AI**\n   1. Early days\n3. Machine learning\n4. Conclusion');
  assert.equal(parseContents('# Title\n\nNo contents here.'), null);
});

test('a document with no length named is about 7 pages, unless it is short by nature', () => {
  assert.equal(targetWords(askedFormat('make a pdf on machine learning')), 2800);
  assert.equal(targetWords(askedFormat('give me notes on cloud computing')), 2800);
  assert.equal(longPlan(askedFormat('make a pdf on machine learning')).parts, 2);
  assert.equal(targetWords(askedFormat('write a cover letter for a data analyst job as pdf')), null);
  assert.equal(targetWords(askedFormat('my resume in word format')), null);
  assert.equal(targetWords(askedFormat('a short report on solar energy')), null);
  assert.equal(targetWords(askedFormat('a summary of this article as a pdf')), null);
  assert.equal(targetWords(askedFormat('a python cheat sheet')), null);
  assert.equal(targetWords(askedFormat('a 3 page report on solar energy')), 1200);
  assert.equal(targetWords(askedFormat('two page summary of the french revolution')), 800);
  assert.equal(targetWords(askedFormat('make slides on ai')), null);
  assert.equal(targetWords(askedFormat('what is the capital of france?')), null);
});
