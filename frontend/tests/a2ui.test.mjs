import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A2 from '../src/engine/a2ui.js';
import * as LA from '../src/engine/liveapps.js';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const R = (st, o) => A2.renderAll(st, Object.assign({ mid: 'm1', esc: esc }, o || {}));
const form = '{"version":"1.0","createSurface":{"surfaceId":"details","components":[' +
  '{"id":"root","component":"Column","children":["title","date","seats","go"]},' +
  '{"id":"title","component":"Text","text":"PVR Grand","variant":"h4"},' +
  '{"id":"date","component":"DateTimeInput","label":"Date","value":{"@path":"/date"},"enableDate":true,"required":true},' +
  '{"id":"seats","component":"TextField","label":"Seats","variant":"number","value":{"@path":"/seats"}},' +
  '{"id":"go_t","component":"Text","text":"Get the booking ready"},' +
  '{"id":"go","component":"Button","variant":"primary","child":"go_t","action":{"event":{"name":"details","context":{"date":{"@path":"/date"},"seats":{"@path":"/seats"},"place_id":"node1"}}}}' +
  '],"dataModel":{"date":"2026-12-19","seats":2}}}';

test('an answer is split into text, A2UI messages and a tool call', () => {
  const a = A2.splitAnswer('Which day?\n\n```a2ui\n' + form + '\n```\n\nThanks.');
  assert.equal(a.text, 'Which day?\n\nThanks.');
  assert.equal(a.messages.length, 1);
  assert.equal(a.messages[0].type, 'createSurface');
  assert.equal(a.tool, null);
  const t = A2.splitAnswer('```tool\n{"name":"places","args":{"kind":"cinema","near":"T Nagar, Chennai"}}\n```');
  assert.deepEqual(t.tool, { name: 'places', args: { kind: 'cinema', near: 'T Nagar, Chennai' } });
  assert.equal(t.text, '');
  // While streaming, a block that has not closed yet is hidden too.
  assert.equal(A2.visibleText('Looking…\n```tool\n{"name":"pla'), 'Looking…');
  // A ```json block is A2UI only when it reads as A2UI; other JSON stays in the text.
  assert.equal(A2.splitAnswer('```json\n' + form + '\n```').messages.length, 1);
  assert.match(A2.splitAnswer('```json\n{"a":1}\n```').text, /"a":1/);
});

test('cards draw from the data model, and fields write back to it', () => {
  const { state, errors } = A2.applyMessages(null, A2.splitAnswer('```a2ui\n' + form + '\n```').messages, 'model');
  assert.deepEqual(errors, []);
  const h = R(state);
  assert.match(h, /class="a2-t a2-h4"[^>]*>PVR Grand</);
  assert.match(h, /type="date" data-a2-bind="\/date" value="2026-12-19"/);
  assert.match(h, /type="number"[^>]*value="2"/);
  assert.match(h, /data-act="a2-act" data-a2-c="go"/);
  assert.ok(A2.setField(state, 'details', '/seats', 4));
  const r = A2.actionFor(state, 'details', 'go', '');
  assert.equal(r.action.name, 'details');
  assert.deepEqual(r.action.context, { date: '2026-12-19', seats: 4, place_id: 'node1' });
  assert.equal(r.label, 'Get the booking ready · 2026-12-19 · 4');
  assert.match(A2.actionMessage(r.action), /^A2UI action: \{"version":"1.0","action":\{"name":"details"/);
});

test('a required field must be filled before the button sends', () => {
  const { state } = A2.applyMessages(null, A2.splitAnswer('```a2ui\n' + form + '\n```').messages);
  A2.setField(state, 'details', '/date', '');
  assert.match(A2.actionFor(state, 'details', 'go', '').error, /Fill in Date first/);
});

test('templates repeat a component for each item, with paths read inside the item', () => {
  const card = LA.toolCard('places', 'forge_places_1', { kind: 'cinema', near: 'T Nagar' }, {
    near: 'T. Nagar, Chennai', attribution: 'Data © OpenStreetMap contributors (ODbL)',
    results: [{ id: 'node1', name: 'AGS <Cinemas>', cuisine: '', distance_m: 420, address: '12 Usman Road', opening_hours: '', website: 'https://agscinemas.com', maps_url: 'https://www.google.com/maps/search/?api=1&query=AGS' },
      { id: 'way2', name: 'Kasi Talkies', distance_m: 1800, website: '', maps_url: 'https://www.google.com/maps/search/?api=1&query=Kasi' }]
  });
  const { state } = A2.applyMessages(null, [card], 'forge');
  const h = R(state);
  assert.equal((h.match(/class="a2-card"/g) || []).length, 2);
  assert.match(h, />AGS &lt;Cinemas&gt;</, 'names are escaped');
  assert.match(h, /420 m/);
  assert.match(h, /1\.8 km/);
  assert.equal((h.match(/>Website</g) || []).length, 1, 'a place with no website has no Website button');
  assert.match(h, /href="https:\/\/agscinemas\.com" target="_blank" rel="noopener noreferrer nofollow"/);
  const r = A2.actionFor(state, 'forge_places_1', 'item_pick', '/items/1');
  assert.deepEqual(r.action.context, { id: 'way2', name: 'Kasi Talkies', kind: 'cinema' });
  assert.equal(r.label, 'Choose · Kasi Talkies');
  assert.equal(LA.findItem([{ a2ui: state }], 'node1').name, 'AGS <Cinemas>');
});

test('Forge never asks for payment or login details in a card', () => {
  const msgs = A2.splitAnswer('```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"pay","components":[{"id":"root","component":"Column","children":["card","upi","pw","name"]},' +
    '{"id":"card","component":"TextField","label":"Card number","value":{"@path":"/c"}},{"id":"upi","component":"TextField","label":"UPI ID","value":{"@path":"/u"}},' +
    '{"id":"pw","component":"TextField","label":"Secret","variant":"obscured","value":{"@path":"/p"}},{"id":"name","component":"TextField","label":"Your name","value":{"@path":"/n"}}]}}\n```').messages;
  const h = R(A2.applyMessages(null, msgs).state);
  assert.equal((h.match(/class="a2-safe"/g) || []).length, 3);
  assert.equal((h.match(/<input/g) || []).length, 1);
  assert.match(h, /Your name/);
});

test('links are https only, and a link the model wrote is marked unchecked', () => {
  const card = (url) => '```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"s","components":[{"id":"root","component":"Row","children":["b"]},{"id":"b_t","component":"Text","text":"Book"},' +
    '{"id":"b","component":"Button","child":"b_t","action":{"functionCall":{"call":"openUrl","args":{"url":"' + url + '"}}}}]}}\n```';
  const draw = (url, trusted) => R(A2.applyMessages(null, A2.splitAnswer(card(url)).messages, 'model').state, { trusted: u => trusted.includes(u) });
  assert.doesNotMatch(draw('javascript:alert(1)', []), /<a /);
  assert.doesNotMatch(draw('http://example.com', []), /<a /);
  assert.match(draw('https://pay.example.com/x', []), /a2-untrusted[\s\S]*unchecked/);
  assert.doesNotMatch(draw('https://in.bookmyshow.com/', ['https://in.bookmyshow.com/']), /a2-untrusted/);
});

test('images are https only, and unknown components and bad ids are left out', () => {
  const msgs = A2.splitAnswer('```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"s","components":[{"id":"root","component":"Column","children":["a","b","c"]},' +
    '{"id":"a","component":"Image","url":"http://x/y.png"},{"id":"b","component":"Image","url":"https://image.tmdb.org/t/p/w342/a.jpg","description":"Poster"},{"id":"c","component":"Script","src":"x"},' +
    '{"id":"bad id","component":"Text","text":"no"}]}}\n```').messages;
  const r = A2.applyMessages(null, msgs);
  assert.equal(r.errors.length, 1);
  const h = R(r.state);
  assert.equal((h.match(/<img/g) || []).length, 1);
  assert.match(h, /referrerpolicy="no-referrer"/);
  assert.doesNotMatch(h, /Script|no</);
});

test('the older A2UI shapes are read too', () => {
  const msgs = A2.splitAnswer('```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"s","components":[{"id":"root","component":{"Column":{"children":["t"]}}},' +
    '{"id":"t","component":{"Text":{"text":{"literalString":"Hello"}}}}]}}\n{"version":"1.0","updateDataModel":{"surfaceId":"s","path":"/x","value":3}}\n```').messages;
  const { state } = A2.applyMessages(null, msgs);
  assert.match(R(state), />Hello</);
  assert.equal(state.s.s.data.x, 3);
  A2.applyMessages(state, [{ type: 'deleteSurface', surfaceId: 's' }]);
  assert.deepEqual(state.order, []);
});

test('a choice picker keeps one value or many', () => {
  const msgs = A2.splitAnswer('```a2ui\n{"version":"1.0","createSurface":{"surfaceId":"s","components":[{"id":"root","component":"ChoicePicker","label":"How","value":{"@path":"/how"},' +
    '"variant":"mutuallyExclusive","options":[{"label":"Delivery","value":"d"},{"label":"Table","value":"t"}]}],"dataModel":{"how":["d"]}}}\n```').messages;
  const { state } = A2.applyMessages(null, msgs);
  assert.match(R(state), /a2-chip on"[^>]*data-v="d"/);
  A2.toggleChoice(state, 's', '/how', 't', true);
  assert.deepEqual(state.s.s.data.how, ['t']);
  assert.equal(A2.actionLabel('Go', { how: ['table'], people: 2, place_id: 'node1' }), 'Go · table · 2');
});

test('booking requests start a live app; writing about bookings does not', () => {
  for (const t of ['Find cinemas near T Nagar, Chennai and get 2 tickets ready for Saturday', 'book a bus from Chennai to Bangalore tomorrow',
    'order biryani near Anna Nagar', 'where can I eat dinner near Koramangala tonight']) assert.ok(LA.wantsLiveApp(t), t);
  for (const t of ['Write a research report on the movie ticket market in India', 'Make a pitch deck on bus fleets', 'What is a good name for a cat?',
    'Build a website for a restaurant']) assert.ok(!LA.wantsLiveApp(t), t);
  assert.ok(LA.inLiveApp([{ role: 'ai', liveApp: true }]));
  assert.ok(!LA.inLiveApp([{ role: 'ai', liveApp: true, liveDone: true }]));
});

test('the hand-off card links only to pages Forge built, and says Forge takes no payment', () => {
  const place = { id: 'node1', name: 'AGS Cinemas', kind: 'cinema', website: 'https://agscinemas.com', maps_url: 'https://www.google.com/maps/search/?api=1&query=AGS' };
  const h = LA.handoffCard('forge_handoff_1', { kind: 'movie', title: 'Dune: Part Three', city: 'Chennai', date: '2026-12-19', count: 2, place_id: 'node1' }, place);
  assert.deepEqual(h.links.map(l => l.host), ['google.com', 'agscinemas.com', 'google.com']);
  assert.match(h.links[0].url, /^https:\/\/www\.google\.com\/search\?q=Dune%3A%20Part%20Three%20tickets%20AGS%20Cinemas%20Chennai%202026-12-19$/);
  assert.ok(h.facts.includes('2 tickets'));
  const { state } = A2.applyMessages(null, [h.message], 'forge');
  const html = R(state);
  assert.equal((html.match(/<a class="a2-btn a2-link primary"/g) || []).length, 3);
  assert.match(html, /Not booked yet/);
  assert.match(html, /Nothing is booked or paid yet/);
  const bus = LA.handoffCard('h', { kind: 'bus', from: 'Chennai', to: 'Bangalore', date: '2026-12-20', count: 1 });
  assert.match(bus.links[1].url, /travelmode=transit/);
  assert.ok(bus.facts.includes('1 seat'));
  assert.deepEqual([...LA.trustedUrls([{ a2ui: state }])].sort(), h.links.map(l => l.url).filter((u, i, a) => a.indexOf(u) === i).sort());
});

test('the agent is told the rules and only the tools this server has', () => {
  const s = LA.liveSystem({ tools: { places: true, movies: false, web_search: false }, today: '2026-12-14' });
  assert.match(s, /Today is 2026-12-14/);
  assert.match(s, /- places:/);
  assert.doesNotMatch(s, /- movies:/);
  assert.match(s, /Not set up on this server: movies, web_search/);
  assert.match(s, /Never ask for card, UPI/);
  assert.match(s, /Never say anything is booked/);
  assert.match(s, /Never make up a place/);
  // The example card in the instructions is itself a valid A2UI card.
  const example = s.match(/```a2ui\n([\s\S]*?)\n```/)[1];
  const r = A2.applyMessages(null, A2.splitAnswer('```a2ui\n' + example + '\n```').messages);
  assert.deepEqual(r.errors, []);
  assert.match(R(r.state), /Get the booking ready/);
});

test('a stream shaped like the A2UI v1.0 spec draws, binds and answers in v1.0 form', () => {
  const stream = [
    { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json', components: [
      { id: 'root', component: 'Column', children: ['greeting', 'user_name', 'first', 'submit_button'] },
      { id: 'greeting', component: 'Text', text: 'Hello' },
      { id: 'user_name', component: 'Text', text: { '@path': '/name' } },
      { id: 'first', component: 'TextField', label: 'First name', value: { '@path': '/contact/firstName' } },
      { id: 'submit_button', component: 'Button', child: 'submit_button_label', action: { event: { name: 'submit_form', userMessage: 'Submitted order #123', context: { itemId: '123', first: { '@path': '/contact/firstName' } } } } },
      { id: 'submit_button_label', component: 'Text', text: 'Send Message' }] } },
    { version: '1.0', updateDataModel: { surfaceId: 'demo', path: '/name', value: 'Asha' } },
    { version: '1.0', updateDataModel: { surfaceId: 'demo', path: '/contact', value: { firstName: 'Asha' } } },
    { version: '1.0', callRendererFunction: { surfaceId: 'demo', name: 'noop' } },
    { version: '1.0', agentFunctionResponse: { surfaceId: 'demo', value: 1 } }
  ];
  const parsed = A2.splitAnswer('```a2ui\n' + stream.map(m => JSON.stringify(m)).join('\n') + '\n```');
  assert.deepEqual(parsed.errors, [], 'the function messages are valid v1.0, just not used in a chat');
  const { state, errors } = A2.applyMessages(null, parsed.messages);
  assert.deepEqual(errors, []);
  const html = R(state);
  assert.match(html, />Hello<[\s\S]*>Asha<[\s\S]*value="Asha"[\s\S]*Send Message/);
  const r = A2.actionFor(state, 'demo', 'submit_button', '');
  assert.deepEqual(r.action.context, { itemId: '123', first: 'Asha' });
  assert.equal(r.label, 'Submitted order #123');
  assert.match(A2.actionMessage(r.action), /^A2UI action: \{"version":"1.0","action":\{"name":"submit_form","surfaceId":"demo","sourceComponentId":"submit_button","timestamp":"/);
});
