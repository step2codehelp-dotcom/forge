// A2UI (Agent-to-User Interface) v1.0: an agent describes a small UI as JSON messages and the app draws it with
// its own components, so the agent never sends code. Spec: https://a2ui.org (Apache 2.0). This is Forge's own
// renderer for the parts of the basic catalog that fit a chat; no code from the A2UI project is bundled.
//
// State kept on a message: { order: [surfaceId], s: { [surfaceId]: { components: { [id]: component }, data, by, ui } } }.
// `by` is "forge" for cards Forge made from a lookup (their links are trusted) or "model" for cards the model wrote.

export const VERSION = '1.0';
const KINDS = new Set(['Text', 'Image', 'Icon', 'Row', 'Column', 'List', 'Card', 'Tabs', 'Divider', 'Modal', 'Button', 'CheckBox', 'TextField', 'ChoicePicker', 'Slider', 'DateTimeInput']);
const TYPES = ['createSurface', 'updateComponents', 'updateDataModel', 'deleteSurface'];
// v1.0 messages for calling functions in the renderer or the agent: valid, but a chat card has none to call.
const SKIPPED = ['callRendererFunction', 'agentFunctionResponse'];
const ID = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const MAX_COMPONENTS = 250, MAX_SURFACES = 12, MAX_DEPTH = 24, MAX_ITEMS = 40;
// Forge never asks for these in a card: they are typed on the provider's own page.
export const SENSITIVE = /\b(card ?(number|no)|credit|debit|cvv|cvc|expiry|upi|vpa|otp|one[- ]time|password|passcode|\bpin\b|aadhaa?r|\bpan\b|passport|ssn|social security|bank|account number|ifsc|routing)\b/i;

const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------- JSON Pointer (RFC 6901)
function parts(p) {
  if (!p || p === '/') return [];
  return String(p).replace(/^\//, '').split('/').map(x => x.replace(/~1/g, '/').replace(/~0/g, '~'));
}
export function getPath(data, p) {
  let v = data;
  for (const k of parts(p)) { if (v == null || typeof v !== 'object') return undefined; v = v[k]; }
  return v;
}
export function setPath(data, p, value) {
  const ks = parts(p);
  if (!ks.length) return value && typeof value === 'object' ? value : data;
  let v = data;
  ks.forEach((k, i) => {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
    if (i === ks.length - 1) { if (value === null) { if (Array.isArray(v)) v.splice(+k, 1); else delete v[k]; } else v[k] = value; return; }
    if (v[k] == null || typeof v[k] !== 'object') v[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    v = v[k];
  });
  return data;
}
export const absPath = (p, scope) => String(p).startsWith('/') ? String(p) : (scope || '') + '/' + String(p).replace(/^\.\//, '');

// A property's value: a literal, or a binding to the data model ({"@path": "/x"}, relative inside a template).
// Older A2UI wrote {"path"} and {"literalString"}: they are read too.
function bindingOf(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const p = v['@path'] !== undefined ? v['@path'] : v.path;
  return typeof p === 'string' && !('componentId' in v) ? p : null;
}
export function resolve(v, data, scope) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const b = bindingOf(v);
    if (b !== null) return getPath(data, absPath(b, scope));
    for (const k of ['literalString', 'literalNumber', 'literalBoolean', 'literal']) if (k in v) return v[k];
    if (v.call === 'formatString' || v.call === 'formatNumber' || v.call === 'formatCurrency' || v.call === 'formatDate') return callFormat(v, data, scope);
  }
  return v;
}
function callFormat(v, data, scope) {
  const a = v.args || {}, val = resolve(a.value, data, scope);
  if (v.call === 'formatString') return String(resolve(a.value !== undefined ? a.value : a.template, data, scope) || '').replace(/\$\{([^}]+)\}/g, (_, p) => { const x = getPath(data, absPath(p.trim(), scope)); return x == null ? '' : String(x); });
  if (v.call === 'formatCurrency' && typeof val === 'number') { try { return new Intl.NumberFormat('en', { style: 'currency', currency: String(resolve(a.currency, data, scope) || 'INR') }).format(val); } catch (e) { return String(val); } }
  if (v.call === 'formatNumber' && typeof val === 'number') return new Intl.NumberFormat('en').format(val);
  if (v.call === 'formatDate' && val) { const d = new Date(val); return isNaN(d) ? String(val) : d.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
  return val == null ? '' : String(val);
}
const str = v => v == null ? '' : typeof v === 'object' ? '' : String(v);

// ---------------------------------------------------------------- reading the agent's answer
// The answer is text with ```a2ui blocks (JSON lines, or one JSON array) and at most one ```tool block.
// A ```json block counts as A2UI only when all of it reads as A2UI messages.
export function splitAnswer(text) {
  const messages = [], errors = [];
  let tool = null;
  const clean = String(text || '').replace(/```(a2ui|tool|json)[^\n]*\n?([\s\S]*?)(?:```|$)/g, (all, kind, body) => {
    if (kind === 'tool') { if (!tool) tool = parseTool(body, errors); return ''; }
    if (kind === 'json') {
      const tmp = [], errs = [];
      readMessages(body, tmp, errs);
      if (!tmp.length || errs.length) { const t = parseTool(body, []); if (t && !tool && !tmp.length) { tool = t; return ''; } return all; }
      messages.push(...tmp); return '';
    }
    readMessages(body, messages, errors);
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { text: clean, messages: messages, tool: tool, errors: errors };
}
export const visibleText = text => splitAnswer(text).text;

export function parseTool(body, errors) {
  let v = null;
  try { v = JSON.parse(String(body || '').trim()); } catch (e) { if (errors) errors.push('The tool call is not JSON.'); return null; }
  if (Array.isArray(v)) v = v[0];
  if (!v || typeof v !== 'object') return null;
  const name = String(v.name || v.tool || '').trim().toLowerCase();
  if (!/^[a-z_]{2,32}$/.test(name)) { if (errors) errors.push('The tool call has no name.'); return null; }
  const args = v.args || v.arguments || v.input || v.parameters || {};
  return { name: name, args: args && typeof args === 'object' && !Array.isArray(args) ? args : {} };
}

function readMessages(body, out, errors) {
  let items;
  const src = String(body || '').trim();
  if (!src) return;
  try { const v = JSON.parse(src); items = Array.isArray(v) ? v : [v]; } catch (e) {
    items = [];
    for (const line of src.split('\n')) {
      const l = line.trim().replace(/,$/, '');
      if (!l || l === '[' || l === ']') continue;
      try { items.push(JSON.parse(l)); } catch (er) { errors.push('A line of the A2UI block is not JSON: ' + l.slice(0, 60)); }
    }
  }
  for (const it of items) { const m = checkMessage(it, errors); if (m) out.push(m); }
}
/** A2UI messages given as objects rather than text (Forge's own cards), checked the same way. */
export function checkMessages(items) {
  const errors = [], messages = [];
  for (const it of items || []) { const m = checkMessage(it, errors); if (m) messages.push(m); }
  return { messages: messages, errors: errors };
}
function checkMessage(it, errors) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) { errors.push('An A2UI message is not an object.'); return null; }
  const type = TYPES.find(t => it[t] && typeof it[t] === 'object');
  if (!type && SKIPPED.some(t => it[t])) return null;
  if (!type) { errors.push('Not an A2UI message: ' + Object.keys(it).slice(0, 3).join(', ')); return null; }
  const body = it[type];
  if (typeof body.surfaceId !== 'string' || !ID.test(body.surfaceId)) { errors.push(type + ' needs a surfaceId made of letters, digits and _.'); return null; }
  return Object.assign({ type: type }, body);
}

// ---------------------------------------------------------------- applying messages
export function applyMessages(state, messages, by) {
  const st = state && state.s ? state : { order: [], s: {} };
  const errors = [];
  for (const m of messages || []) {
    const sid = m.surfaceId;
    if (m.type === 'deleteSurface') { delete st.s[sid]; st.order = st.order.filter(x => x !== sid); continue; }
    if (m.type === 'createSurface' || !st.s[sid]) {
      if (!st.s[sid]) {
        if (st.order.length >= MAX_SURFACES) { errors.push('Too many cards in one answer.'); continue; }
        st.order.push(sid);
      }
      st.s[sid] = { components: {}, data: {}, by: by || 'model', ui: {} };
    }
    const s = st.s[sid];
    if (m.type === 'createSurface') {
      if (m.dataModel && typeof m.dataModel === 'object' && !Array.isArray(m.dataModel)) s.data = clone(m.dataModel);
      if (Array.isArray(m.components)) putComponents(s, m.components, errors);
    } else if (m.type === 'updateComponents') putComponents(s, Array.isArray(m.components) ? m.components : [], errors);
    else if (m.type === 'updateDataModel') {
      if (!('value' in m)) { errors.push('updateDataModel needs a value.'); continue; }
      s.data = setPath(s.data, m.path || '/', clone(m.value));
    }
  }
  for (const sid of st.order) if (st.s[sid] && !st.s[sid].components.root) errors.push('Card "' + sid + '" has no component with id "root".');
  return { state: st, errors: errors };
}
// One component: {id, component: "Text", ...props}. Older A2UI wrote {id, component: {Text: {...props}}}.
export function normComponent(c) {
  if (!c || typeof c !== 'object') return null;
  let out = c;
  if (c.component && typeof c.component === 'object') {
    const kind = Object.keys(c.component)[0];
    out = Object.assign({ id: c.id }, c.component[kind] || {}, { component: kind });
  }
  if (typeof out.id !== 'string' || !ID.test(out.id) || typeof out.component !== 'string') return null;
  return KINDS.has(out.component) ? out : { id: out.id, component: 'Unsupported', name: out.component.slice(0, 40) };
}
function putComponents(s, list, errors) {
  for (const raw of list) {
    const c = normComponent(raw);
    if (!c) { errors.push('A component needs an id (letters, digits, _) and a component name.'); continue; }
    if (!s.components[c.id] && Object.keys(s.components).length >= MAX_COMPONENTS) { errors.push('Too many components in one card.'); break; }
    s.components[c.id] = c;
  }
}

// ---------------------------------------------------------------- drawing
// o: { mid (message id), esc, inline (markdown in a line), icon(name), trusted(url), disabled }
export function renderSurface(state, sid, o) {
  const s = state && state.s && state.s[sid];
  if (!s || !s.components.root) return '';
  const ctx = { s: s, sid: sid, o: o, seen: 0 };
  return '<div class="a2-surface' + (s.by === 'forge' ? ' a2-forge' : '') + '" data-a2-m="' + o.esc(o.mid) + '" data-a2-s="' + o.esc(sid) + '">' + draw(ctx, 'root', '', 0) + '</div>';
}
export function renderAll(state, o) {
  return state && state.order ? state.order.map(sid => renderSurface(state, sid, o)).join('') : '';
}
const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end', spaceBetween: 'space-between', spaceAround: 'space-around', spaceEvenly: 'space-evenly', stretch: 'stretch' };
const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' };

function kids(ctx, c, scope, depth) {
  const ch = c.children;
  if (Array.isArray(ch)) return ch.map(id => draw(ctx, id, scope, depth + 1)).join('');
  if (ch && typeof ch === 'object' && typeof ch.componentId === 'string') {
    const base = absPath(ch.path || '', scope), list = getPath(ctx.s.data, base);
    const keys = Array.isArray(list) ? list.map((_, i) => i).slice(0, MAX_ITEMS) : list && typeof list === 'object' ? Object.keys(list).slice(0, MAX_ITEMS) : [];
    return keys.map(k => draw(ctx, ch.componentId, base + '/' + k, depth + 1)).join('');
  }
  return '';
}
function attrs(ctx, c, scope) {
  const e = ctx.o.esc;
  return ' data-a2-c="' + e(c.id) + '"' + (scope ? ' data-a2-scope="' + e(scope) + '"' : '');
}
function fieldPath(c, scope) {
  const b = bindingOf(c.value);
  return b !== null ? absPath(b, scope) : '/_' + c.id + (scope ? scope.replace(/\//g, '_') : '');
}
function label(ctx, c, scope) { return str(resolve(c.label, ctx.s.data, scope)); }

function draw(ctx, id, scope, depth) {
  const c = ctx.s.components[id], o = ctx.o, e = o.esc, data = ctx.s.data;
  if (!c || depth > MAX_DEPTH || ++ctx.seen > 1500) return '';
  const R = (v) => resolve(v, data, scope);
  switch (c.component) {
    case 'Text': {
      const t = str(R(c.text));
      if (!t) return '';
      const v = String(c.variant || c.usageHint || 'body'), h = /^h[1-5]$/.test(v) ? v : '';
      return '<div class="a2-t' + (h ? ' a2-' + h : v === 'caption' ? ' a2-cap' : '') + '"' + attrs(ctx, c, scope) + '>' + (o.inline ? o.inline(t) : e(t)) + '</div>';
    }
    case 'Image': {
      const url = str(R(c.url));
      if (!/^https:\/\//i.test(url)) return '';
      const fit = ['contain', 'cover', 'fill', 'none', 'scale-down'].includes(c.fit) ? c.fit : 'cover';
      return '<img class="a2-img a2-img-' + e(String(c.variant || 'mediumFeature')) + '" src="' + e(url) + '" alt="' + e(str(R(c.description))) + '" loading="lazy" referrerpolicy="no-referrer" style="object-fit:' + fit + '"' + attrs(ctx, c, scope) + '>';
    }
    case 'Icon': return o.icon ? '<span class="a2-ic"' + attrs(ctx, c, scope) + '>' + o.icon(str(R(c.name))) + '</span>' : '';
    case 'Row': case 'Column': case 'List': {
      const dir = c.component === 'Row' || (c.component === 'List' && c.direction === 'horizontal') ? 'row' : 'col';
      const st = (JUSTIFY[c.justify] ? 'justify-content:' + JUSTIFY[c.justify] + ';' : '') + (ALIGN[c.align] ? 'align-items:' + ALIGN[c.align] + ';' : '');
      const inner = kids(ctx, c, scope, depth);
      return inner ? '<div class="a2-' + dir + (c.component === 'List' ? ' a2-list' : '') + '"' + (st ? ' style="' + st + '"' : '') + attrs(ctx, c, scope) + '>' + inner + '</div>' : '';
    }
    case 'Card': { const inner = draw(ctx, c.child, scope, depth + 1) || kids(ctx, c, scope, depth); return inner ? '<div class="a2-card"' + attrs(ctx, c, scope) + '>' + inner + '</div>' : ''; }
    case 'Divider': return '<hr class="a2-div">';
    case 'Tabs': {
      const tabs = Array.isArray(c.tabs) ? c.tabs.slice(0, 8) : [];
      if (!tabs.length) return '';
      const key = c.id + (scope || ''), sel = Math.min((ctx.s.ui && ctx.s.ui.tab && ctx.s.ui.tab[key]) || 0, tabs.length - 1);
      return '<div class="a2-tabs"' + attrs(ctx, c, scope) + '><div class="a2-tabbar" role="tablist">' + tabs.map((t, i) => '<button type="button" role="tab" aria-selected="' + (i === sel) + '" class="a2-tab' + (i === sel ? ' on' : '') + '" data-act="a2-tab" data-key="' + e(key) + '" data-i="' + i + '"' + (o.disabled ? ' disabled' : '') + '>' + e(str(R(t.title)) || 'Tab ' + (i + 1)) + '</button>').join('') +
        '</div><div class="a2-tabbody">' + draw(ctx, tabs[sel].child, scope, depth + 1) + '</div></div>';
    }
    case 'Modal': {
      const t = ctx.s.components[c.trigger], tl = t && t.component === 'Button' ? draw(ctx, t.child, scope, depth + 1) || e(str(R(t.label))) : draw(ctx, c.trigger, scope, depth + 1);
      return '<details class="a2-modal"' + attrs(ctx, c, scope) + '><summary>' + (tl || 'More') + '</summary>' + draw(ctx, c.content, scope, depth + 1) + '</details>';
    }
    case 'Button': return button(ctx, c, scope, depth);
    case 'CheckBox': {
      const p = fieldPath(c, scope), on = !!getPath(data, p);
      return '<label class="a2-check"' + attrs(ctx, c, scope) + '><input type="checkbox" data-a2-bind="' + e(p) + '"' + (on ? ' checked' : '') + (o.disabled ? ' disabled' : '') + '><span>' + e(label(ctx, c, scope)) + '</span></label>';
    }
    case 'TextField': {
      const l = label(ctx, c, scope);
      if (c.variant === 'obscured' || SENSITIVE.test(l) || SENSITIVE.test(str(R(c.placeholder)))) return sensitiveNote(e, l);
      const p = fieldPath(c, scope), v = getPath(data, p), ph = str(R(c.placeholder));
      const common = ' data-a2-bind="' + e(p) + '"' + (c.variant === 'number' ? ' data-a2-num="1"' : '') + (ph ? ' placeholder="' + e(ph) + '"' : '') + (o.disabled ? ' disabled' : '') + (isRequired(c) ? ' required aria-required="true"' : '');
      const field = c.variant === 'longText' ? '<textarea rows="3" maxlength="2000"' + common + '>' + e(str(v)) + '</textarea>'
        : '<input type="' + (c.variant === 'number' ? 'number' : 'text') + '" maxlength="300" value="' + e(str(v)) + '"' + (c.variant === 'number' ? ' inputmode="numeric" min="0"' : '') + common + '>';
      return '<label class="a2-field"' + attrs(ctx, c, scope) + '>' + (l ? '<span>' + e(l) + (isRequired(c) ? ' <i>*</i>' : '') + '</span>' : '') + field + '</label>';
    }
    case 'DateTimeInput': {
      const p = fieldPath(c, scope), v = str(getPath(data, p)), date = c.enableDate !== false, time = !!c.enableTime;
      const type = date && time ? 'datetime-local' : time ? 'time' : 'date';
      const norm = x => type === 'date' ? String(x).slice(0, 10) : type === 'datetime-local' ? String(x).slice(0, 16) : String(x).slice(-8, -3) || String(x);
      const lim = (k, x) => { const y = str(R(x)); return y ? ' ' + k + '="' + e(norm(y)) + '"' : ''; };
      return '<label class="a2-field"' + attrs(ctx, c, scope) + '><span>' + e(label(ctx, c, scope) || (time && !date ? 'Time' : 'Date')) + (isRequired(c) ? ' <i>*</i>' : '') + '</span><input type="' + type + '" data-a2-bind="' + e(p) + '" value="' + e(v ? norm(v) : '') + '"' +
        lim('min', c.min) + lim('max', c.max) + (o.disabled ? ' disabled' : '') + (isRequired(c) ? ' required aria-required="true"' : '') + '></label>';
    }
    case 'Slider': {
      const p = fieldPath(c, scope), min = +R(c.min) || 0, max = R(c.max) != null ? +R(c.max) : 100, v = getPath(data, p);
      const val = typeof v === 'number' ? v : min;
      return '<label class="a2-field a2-slider"' + attrs(ctx, c, scope) + '><span>' + e(label(ctx, c, scope)) + ' <output>' + e(String(val)) + '</output></span><input type="range" data-a2-bind="' + e(p) + '" data-a2-num="1" min="' + min + '" max="' + max + '" step="' + (+R(c.step) || 1) + '" value="' + val + '"' + (o.disabled ? ' disabled' : '') + '></label>';
    }
    case 'ChoicePicker': {
      const p = fieldPath(c, scope), cur = getPath(data, p), picked = Array.isArray(cur) ? cur.map(String) : cur != null ? [String(cur)] : [];
      const one = c.variant !== 'multipleSelection' && c.maxAllowedSelections !== undefined ? c.maxAllowedSelections === 1 : c.variant !== 'multipleSelection';
      const opts = (Array.isArray(R(c.options)) ? R(c.options) : []).slice(0, 30);
      return '<div class="a2-field a2-choices"' + attrs(ctx, c, scope) + '>' + (label(ctx, c, scope) ? '<span>' + e(label(ctx, c, scope)) + '</span>' : '') + '<div class="a2-chips" role="' + (one ? 'radiogroup' : 'group') + '">' +
        opts.map(op => { const v = str(resolve(op && op.value, data, scope)), l = str(resolve(op && op.label, data, scope)) || v, on = picked.includes(v);
          return '<button type="button" class="a2-chip' + (on ? ' on' : '') + '" role="' + (one ? 'radio' : 'checkbox') + '" aria-checked="' + on + '" data-act="a2-choice" data-bind="' + e(p) + '" data-v="' + e(v) + '" data-one="' + (one ? 1 : 0) + '"' + (o.disabled ? ' disabled' : '') + '>' + e(l) + '</button>'; }).join('') + '</div></div>';
    }
    case 'Unsupported': return '';
    default: return '';
  }
}
function sensitiveNote(e, l) {
  return '<div class="a2-safe">' + e((l ? l + ': ' : '') + 'Forge doesn\'t take payment, login or ID details. You type those only on the provider\'s own page.') + '</div>';
}
const isRequired = c => c.required === true || (Array.isArray(c.checks) && c.checks.some(k => k && (k.call === 'required' || k.name === 'required')));
function buttonText(ctx, c, scope, depth) {
  return draw(ctx, c.child, scope, depth + 1) || ctx.o.esc(str(resolve(c.label !== undefined ? c.label : c.text, ctx.s.data, scope)) || 'OK');
}
// The link a button opens (only https), or '' when it opens none.
export function buttonUrl(s, c, scope) {
  const f = c && c.action && c.action.functionCall;
  if (!f || (f.call || f.name) !== 'openUrl') return '';
  const url = str(resolve(f.args && f.args.url, s.data, scope));
  return /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : '';
}
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
function button(ctx, c, scope, depth) {
  const o = ctx.o, e = o.esc, v = c.variant === 'primary' ? ' primary' : c.variant === 'borderless' ? ' borderless' : '';
  const inner = buttonText(ctx, c, scope, depth);
  const f = c.action && c.action.functionCall;
  if (f) {
    const url = buttonUrl(ctx.s, c, scope);
    if (!url) return '';   // a link with no address (a place with no website) is left out
    const ok = ctx.s.by === 'forge' || (o.trusted && o.trusted(url));
    return '<a class="a2-btn a2-link' + v + (ok ? '' : ' a2-untrusted') + '" href="' + e(url) + '" target="_blank" rel="noopener noreferrer nofollow"' + attrs(ctx, c, scope) +
      ' title="' + e(ok ? 'Opens ' + hostOf(url) + ' in a new tab' : 'The model wrote this link; it did not come from a lookup. Check the address before you use it.') + '">' + inner +
      '<small class="a2-host">' + e(hostOf(url)) + (ok ? '' : ' · unchecked') + ' ↗</small></a>';
  }
  const ev = c.action && c.action.event;
  const name = ev && typeof ev.name === 'string' ? ev.name : '';
  return '<button type="button" class="a2-btn' + v + '" data-act="a2-act"' + attrs(ctx, c, scope) + (name && !o.disabled ? '' : ' disabled') + '>' + inner + '</button>';
}

// ---------------------------------------------------------------- the person acts
// What a button sends back to the agent: its event name and context, resolved now. Fields marked required in the
// same card must be filled first.
// o.noChecks: the button doesn't need the required fields filled in (Forge's own cards: "Skip", "Try again").
export function actionFor(state, sid, cid, scope, o) {
  const s = state && state.s && state.s[sid], c = s && s.components[cid];
  const ev = c && c.action && c.action.event;
  if (!ev || typeof ev.name !== 'string') return { error: 'This button does nothing.' };
  const missing = o && o.noChecks ? [] : Object.values(s.components).filter(x => isRequired(x) && ['TextField', 'DateTimeInput', 'ChoicePicker'].includes(x.component))
    .filter(x => { const v = getPath(s.data, fieldPath(x, scopeOf(x, scope))); return v == null || v === '' || (Array.isArray(v) && !v.length); })
    .map(x => str(resolve(x.label, s.data, scope)) || 'a required field');
  if (missing.length) return { error: 'Fill in ' + missing.slice(0, 3).join(', ') + ' first.' };
  const context = {};
  Object.entries(ev.context && typeof ev.context === 'object' ? ev.context : {}).slice(0, 30).forEach(([k, v]) => { const r = resolve(v, s.data, scope); context[k] = r === undefined ? null : clone(r); });
  const own = typeof ev.userMessage === 'string' && ev.userMessage.trim() ? String(ev.userMessage).replace(/\s+/g, ' ').trim().slice(0, 160) : '';
  const action = { name: ev.name.slice(0, 64), surfaceId: sid, sourceComponentId: cid, timestamp: new Date().toISOString(), context: context };
  // The button's own userMessage is what the person said; otherwise its label and the values chosen.
  return { action: action, label: own || actionLabel(plainText(buttonTextOf(s, c, scope)), context) };
}
// Fields inside a template are read in the same template item as the button.
const scopeOf = (x, scope) => bindingOf(x.value) && !String(bindingOf(x.value)).startsWith('/') ? scope : '';
function buttonTextOf(s, c, scope) {
  const t = c.child && s.components[c.child];
  if (t && t.component === 'Text') return str(resolve(t.text, s.data, scope));
  if (t && t.component === 'Row') return (t.children || []).map(id => s.components[id]).filter(x => x && x.component === 'Text').map(x => str(resolve(x.text, s.data, scope))).join(' ');
  return str(resolve(c.label !== undefined ? c.label : c.text, s.data, scope));
}
const plainText = t => String(t || '').replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim();
export function actionLabel(text, context) {
  const flat = v => Array.isArray(v) && v.every(x => typeof x === 'string' || typeof x === 'number') ? v.join(', ') : v;
  const vals = Object.entries(context || {}).map(([k, v]) => [k, flat(v)]).filter(([k, v]) => !/(^|_)(id|url|lat|lon|kind|type)$/i.test(k) && (typeof v === 'string' || typeof v === 'number') && String(v).trim())
    .map(([, v]) => String(v).trim()).filter((v, i, a) => a.indexOf(v) === i && v.length <= 60 && !/^https?:/i.test(v));
  const head = text || 'Chose';
  return (vals.length ? head + ' · ' + vals.slice(0, 4).join(' · ') : head).slice(0, 160);
}
// What the agent reads: the A2UI client-to-server action message.
export const actionMessage = action => 'A2UI action: ' + JSON.stringify({ version: VERSION, action: action });

// A field changed: the value goes into the card's data model (numbers stay numbers).
export function setField(state, sid, path, value) {
  const s = state && state.s && state.s[sid];
  if (!s || typeof path !== 'string' || !path.startsWith('/')) return false;
  s.data = setPath(s.data || {}, path, value);
  return true;
}
export function toggleChoice(state, sid, path, v, one) {
  const s = state && state.s && state.s[sid];
  if (!s) return false;
  const cur = getPath(s.data, path), list = Array.isArray(cur) ? cur.map(String) : cur != null && cur !== '' ? [String(cur)] : [];
  const next = one ? (list.includes(v) ? [] : [v]) : list.includes(v) ? list.filter(x => x !== v) : list.concat(v);
  s.data = setPath(s.data || {}, path, next);
  return true;
}
