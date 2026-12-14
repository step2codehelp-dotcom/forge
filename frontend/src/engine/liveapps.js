// Agent mode's live apps: the agent looks up real places, films and web pages with server tools, Forge shows the
// results as A2UI cards the person picks from, the agent asks for what is missing with A2UI forms, and a last
// card links to the provider's own site to book or order and pay. Forge never books, holds seats or takes money.
import { VERSION } from './a2ui.js';

export const MAX_ROUNDS = 5;
export const PLACE_KINDS = ['restaurant', 'cafe', 'fast_food', 'food', 'bar', 'cinema', 'theatre', 'bus_station', 'train_station', 'hotel', 'pharmacy', 'hospital'];

// ---------------------------------------------------------------- is this a live-app request?
const NOUN = /\b(tickets?|movies?|films?|cinemas?|theat(re|er)s?|multiplex|show ?times?|showtimes|bus(es)?|coach(es)?|restaurants?|caf(e|é)s?|food|dinner|lunch|breakfast|biryani|pizza|burgers?|dosa|meals?|takeaway|take-away|delivery|hotels?|pharmac(y|ies)|chemist)\b/i;
const VERB = /\b(book|booking|reserve|reservation|order|find|search|show me|get me|where|which|what'?s on|near|nearby|around|open now|tonight|today|tomorrow|this weekend|deliver|need|want|looking for)\b/i;
const NOT = /\b(essay|report|paper|papers|article|review of|research|slides?|presentation|spreadsheet|code|algorithm|story|poem|summar(y|ise|ize)|history of|market|business plan|app that|website for|website that)\b/i;
export function wantsLiveApp(text) {
  const t = String(text || '');
  return t.length <= 600 && NOUN.test(t) && VERB.test(t) && !NOT.test(t);
}

// ---------------------------------------------------------------- the agent's instructions
const TOOL_DOCS = {
  places: '- places: real places from OpenStreetMap, nearest first. args: kind (one of ' + PLACE_KINDS.join(', ') + '), near ("area, city"), cuisine (optional, like "biryani" or "pizza"), radius_m (optional, 300 to 8000).',
  movies: '- movies: films in cinemas now, from TMDB. args: region (two-letter country code, like "IN"), city (for the show-time links).',
  web_search: '- web_search: the web, for bus operators and routes, menus, show times and the like. args: query.',
  handoff: '- handoff: the last step. Forge makes a card with links to finish on the provider\'s site. args: kind ("movie", "bus", "food", "table" or "place"), title, place_id (an id from places, when there is one), city, date (YYYY-MM-DD), time, count (seats, people or portions), from and to (buses), notes.'
};
export function liveSystem(o) {
  const tools = o.tools || {}, today = o.today || new Date().toISOString().slice(0, 10);
  const names = ['places', 'movies', 'web_search'].filter(n => tools[n]).concat('handoff');
  const missing = ['places', 'movies', 'web_search'].filter(n => !tools[n]);
  return [
    'You are Forge\'s live-apps agent. You help the person find real things and get a booking or an order ready: films in cinemas, bus trips, restaurants and food, places nearby. Today is ' + today + '.',
    '',
    'Rules',
    '- Show only real data from the tools below. Never make up a place, film, show time, price, seat, phone number or link. When a tool finds nothing, say so and suggest another search.',
    '- Forge doesn\'t book, hold seats or take payments. The person finishes on the provider\'s own site, where prices, seats and times are confirmed, and pays there. Never ask for card, UPI, bank, OTP, password or ID details.',
    '- Keep your text short: a sentence or two around the cards. The cards carry the details.',
    '- Call one tool at a time. To call one, write only this block and stop:',
    '```tool',
    '{"name":"places","args":{"kind":"cinema","near":"T Nagar, Chennai"}}',
    '```',
    'Forge runs it, shows the results to the person as cards they can pick from, and sends you the results.',
    '',
    'Tools',
    ...names.map(n => TOOL_DOCS[n]),
    missing.length ? 'Not set up on this server: ' + missing.join(', ') + '. Without them, ask for the details with a form and use handoff, which links to search pages on the provider sites.' : null,
    '',
    'To ask the person for details, write a form as an A2UI v' + VERSION + ' card: an ```a2ui block with one JSON message per line.',
    '```a2ui',
    '{"version":"' + VERSION + '","createSurface":{"surfaceId":"details","components":[{"id":"root","component":"Column","children":["title","date","seats","go"]},{"id":"title","component":"Text","text":"PVR Grand Galada","variant":"h4"},{"id":"date","component":"DateTimeInput","label":"Date","value":{"@path":"/date"},"enableDate":true,"required":true},{"id":"seats","component":"TextField","label":"Seats","variant":"number","value":{"@path":"/seats"}},{"id":"go_text","component":"Text","text":"Get the booking ready"},{"id":"go","component":"Button","variant":"primary","child":"go_text","action":{"event":{"name":"details","context":{"date":{"@path":"/date"},"seats":{"@path":"/seats"},"place_id":"node123"}}}}],"dataModel":{"date":"' + today + '","seats":2}}}',
    '```',
    'Components: Text (text, variant h1 to h5, body or caption), Image (url), Row, Column and List (children: a list of ids), Card (child), Divider, Button (child: a Text id, variant primary, default or borderless, action: {"event":{"name","context"}}), TextField (label, value, variant shortText, longText or number), DateTimeInput (label, value, enableDate, enableTime, min), ChoicePicker (label, options [{"label","value"}], value, variant mutuallyExclusive or multipleSelection), CheckBox (label, value), Slider (label, value, min, max). Bind inputs with {"@path":"/name"} and put starting values in dataModel. Exactly one component has the id "root". Ids use letters, digits and _.',
    'When the person presses a button you get "A2UI action: {...}" with the event name and the values they chose.',
    '',
    'How it goes',
    '1. Look things up with a tool. Ask with a form first only when you can\'t search without it (no city, say).',
    '2. The person picks from Forge\'s cards: you get the action "choose" with the item\'s id and name.',
    '3. Ask for what is still missing with one form: date, time, seats or people; from, to and date for buses.',
    '4. Call handoff with everything you know. Then say in one sentence that nothing is booked yet and they book and pay on the provider\'s site with the buttons. Never say anything is booked, reserved, ordered or confirmed.'
  ].filter(x => x !== null).join('\n');
}

// ---------------------------------------------------------------- links
const q = s => encodeURIComponent(String(s || '').replace(/\s+/g, ' ').trim());
export const googleSearch = query => 'https://www.google.com/search?q=' + q(query);
export const mapsSearch = query => 'https://www.google.com/maps/search/?api=1&query=' + q(query);
export const mapsTransit = (from, to) => 'https://www.google.com/maps/dir/?api=1&origin=' + q(from) + '&destination=' + q(to) + '&travelmode=transit';
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const dist = m => typeof m !== 'number' ? '' : m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1) + ' km';
const prettyDate = d => { const x = new Date(String(d || '') + (String(d || '').length === 10 ? 'T12:00:00' : '')); return isNaN(x) ? String(d || '') : x.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' }); };

// ---------------------------------------------------------------- cards from tool results
const T = (id, text, variant) => Object.assign({ id: id, component: 'Text', text: text }, variant ? { variant: variant } : {});
const B = (id, label, action, variant) => [T(id + '_t', label), Object.assign({ id: id, component: 'Button', child: id + '_t', action: action }, variant ? { variant: variant } : {})];
const open = path => ({ functionCall: { call: 'openUrl', args: { url: { '@path': path } } } });
const create = (sid, components, data) => ({ type: 'createSurface', surfaceId: sid, components: components, dataModel: data });

const KIND_NAME = { restaurant: 'Restaurants', cafe: 'Cafés', fast_food: 'Fast food', food: 'Places to eat', bar: 'Bars and pubs', cinema: 'Cinemas', theatre: 'Theatres', bus_station: 'Bus stations', train_station: 'Train stations', hotel: 'Places to stay', pharmacy: 'Pharmacies', hospital: 'Hospitals and clinics' };
function placesCard(sid, args, res) {
  const kind = String(args.kind || ''), items = (res.results || []).map(p => ({
    id: p.id, name: p.name, kind: kind, website: p.website || '', maps_url: p.maps_url || '',
    line: [p.cuisine, dist(p.distance_m), p.delivery ? 'delivers' : '', p.takeaway ? 'takeaway' : ''].filter(Boolean).join(' · '),
    address: p.address || '', hours: p.opening_hours ? 'Hours: ' + p.opening_hours : '', phone: p.phone ? 'Phone: ' + p.phone : ''
  }));
  const head = (KIND_NAME[kind] || 'Places') + (args.cuisine ? ' · ' + args.cuisine : '') + ' near ' + String(res.near || args.near || '').split(',').slice(0, 2).join(',');
  return create(sid, [
    { id: 'root', component: 'Column', children: ['head', 'list', 'foot'] },
    T('head', head, 'h4'),
    { id: 'list', component: 'List', children: { path: '/items', componentId: 'item' } },
    { id: 'item', component: 'Card', child: 'item_col' },
    { id: 'item_col', component: 'Column', children: ['item_name', 'item_line', 'item_addr', 'item_hours', 'item_phone', 'item_btns'] },
    T('item_name', { '@path': 'name' }, 'h5'), T('item_line', { '@path': 'line' }, 'caption'), T('item_addr', { '@path': 'address' }, 'caption'),
    T('item_hours', { '@path': 'hours' }, 'caption'), T('item_phone', { '@path': 'phone' }, 'caption'),
    { id: 'item_btns', component: 'Row', children: ['item_pick', 'item_map', 'item_site'] },
    ...B('item_pick', 'Choose', { event: { name: 'choose', context: { id: { '@path': 'id' }, name: { '@path': 'name' }, kind: { '@path': 'kind' } } } }, 'primary'),
    ...B('item_map', 'Map', open('maps_url')), ...B('item_site', 'Website', open('website')),
    T('foot', (res.note ? res.note + ' ' : '') + (res.attribution || '') + ' · looked up just now', 'caption')
  ], { items: items });
}
function moviesCard(sid, args, res) {
  const city = String(args.city || '').trim(), items = (res.results || []).map(m => ({
    id: m.id, title: m.title, poster: m.poster_url || '', overview: m.overview || '', tmdb_url: m.tmdb_url || '',
    line: [m.rating ? '★ ' + m.rating : '', m.release_date ? 'Released ' + prettyDate(m.release_date) : ''].filter(Boolean).join(' · '),
    times_url: googleSearch(m.title + ' showtimes' + (city ? ' ' + city : ''))
  }));
  return create(sid, [
    { id: 'root', component: 'Column', children: ['head', 'list', 'foot'] },
    T('head', 'In cinemas now' + (city ? ' · ' + city : res.region ? ' · ' + res.region : ''), 'h4'),
    { id: 'list', component: 'List', children: { path: '/items', componentId: 'item' } },
    { id: 'item', component: 'Card', child: 'item_row' },
    { id: 'item_row', component: 'Row', children: ['item_img', 'item_col'], align: 'start' },
    { id: 'item_img', component: 'Image', url: { '@path': 'poster' }, description: { '@path': 'title' }, variant: 'smallFeature' },
    { id: 'item_col', component: 'Column', children: ['item_title', 'item_line', 'item_over', 'item_btns'] },
    T('item_title', { '@path': 'title' }, 'h5'), T('item_line', { '@path': 'line' }, 'caption'), T('item_over', { '@path': 'overview' }, 'caption'),
    { id: 'item_btns', component: 'Row', children: ['item_pick', 'item_times', 'item_more'] },
    ...B('item_pick', 'Choose', { event: { name: 'choose', context: { id: { '@path': 'id' }, name: { '@path': 'title' }, kind: 'movie' } } }, 'primary'),
    ...B('item_times', 'Show times', open('times_url')), ...B('item_more', 'About', open('tmdb_url')),
    T('foot', (res.attribution || '') + ' · ' + (res.note || ''), 'caption')
  ], { items: items });
}
function searchCard(sid, args, res) {
  const items = (res.results || []).map(r => ({ title: r.title, host: hostOf(r.url), snippet: r.snippet || '', url: r.url }));
  return create(sid, [
    { id: 'root', component: 'Column', children: ['head', 'list', 'foot'] },
    T('head', 'On the web: ' + String(args.query || '').slice(0, 80), 'h4'),
    { id: 'list', component: 'List', children: { path: '/items', componentId: 'item' } },
    { id: 'item', component: 'Card', child: 'item_col' },
    { id: 'item_col', component: 'Column', children: ['item_title', 'item_host', 'item_snip', 'item_btns'] },
    T('item_title', { '@path': 'title' }, 'h5'), T('item_host', { '@path': 'host' }, 'caption'), T('item_snip', { '@path': 'snippet' }, 'caption'),
    { id: 'item_btns', component: 'Row', children: ['item_open'] }, ...B('item_open', 'Open', open('url')),
    T('foot', res.attribution || 'Web search', 'caption')
  ], { items: items });
}

// The last card: what is ready, and links to finish on the provider's site. Every link is one Forge built.
export function handoffCard(sid, args, known) {
  const a = args || {}, kind = String(a.kind || 'place').toLowerCase(), place = known || null;
  const title = String(a.title || (place && place.name) || '').slice(0, 120);
  const city = String(a.city || '').slice(0, 80), when = [a.date ? prettyDate(a.date) : '', a.time ? String(a.time).slice(0, 20) : ''].filter(Boolean).join(', ');
  const count = a.count != null && String(a.count).trim() ? String(a.count).slice(0, 20) : '';
  const lines = [], links = [];
  if (kind === 'bus') {
    lines.push([a.from, a.to].filter(Boolean).join(' → ') || title, when, count ? count + (count === '1' ? ' seat' : ' seats') : '');
    links.push({ label: 'Find buses and book', url: googleSearch('bus tickets ' + (a.from || '') + ' to ' + (a.to || '') + ' ' + (a.date || '')) });
    if (a.from && a.to) links.push({ label: 'Route on Google Maps', url: mapsTransit(a.from, a.to) });
  } else if (kind === 'movie') {
    lines.push(title, [place && place.kind === 'cinema' ? place.name : '', city].filter(Boolean).join(', '), when, count ? count + (count === '1' ? ' ticket' : ' tickets') : '');
    links.push({ label: 'Show times and tickets', url: googleSearch(title + ' tickets ' + (place && place.kind === 'cinema' ? place.name + ' ' : '') + city + ' ' + (a.date || '')) });
    if (place && place.website) links.push({ label: 'Cinema\'s website', url: place.website });
  } else {
    lines.push(title, place && place.address ? place.address : city, when, count ? count + (kind === 'table' ? ' people' : kind === 'food' ? ' portions' : '') : '');
    if (place && place.website) links.push({ label: kind === 'food' ? 'Order on their site' : kind === 'table' ? 'Book on their site' : 'Their website', url: place.website });
    if (kind === 'food') links.push({ label: 'Find it on delivery apps', url: googleSearch(title + ' ' + city + ' order online') });
    if (kind === 'table' && !(place && place.website)) links.push({ label: 'Find how to book', url: googleSearch(title + ' ' + city + ' table booking') });
  }
  if (place && place.maps_url) links.push({ label: 'Open in Google Maps', url: place.maps_url });
  else if (title && kind !== 'bus') links.push({ label: 'Open in Google Maps', url: mapsSearch(title + ' ' + (place && place.address || city)) });
  const facts = lines.filter(Boolean);
  if (a.notes) facts.push(String(a.notes).slice(0, 200));
  if (place && place.phone) facts.push(place.phone);
  const data = { links: links.slice(0, 4).map(l => ({ label: l.label, url: l.url, host: hostOf(l.url) })) };
  const comps = [
    { id: 'root', component: 'Column', children: ['head'].concat(facts.map((_, i) => 'fact' + i), ['btns', 'safe']) },
    T('head', 'Not booked yet: finish on their site', 'h4'),
    ...facts.map((f, i) => T('fact' + i, f, i === 0 ? 'h5' : 'body')),
    { id: 'btns', component: 'Row', children: { path: '/links', componentId: 'link' } },
    { id: 'link_t', component: 'Text', text: { '@path': 'label' } },
    { id: 'link', component: 'Button', child: 'link_t', variant: 'primary', action: open('url') },
    T('safe', 'Nothing is booked or paid yet. Forge only finds things and makes these links: you book and pay on the provider\'s own site, where prices, seats and times are confirmed.', 'caption')
  ];
  return { message: create(sid, comps, data), links: data.links, facts: facts };
}

export function toolCard(name, sid, args, res) {
  if (name === 'places') return placesCard(sid, args, res);
  if (name === 'movies') return moviesCard(sid, args, res);
  if (name === 'web_search') return searchCard(sid, args, res);
  return null;
}

// What the agent reads back: the results, short.
export function toolResultText(name, args, res) {
  const head = 'Tool result for ' + name + ' (shown to the person as cards' + (name === 'web_search' ? '' : ' with a Choose button') + '):\n';
  let rows;
  if (name === 'places') rows = (res.results || []).map(p => ({ id: p.id, name: p.name, cuisine: p.cuisine || undefined, distance_m: p.distance_m, address: p.address || undefined, opening_hours: p.opening_hours || undefined, delivery: p.delivery || undefined, has_website: !!p.website }));
  else if (name === 'movies') rows = (res.results || []).map(m => ({ id: m.id, title: m.title, rating: m.rating, release_date: m.release_date }));
  else rows = (res.results || []).map(r => ({ title: r.title, url: r.url, snippet: (r.snippet || '').slice(0, 200) }));
  return head + JSON.stringify({ kind: name === 'places' ? args.kind : undefined, near: res.near, results: rows, note: res.note || undefined });
}

// ---------------------------------------------------------------- reading earlier cards
// An item Forge showed earlier in the chat (a place or a film), by its id.
export function findItem(messages, id) {
  if (!id) return null;
  for (const m of [...(messages || [])].reverse()) {
    const st = m && m.a2ui;
    if (!st || !st.s) continue;
    for (const sid of st.order || []) {
      const s = st.s[sid];
      const hit = s && s.by === 'forge' && Array.isArray(s.data && s.data.items) && s.data.items.find(x => x && x.id === id);
      if (hit) return hit;
    }
  }
  return null;
}
// Links Forge itself showed in this chat: a card the model writes may reuse them.
export function trustedUrls(messages) {
  const out = new Set();
  const walk = v => { if (typeof v === 'string') { if (/^https:\/\//i.test(v)) out.add(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
  for (const m of messages || []) {
    const st = m && m.a2ui;
    if (st && st.s) Object.values(st.s).forEach(s => { if (s.by === 'forge') walk(s.data); });
    (m && m.liveTools || []).forEach(t => (t.urls || []).forEach(u => out.add(u)));
  }
  return out;
}
// A chat that is in the middle of a live app keeps going in it ("2 seats, tomorrow").
export function inLiveApp(messages) {
  const last = [...(messages || [])].reverse().find(m => m && m.role === 'ai');
  return !!(last && last.liveApp && !last.liveDone);
}
// A short note of the lookups, for later turns (the model doesn't see cards).
export function liveContext(msg) {
  const t = (msg && msg.liveTools) || [];
  if (!t.length) return '';
  return '[Earlier in this answer Forge ran: ' + t.map(x => x.name + ' ' + JSON.stringify(x.args) + ' → ' + x.summary).join('; ') + ']';
}
