import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureKit, kitFiles, hasKit, parseDesign, defaultDesign, pickTheme, themeCss, designMd, modelTier, fontsHref, frameFor, THEMES, KIT_CSS, ICONS, ICON_NAMES, KIT_GUIDE } from '../src/engine/kit.js';
import { canSee } from '../src/engine/tier.js';
import { styleFindings, usedClasses, templateFindings, sameTopic } from '../src/engine/look.js';
import { forgeMock, buildPreview } from '../src/engine/preview.js';
import { runChecks } from '../src/engine/checks.js';
import { stepSystem, designSystem, reviewPrompt, handoff, planSystem, lookSystem, parseLook, CRAFT_RULES, editRetryPrompt } from '../src/engine/prompts.js';
import templates from '../src/engine/templates.gen.js';

const withKit = (id, design) => {
  const files = Object.assign({}, templates[id].files, kitFiles(id, design));
  files['DESIGN.md'] = designMd(design, 'a notes app');
  ensureKit(files, design);
  return files;
};

test('every template with the kit still passes the checks, and the kit is linked once', () => {
  const d = defaultDesign('a notes app');
  for (const id of Object.keys(templates)) {
    const files = withKit(id, d);
    assert.ok(hasKit(files), id);
    assert.deepEqual(runChecks(files), [], id);
    assert.deepEqual(ensureKit(files, d), [], id + ': linking again changes nothing');
  }
  const r = withKit('react-express-sqlite', d);
  assert.match(r['frontend/src/main.jsx'], /^import '\.\/forge-ui\.css';\nimport '\.\/theme\.css';\n/);
  assert.match(r['frontend/index.html'], /data-forge-fonts/);
  const h = withKit('html-fastapi-sqlite', d)['frontend/index.html'];
  assert.ok(h.indexOf('href="forge-ui.css"') < h.indexOf('href="theme.css"') && h.indexOf('href="theme.css"') < h.indexOf('href="style.css"'), h);
});

test('the kit comes back when a model drops it', () => {
  const d = defaultDesign('');
  const files = withKit('react-express-sqlite', d);
  files['frontend/src/main.jsx'] = "import { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\nimport './index.css';\ncreateRoot(document.getElementById('root')).render(<App />);\n";
  files['frontend/index.html'] = '<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>';
  assert.deepEqual(ensureKit(files, d).sort(), ['frontend/index.html', 'frontend/src/main.jsx']);
  assert.match(files['frontend/src/main.jsx'], /^import '\.\/forge-ui\.css';/);
  // A static page the model wrote from scratch gets the links before its own stylesheet.
  const s = Object.assign({ 'frontend/index.html': '<html><head><link rel="stylesheet" href="style.css"></head><body><h1>Hi</h1></body></html>' }, kitFiles('static', d));
  ensureKit(s, d);
  assert.match(s['frontend/index.html'], /href="forge-ui.css">\s*<link rel="stylesheet" href="theme.css">\s*<link rel="stylesheet" href="style.css">/);
  // A new theme changes the fonts link.
  const rose = Object.assign(defaultDesign(''), { theme: 'rose', heading: 'Playfair Display', body: 'DM Sans' });
  assert.deepEqual(ensureKit(s, rose), ['frontend/index.html']);
  assert.match(s['frontend/index.html'], /Playfair\+Display/);
  assert.equal(hasKit({ 'index.html': '' }), false);
  assert.deepEqual(ensureKit({ 'index.html': '<html></html>' }, d), []);
});

test("the designer's answer is read, and bad answers fall back", () => {
  const d = parseDesign('Sure!\n**THEME:** rose\nHEADING FONT: Playfair Display\nBODY FONT: Lora\nCORNERS: round\nACCENT: #FF3366\nMOOD: warm and glowing\nLAYOUT:\n- A .hero with the title\n- A .card with the letter\nDETAILS:\n1. Floating hearts\nSIGNATURE: a heart made of stars', 'x');
  assert.equal(d.theme, 'rose'); assert.equal(d.heading, 'Playfair Display');
  assert.equal(d.body, 'DM Sans', 'a serif body font is ignored');
  assert.equal(d.corners, 'round'); assert.equal(d.accent, '#ff3366');
  assert.deepEqual(d.layout, ['A .hero with the title', 'A .card with the letter']);
  assert.deepEqual(d.details, ['Floating hearts']);
  assert.equal(d.signature, 'a heart made of stars');
  assert.match(themeCss(d), /--accent: #ff3366;/);
  assert.match(fontsHref(d), /family=Playfair\+Display.*family=DM\+Sans/);
  const bad = parseDesign('I think a nice purple would be good.', 'a love letter for my girlfriend');
  assert.equal(bad.fromModel, false); assert.equal(bad.theme, 'rose');
  assert.equal(pickTheme('College attendance system with a light theme'), 'sky');
  assert.equal(pickTheme('A notes app'), 'paper', 'reading and writing in daylight: light');
  assert.equal(pickTheme('A notes app with a dark theme'), 'midnight');
  assert.equal(pickTheme('a music playlist app'), 'midnight');
  assert.equal(pickTheme('kids quiz'), 'candy');
  for (const id of Object.keys(THEMES)) assert.match(themeCss(Object.assign(defaultDesign(''), { theme: id })), /--bg: #/);
});

test('model size decides how much design freedom a model gets', () => {
  const t = m => modelTier({ model: m });
  assert.equal(t('nvidia/nemotron-3-nano-30b-a3b'), 'small');
  assert.equal(t('gemini-3.1-flash-lite'), 'small');
  assert.equal(t('llama-3.1-8b-instant'), 'small');
  assert.equal(t('mistralai/mistral-nemo'), 'small', 'Mistral Nemo is 12B');
  assert.equal(t('nvidia/nemotron-3-ultra'), 'large', 'not mistaken for Nemo');
  assert.equal(t('gemini-2.5-flash'), 'standard');
  assert.equal(t('qwen/qwen3-32b'), 'standard');
  assert.equal(t('gemini-2.5-pro'), 'large');
  assert.equal(t('deepseek-chat'), 'large');
  assert.equal(t('openai/gpt-oss-120b'), 'large');
  assert.equal(modelTier({ mode: 'mock' }), 'small');
  assert.match(stepSystem({ kit: true, tier: 'small' }), /under 80 lines/);
  assert.match(stepSystem({ kit: true, tier: 'large' }), /identity that belongs to its subject/);
  assert.match(stepSystem({ kit: true, tier: 'small' }), /Craft rules/, 'every model gets the craft rules');
  assert.doesNotMatch(designSystem({ tier: 'large' }), /glowing gradient hero|floating shapes or/);
  assert.doesNotMatch(stepSystem({}), /Forge UI/, 'projects without the kit get no kit rules');
  assert.match(designSystem({ tier: 'large' }), /SIGNATURE:/);
  assert.doesNotMatch(designSystem({ tier: 'small' }), /SIGNATURE:/);
  assert.match(planSystem({ tier: 'small' }), /2 to 4 steps/);
  assert.match(reviewPrompt([], { tier: 'large' }), /polish it/);
});

test('DESIGN.md goes with every step, and the kit files do not', () => {
  const files = withKit('react-express-sqlite', defaultDesign(''));
  const h = handoff({ goal: 'g', files: files, request: 'r' });
  assert.match(h, /# DESIGN\.md \(how the app looks\)/);
  assert.doesNotMatch(h, /<<<FILE path="frontend\/src\/forge-ui\.css">>>/);
  assert.match(h, /<<<FILE path="frontend\/src\/App\.css">>>/, 'the app CSS is shown so class names stay consistent');
});

test('the reviewer finds classes that no CSS defines', () => {
  const files = withKit('react-express-sqlite', defaultDesign(''));
  assert.deepEqual(styleFindings(files), [], 'the template is clean');
  files['frontend/src/Notes.jsx'] = 'export default function Notes({ n }) { return <div className="note-form"><input className={`note-input ${n ? "is-open" : "closed"}`} /><button className="card btn-primary" style={{ color: "#fff" }}>Go</button></div>; }';
  const used = usedClasses(files);
  for (const c of ['note-form', 'note-input', 'is-open', 'closed', 'card']) assert.ok(used.has(c), c);
  const f = styleFindings(files);
  assert.equal(f.length, 1, f.join('\n'));
  assert.match(f[0], /\.note-form, \.note-input, \.closed \(frontend\/src\/Notes\.jsx\)/);
  files['frontend/src/App.css'] += '.note-form{display:grid}.note-input{flex:1}.closed{opacity:.5}';
  assert.deepEqual(styleFindings(files), []);
});

test('hidden always hides, even on the kit\'s pop-ups and grids', () => {
  // A live build's pop-ups showed on load: the kit's .modal-backdrop{display:grid} beat the browser's own [hidden] rule.
  assert.match(KIT_CSS, /:where\(\[hidden\]:not\(\[hidden="until-found"\]\)\)\{display:none!important\}/);
});

test('the kit has no specificity, so the app CSS always wins', () => {
  const rules = KIT_CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, '');
  const selectors = [];
  rules.replace(/(^|\})\s*([^{}@]+)\{/g, (m, a, sel) => { selectors.push(sel.trim()); return m; });
  // Remove every :where(...) group (brackets can nest); what is left must add no specificity.
  const strip = sel => { let out = '', i = 0; while (i < sel.length) { if (sel.startsWith(':where(', i)) { let depth = 0, j = i + 6; for (; j < sel.length; j++) { if (sel[j] === '(') depth++; else if (sel[j] === ')' && --depth === 0) break; } i = j + 1; } else out += sel[i++]; } return out; };
  const loose = selectors.filter(s => !/^:root$|^\*/.test(s) && /[.#\[a-z]|:(?!:)/i.test(strip(s).replace(/::[\w-]+/g, '').replace(/:(hover|focus|active|disabled|focus-visible|last-child|first-child)\b/g, '')));
  assert.deepEqual(loose, []);
});

test('the preview answers /api calls with sample data', async () => {
  const w = { fetch: async () => { throw new Error('network'); }, parent: { postMessage() {} }, Response, URLSearchParams, Blob };
  forgeMock(w);
  const call = async (url, method, body) => { const r = await w.fetch(url, method ? { method, body: body && JSON.stringify(body) } : undefined); return [r.status, r.status === 204 ? null : await r.json()]; };
  assert.deepEqual(await call('/api/health'), [200, { status: 'ok' }]);
  assert.deepEqual(await call('/api/notes'), [200, []]);
  const [s1, a] = await call('/api/notes', 'POST', { title: 'Groceries', body: 'Milk' });
  assert.equal(s1, 201); assert.equal(a.title, 'Groceries'); assert.ok(a.id);
  await call('http://localhost:3001/api/notes', 'POST', { title: 'Trip', body: 'Coorg' });
  assert.deepEqual((await call('/api/notes'))[1].map(n => n.title), ['Trip', 'Groceries']);
  assert.deepEqual((await call('/api/notes?q=milk'))[1].map(n => n.title), ['Groceries']);
  const [s2, b] = await call('/api/notes/' + a.id, 'PATCH', { title: 'Shopping' });
  assert.equal(s2, 200); assert.equal(b.title, 'Shopping'); assert.equal(b.body, 'Milk');
  const [, t] = await call('/api/notes/' + a.id + '/toggle', 'POST');
  assert.equal(t.done, true);
  assert.equal((await call('/api/notes/' + a.id, 'DELETE'))[0], 204);
  assert.equal((await call('/api/notes/' + a.id))[0], 404);
  assert.equal((await call('/api/auth/login', 'POST', { email: 'a@b.c' }))[1].user.email, 'a@b.c');
  await assert.rejects(w.fetch('https://example.com/data'), /network/, 'other requests go to the network');
});

test('full-stack previews get the stand-in, static ones do not', async () => {
  const r = await buildPreview({ 'frontend/index.html': '<html><head></head><body>x</body></html>', 'backend/app.js': '' });
  assert.match(r.html, /__forgeMock/);
  assert.match(r.html, /__forgeAudit/);
  const s = await buildPreview({ 'index.html': '<html><head></head><body>x</body></html>' });
  assert.doesNotMatch(s.html, /__forgeMock/);
  assert.match(s.html, /__forgeAudit/);
});

test('the checks send classes with no CSS back to be fixed, in projects with Forge UI only', () => {
  const files = withKit('html-fastapi-sqlite', defaultDesign(''));
  files['frontend/index.html'] = files['frontend/index.html'].replace('<main class="main">', '<main class="main"><section class="hero-banner"><h2 class="hero-title">Hi</h2></section>');
  const p = runChecks(files).filter(x => x.check === 'styles');
  assert.equal(p.length, 1);
  assert.equal(p[0].file, 'frontend/index.html');
  assert.match(p[0].message, /^uses the classes \.hero-banner, \.hero-title, but no CSS defines them/);
  files['frontend/style.css'] += '.hero-banner{padding:2rem}.hero-title{font-size:2rem}';
  assert.deepEqual(runChecks(files), []);
  // Older projects without the kit are left alone.
  assert.deepEqual(runChecks({ 'index.html': '<div class="whatever">x</div>' }).filter(x => x.check === 'styles'), []);
});

test("today's free OpenRouter models get the right size", () => {
  const t = m => modelTier({ model: m });
  assert.equal(t('nvidia/nemotron-3-ultra-550b-a55b:free'), 'large', '55B active is not small');
  assert.equal(t('google/gemma-4-31b-it:free'), 'standard');
  assert.equal(t('nvidia/nemotron-3.5-super-vl:free'), 'standard');
  for (const m of ['google/gemma-4-26b-a4b-it:free', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', 'nvidia/nemotron-3.5-lightning:free',
    'recursive/flint-v1.1:free', 'meta/muse-ember-1.1:free', 'liquid/lfm-3-1.7b:free', 'qwen2.5-coder:7b', 'llama-3.1-8b-instant']) assert.equal(t(m), 'small', m);
});

// ------------------------------------------------------------------ design rules from Impeccable
const lum = h => { const v = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const hue = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (d < 0.1) return null; let x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; x *= 60; return x < 0 ? x + 360 : x; };

test('every theme is readable and has one accent that is not purple', () => {
  for (const [id, t] of Object.entries(THEMES)) {
    assert.ok(ratio(t.text, t.bg) >= 7, id + ' text');
    for (const k of ['text2', 'text3']) for (const bg of ['bg', 'surface', 'surface2']) assert.ok(ratio(t[k], t[bg]) >= 4.5, id + ' ' + k + ' on ' + bg);
    assert.ok(ratio(t.accentText, t.accent) >= 4.5 && ratio(t.accentText, t.accent2) >= 4.5, id + ' button text');
    assert.ok(ratio(t.accentInk, t.bg) >= 4.5 && ratio(t.accentInk, t.surface) >= 4.5, id + ' links');
    const h = hue(t.accent);
    assert.ok(h == null || h < 250 || h > 320, id + ' accent is purple');
    assert.ok(hue(t.accent2) == null || Math.abs(hue(t.accent2) - h) < 15, id + ' accent2 is a shade of the accent, not a second colour');
  }
});

test('the kit has no glows, glass or gradient text, and has real icons', () => {
  assert.doesNotMatch(KIT_CSS, /backdrop-filter/, 'no glass blur');
  assert.doesNotMatch(KIT_CSS, /background-clip:\s*text/, 'no gradient text');
  assert.doesNotMatch(KIT_CSS, /--glow|radial-gradient/, 'no glow backgrounds');
  assert.doesNotMatch(KIT_CSS, /content:\s*"[^"]+"/, 'no symbols standing in for icons');
  assert.doesNotMatch(KIT_CSS, /text-transform:\s*uppercase/, 'no spaced-out capitals');
  assert.ok(ICON_NAMES.length >= 50);
  for (const n of ICON_NAMES) {
    assert.match(KIT_CSS, new RegExp(':where\\(\\.icon-' + n + '\\)\\{--i:url\\("data:image/svg\\+xml,%3Csvg'), n);
    assert.match(ICONS[n], /^<(path|circle|rect)/, n);
  }
  assert.match(KIT_GUIDE, /icon icon-NAME/);
  assert.equal(templateFindings({ 'frontend/src/kit-copy.css': KIT_CSS }, {}).length, 0, 'the kit passes its own checks');
});

test('the reviewer finds AI-template habits in the code', () => {
  const files = {
    'frontend/src/App.css': '.hero{background:linear-gradient(135deg,#8b5cf6,#6366f1)} .title{-webkit-background-clip:text;background-clip:text;color:transparent} .card{border-radius:16px;border-left:4px solid var(--accent);box-shadow:0 0 40px rgba(139,92,246,.4)} .nav{backdrop-filter:blur(12px)} .blob{background:radial-gradient(circle,#ff7a00,#00b4ff)} .pop{box-shadow:4px 4px 0 #000}',
    'frontend/src/App.jsx': '<div><span className="eyebrow">New</span><h1>Hi</h1><button>🗑️ Delete</button><button>{\'➕\'} Add</button><p>Lorem ipsum dolor</p></div>'
  };
  const f = templateFindings(files, { goal: 'a todo app' }).join('\n');
  for (const re of [/Gradient text/, /Purple or violet/, /glow effect/, /Glass blur/, /down one side/, /Hard offset/, /Eyebrow/, /emoji used as icons/, /Placeholder text/, /decorative gradients/]) assert.match(f, re);
  assert.deepEqual(templateFindings({ 'frontend/src/App.css': '.a:focus{box-shadow:0 0 0 1px var(--accent)} .modal-backdrop{backdrop-filter:blur(4px)} .s{box-shadow:0 8px 24px -8px var(--shadow-color)} .pink{color:#e8388f}',
    'frontend/src/App.jsx': '<h1>Expenses</h1><button><i className="icon icon-plus" aria-hidden="true" />Add expense</button>' }, {}), []);
  assert.deepEqual(templateFindings({ 'a.css': '.x{color:#8b5cf6}' }, { goal: 'a purple theme please' }), [], 'the brief wins');
  assert.ok(styleFindings(files, { goal: 'a todo app' }).some(x => /Gradient text/.test(x)), 'styleFindings includes them');
  assert.ok(sameTopic('Gradient text (.title in App.css) is...', 'Gradient text on the page (h1)'));
  assert.ok(!sameTopic('Gradient text', 'A coloured glow'));
});

test('the art director reviews a screenshot with a model that can see', () => {
  assert.match(lookSystem({ width: 1024 }), /1024px wide/);
  assert.match(lookSystem({}), /LOOKS GOOD/);
  assert.deepEqual(parseLook('LOOKS GOOD'), []);
  assert.deepEqual(parseLook('<think>hmm</think>\nHere:\n- The **Add** button is grey: make it the accent.\n2. The header title is too small\nok'), ['The Add button is grey: make it the accent.', 'The header title is too small']);
  for (const m of ['google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free', 'gemini-3-pro', 'gpt-4o-mini', 'claude-sonnet-5', 'qwen2.5-vl-72b-instruct', 'mock']) assert.ok(canSee(m), m);
  for (const m of ['nvidia/nemotron-3-ultra-550b-a55b:free', 'deepseek-v4-pro', 'qwen2.5-coder:7b', 'gpt-oss-120b', '']) assert.ok(!canSee(m), m);
  assert.match(CRAFT_RULES, /Never emoji/);
});

test('every project starts from a frame that fits it: an app shell, a site, a personal page or a tool', () => {
  assert.equal(frameFor('an expense tracker'), 'app');
  assert.equal(frameFor('kanban board for my team'), 'app');
  assert.equal(frameFor('a landing page for my bakery'), 'site');
  assert.equal(frameFor('a love letter for my wife'), 'page');
  assert.equal(frameFor('a BMI calculator'), 'tool');
  assert.match(designMd(defaultDesign('an expense tracker'), 'an expense tracker'), /`\.app-shell`/);
  assert.match(designMd(defaultDesign('a landing page for my bakery'), 'x'), /header\.site-nav/);
  assert.doesNotMatch(designMd(defaultDesign('a love letter for my wife'), 'x'), /site-nav|app-shell/, 'no nav bar on a letter');
  const d = parseDesign('THEME: slate\nBRAND: Ledger, icon wallet\nLAYOUT:\n- An .app-shell', 'x');
  assert.equal(d.brand, 'Ledger, icon wallet');
  assert.match(designMd(d, 'x'), /Brand: Ledger, icon wallet/);
  assert.match(designSystem({}), /BRAND:/);
  for (const c of ['app-shell', 'sidebar', 'brand-mark', 'nav-count', 'icon-chip', 'site-nav', 'features', 'band', 'price-amount']) {
    assert.match(KIT_CSS, new RegExp('\\.' + c + '\\b'), c + ' is styled');
    assert.match(KIT_GUIDE, new RegExp('\\.' + c + '\\b|class="' + c + '"'), c + ' is in the guide');
  }
  for (const id of ['slate', 'ocean', 'volt', 'sand']) assert.ok(THEMES[id], id);
  assert.equal(pickTheme('kanban board for my team'), 'slate');
  assert.equal(pickTheme('a trip planner'), 'sand');
});

test('the starter apps open in the app shell, with real numbers and working sections', () => {
  for (const t of ['react-express-sqlite', 'html-fastapi-sqlite']) {
    const files = withKit(t, defaultDesign(''));
    const page = files['frontend/src/App.jsx'] || files['frontend/index.html'];
    for (const c of ['app-shell', 'sidebar', 'brand-mark', 'page-head', 'stats', 'icon-chip', 'meter']) assert.match(page, new RegExp(c), t + ' ' + c);
    assert.deepEqual(styleFindings(files), [], t + ': every class has CSS');
  }
});

test('a kit a model rewrote is put back, and an older full kit is left alone', () => {
  const files = withKit('react-express-sqlite', defaultDesign(''));
  files['frontend/src/forge-ui.css'] = ':root{--accent:red}\n.card{padding:4px}\n';
  assert.ok(ensureKit(files, defaultDesign('')).includes('frontend/src/forge-ui.css'));
  assert.equal(files['frontend/src/forge-ui.css'], KIT_CSS);
  const older = '/* Forge UI: an older kit */\n' + ':where(.card){padding:20px}\n'.repeat(900);
  files['frontend/src/forge-ui.css'] = older;
  assert.deepEqual(ensureKit(files, defaultDesign('')), []);
  assert.equal(files['frontend/src/forge-ui.css'], older);
});

test('a polish that would cut a long file short is asked for edits instead', () => {
  const p = editRetryPrompt([{ path: 'frontend/src/App.jsx', reason: 'shrunk' }]);
  assert.match(p, /dropped what the app does/);
  assert.match(p, /Send EDIT blocks/);
  assert.doesNotMatch(p, /one complete FILE block/);
  assert.match(editRetryPrompt([{ path: 'a.js', reason: 'cut_off' }]), /one complete FILE block/);
});

test('after an answer with no file blocks, the retry repeats the request', () => {
  const p = editRetryPrompt([{ path: 'frontend/src/App.jsx', reason: 'no_blocks' }], 'Fix the 1 error in the preview: add analytics/categories');
  assert.match(p, /no FILE or EDIT block around it/);
  assert.match(p, /do the whole request again:\nFix the 1 error in the preview/);
  assert.match(p, /send EDIT blocks/);
  assert.doesNotMatch(editRetryPrompt([{ path: 'a.js', reason: 'cut_off' }], 'the request'), /the request/, 'other failures keep their prompt');
  const none = editRetryPrompt([{ path: 'the files for this request', reason: 'no_change' }], 'Do step 1 of the plan: the database');
  assert.match(none, /had no FILE or EDIT block, so nothing was written/);
  assert.match(none, /do the whole request again:\nDo step 1 of the plan: the database/);
});
