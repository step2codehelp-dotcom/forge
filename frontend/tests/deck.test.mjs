import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slideLayout, layoutAt, keyFigure, whenOf, headBox, cardBox, figBox, figureOf, closingLines } from '../src/engine/deck.js';
import { fixParaXml } from '../src/engine/exports.js';

test('each kind of slide gets its own layout', () => {
  assert.equal(slideLayout({ type: 'title', title: 'Deck' }), 'title');
  assert.equal(slideLayout({ title: 'Agenda', bullets: ['The problem', 'Market', 'Plan', 'Ask'] }), 'agenda');
  assert.equal(slideLayout({ title: 'Roadmap', bullets: ['Q1 2027: 150 stations', 'Q3 2027: two new cities', 'Q1 2028: 1,000 stations'] }), 'timeline');
  assert.equal(slideLayout({ title: 'Numbers', bullets: ['$100B: market by 2030', '150%: growth in FY 2023', '70%: two-wheeler share'] }), 'figures');
  assert.equal(slideLayout({ title: 'How it works', bullets: ['**Find:** a station nearby', '**Swap:** in two minutes', '**Pay:** per swap'] }), 'cards');
  assert.equal(slideLayout({ title: 'Problem', bullets: ['**Slow:** a charge takes 3 to 4 hours', '**Costly:** the battery is about 40% of the price', '**Few chargers:** under one per 1,000 vehicles', '**Lost income:** about ₹150 an hour'] }), 'split');
  assert.equal(slideLayout({ type: 'chart', title: 'Traction', bars: [['Jan', 12], ['Feb', 18]] }), 'chart');
  const long = 'A point with plenty of words in it so that it is far too long to fit inside a card on a slide, which makes it a list.';
  assert.equal(slideLayout({ title: 'Details', bullets: [long, long, long, long, long] }), 'list');
});

test('a short last slide that says thank you is a closing slide, with plain lines too', () => {
  const s = { title: 'Thank you', bullets: [], paras: ['founders@example.com', 'Questions welcome'] };
  assert.equal(layoutAt(s, 9, 10), 'closing');
  assert.deepEqual(closingLines(s), ['founders@example.com', 'Questions welcome']);
});

test('figures, roadmap periods and the key figure are read from the points', () => {
  assert.deepEqual(figureOf('₹1.5 lakh subsidy per vehicle'), { big: '₹1.5 lakh', label: 'subsidy per vehicle' });
  assert.deepEqual(whenOf('Phase 2 – expand to Hyderabad'), { when: 'Phase 2', text: 'expand to Hyderabad' });
  assert.equal(whenOf('Just a sentence'), null);
  const kf = keyFigure({ bullets: ['**Charging takes hours:** 3 to 4 hours lost', '**Batteries are expensive:** about 40% of the price'] });
  assert.deepEqual(kf, { big: '40%', label: 'Batteries are expensive', text: 'about 40% of the price' });
});

test('the line under the title pushes the body down, and boxes fit the room left', () => {
  const plain = headBox({ title: 'Short title' }), led = headBox({ title: 'Short title', lead: 'One sentence with the main point.' });
  assert.equal(plain.lead, '');
  assert.ok(led.bodyTop > plain.bodyTop && led.leadTop < led.bodyTop);
  const s = { title: 'Plan', bullets: ['**Find:** a station', '**Swap:** fast', '**Pay:** per swap'] };
  const room = 48.75 - led.bodyTop, cb = cardBox(s, room);
  assert.ok(cb.h <= room && cb.h >= room * 0.7, 'cards fill most of the room: ' + cb.h + ' of ' + room);
  const fb = figBox([['$100B', 'market'], ['150%', 'growth']], room);
  assert.ok(fb.h <= room - 5, 'figures leave room for a note');
});

test('only the first paragraph settings of a line are kept in PowerPoint XML', () => {
  const xml = '<a:p><a:pPr algn="l"/><a:r><a:t>a</a:t></a:r><a:pPr algn="l"/><a:r><a:t>b</a:t></a:r></a:p>';
  assert.equal(fixParaXml(xml), '<a:p><a:pPr algn="l"/><a:r><a:t>a</a:t></a:r><a:r><a:t>b</a:t></a:r></a:p>');
});
