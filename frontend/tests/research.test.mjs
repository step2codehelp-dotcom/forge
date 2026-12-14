// Design research from the UI UX Pro Max data: matching a request to a kind of app, the brief, the
// designer's prompt, and how the kit uses the research fonts and accent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as data from '../src/engine/designdata.gen.js';
import { FONT_SPECS } from '../src/engine/fonts.gen.js';
import { matchProduct, briefFrom, briefFonts, researchPrompt, withResearch, designBrief } from '../src/engine/research.js';
import { THEMES, FONTS, parseDesign, defaultDesign, themeCss, fontsHref, designMd, ensureKit, contrastRatio, fontKind } from '../src/engine/kit.js';
import { designSystem, designPrompt } from '../src/engine/prompts.js';

const kind = goal => { const m = matchProduct(goal, data); return m ? m.product[0] : null; };

test('requests match the kind of app they are, and vague ones match nothing', () => {
  const cases = {
    'A gym workout tracker with sets and reps': 'Fitness/Gym App',
    'landing page for my bakery': 'Bakery/Cafe',
    'vet clinic website': 'Veterinary Clinic',
    'portfolio website for a photographer': 'Photography Studio',
    'restaurant menu with online ordering': 'Restaurant/Food Service',
    'a todo app with categories': 'Productivity Tool',
    'expense tracker for students': 'Personal Finance Tracker',
    'school management system': 'Educational App',
    'yoga studio classes schedule': 'Yoga & Stretching Guide',
    'hotel booking site': 'Hotel/Hospitality',
    'music player': 'Music Streaming',
    'pomodoro timer': 'Timer & Pomodoro',
    // Full prompts from the build test: the opening says what the app is; its feature list must not pull it elsewhere.
    'Build a landing page for a coffee shop called Bean There: a hero section with a call to action, a menu with prices, opening hours, customer reviews and a contact form. Make it look premium and work well on phones.': 'Bakery/Cafe',
    'Build a sales dashboard: summary cards for revenue, orders, customers and average order value, a line chart of revenue by month, a bar chart of sales by category, and a table of recent orders with search and sorting. Use realistic sample data.': 'Financial Dashboard',
    'Build a task manager with a backend and a database: add, edit, complete and delete tasks, with due dates and priority, and filters for all, active and done. Tasks must be saved in the database and still be there after the server restarts.': 'Productivity Tool',
    'Build a small online shop: a product list with categories and search, a product page, a cart with quantities and a total, a checkout form (no real payment), and an admin page to add, edit and delete products. Save products and orders in a database.': 'E-commerce',
    'Build a notes app with sign up and log in. Each user sees only their own notes and can create, edit and delete them. Store passwords safely. Use a backend and a database.': 'Notes & Writing App',
    'Build an appointment booking app for a small clinic: a list of doctors with their specialities, open time slots for each day, booking and cancelling an appointment with the patient\'s name and phone number, and an admin view of the day\'s appointments. Save everything in a database.': 'Booking & Appointment App'
  };
  for (const [goal, want] of Object.entries(cases)) assert.equal(kind(goal), want, goal);
  // One side keyword is not enough: "letter" is a crossword keyword, not what a love letter is.
  assert.equal(kind('a love letter page for my girlfriend'), null);
  assert.equal(kind(''), null);
  assert.equal(kind('make it nice please'), null);
});

test('the data is clean: colours, styles that suit Forge, fonts with weights, the licence kept', () => {
  assert.equal(data.PRODUCTS.length, 194);
  for (const p of data.PRODUCTS) {
    p[9].forEach(c => assert.match(c, /^(#[0-9a-f]{6})?$/, p[0]));
    assert.doesNotMatch(p[2], /glass|aurora|neumorph|cyberpunk|3d/i, p[0]);
    assert.doesNotMatch(p[7], /glow|blur|neon|parallax|gradient/i, p[0]);
    assert.ok(!p[10] || data.PATTERNS[p[10]], p[0]);
    assert.doesNotMatch(JSON.stringify(p), /[<>`]|https?:/, p[0]);
  }
  assert.ok(data.PAIRINGS.length >= 40);
  for (const [, heading, body] of data.PAIRINGS) {
    assert.ok(FONT_SPECS[heading] && FONT_SPECS[body], heading + ' / ' + body);
    assert.equal(fontKind(body), 'sans', body);
  }
  for (const [name, [spec]] of Object.entries(FONT_SPECS)) assert.match(spec, /^[A-Za-z0-9+]+(:[a-z,]+@[0-9;.,]+)?$/, name);
  for (const f of ['designdata.gen.js', 'fonts.gen.js']) {
    const src = readFileSync(new URL('../src/engine/' + f, import.meta.url), 'utf8');
    assert.match(src, /^\/\*! [\s\S]*@license\nMIT License\n\nCopyright \(c\) 2024 Next Level Builder/, f);
  }
});

test('the suggested accent is never purple or grey, and reads on its own background', () => {
  let n = 0;
  for (const p of data.PRODUCTS) {
    const b = briefFrom(p[0], data);
    if (!b || !b.accent) continue;
    n++;
    const [r, g, bl] = [1, 3, 5].map(i => parseInt(b.accent.slice(i, i + 2), 16));
    const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
    assert.ok((mx - mn) / mx >= 0.25, p[0] + ' grey ' + b.accent);
    const h = mx === r ? ((g - bl) / (mx - mn)) % 6 : mx === g ? (bl - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
    const hue = (h * 60 + 360) % 360;
    assert.ok(hue < 245 || hue > 320, p[0] + ' purple ' + b.accent);
    if (p[9][2]) assert.ok(contrastRatio(b.accent, p[9][2]) >= 3, p[0] + ' unreadable ' + b.accent);
  }
  assert.ok(n > 120, 'most kinds of app have an accent: ' + n);
});

test('the designer gets the research, shorter for small models', async () => {
  const b = await designBrief('A gym workout tracker with sets and reps');
  assert.equal(b.product, 'Fitness/Gym App');
  const full = researchPrompt(b, 'standard'), small = researchPrompt(b, 'small');
  assert.match(full, /^# Design research for this kind of app/);
  assert.match(full, /Fitness\/Gym App/);
  assert.match(full, /What this kind of app needs: Progress tracking/);
  assert.match(full, /Avoid: /);
  assert.ok(small.length < full.length);
  assert.doesNotMatch(small, /What this kind of app needs/);
  assert.equal(researchPrompt(null), '');
  const prompt = designPrompt('A gym workout tracker', [{ title: 'Log sets' }], full);
  assert.ok(prompt.indexOf('# Design research') > prompt.indexOf('# What the user asked for'));
  assert.ok(prompt.indexOf('# Design research') < prompt.indexOf('# Your task now'));
  assert.doesNotMatch(designPrompt('x', []), /Design research/);
  // Fonts from the research pairing join Forge's own in the designer's list.
  const withFonts = { product: 'x', pairing: { name: 'Bold', heading: 'Barlow Condensed', body: 'Barlow', mood: '' } };
  assert.deepEqual(briefFonts(withFonts).slice(-2), ['Barlow Condensed', 'Barlow']);
  assert.match(designSystem({ fonts: briefFonts(withFonts) }), /Fonts: Inter, .*Barlow Condensed, Barlow/);
  assert.match(designSystem({}), new RegExp('Fonts: ' + Object.keys(FONTS).join(', ').replace(/[+]/g, '\\+') + '\\n'));
});

test('research fonts work in the kit: theme, Google Fonts link, and reopened projects', () => {
  const d = parseDesign('THEME: forest\nHEADING FONT: Barlow Condensed\nBODY FONT: Barlow\nCORNERS: sharp', 'gym');
  assert.equal(d.heading, 'Barlow Condensed');
  assert.equal(d.body, 'Barlow');
  assert.match(fontsHref(d), /family=Barlow\+Condensed:wght@[0-9;]+&family=Barlow:wght@/);
  assert.match(themeCss(d), /--font-heading: "Barlow Condensed", system-ui/);
  // Body text stays a plain sans: no monospace, handwriting or display font.
  for (const f of ['JetBrains Mono', 'Caveat', 'Bebas Neue', 'Lora']) {
    assert.equal(parseDesign('THEME: forest\nBODY FONT: ' + f, 'gym').body, THEMES.forest.body, f);
  }
  assert.match(themeCss(parseDesign('THEME: graphite\nHEADING FONT: JetBrains Mono', 'api')), /--font-heading: "JetBrains Mono", ui-monospace/);
  // A project reopened later keeps the research fonts: they are read back from theme.css.
  const files = { 'frontend/forge-ui.css': '/* Forge UI */' + 'x'.repeat(13000), 'frontend/theme.css': themeCss(d), 'frontend/index.html': '<html><head></head><body></body></html>' };
  ensureKit(files);
  assert.match(files['frontend/index.html'], /family=Barlow\+Condensed/);
});

test('withResearch: a note for DESIGN.md, fonts and accent only as a fallback, no unreadable accent', () => {
  const b = briefFrom('A gym workout tracker with sets and reps', data);
  const fromModel = Object.assign(parseDesign('THEME: forest\nHEADING FONT: Sora\nBODY FONT: Inter', 'gym'), {});
  const kept = withResearch(fromModel, Object.assign({}, b, { pairing: { name: 'x', heading: 'Barlow Condensed', body: 'Barlow', mood: '' } }), false);
  assert.equal(kept.heading, 'Sora');
  assert.equal(kept.research.product, 'Fitness/Gym App');
  const md = designMd(kept, 'gym');
  assert.match(md, /## Research\n\n- Kind of app: Fitness\/Gym App \(from the UI UX Pro Max design data\)\./);
  assert.match(md, /- Avoid: Static design/);
  // The designer's answer was unusable: Forge uses the research fonts and accent.
  const brief = Object.assign({}, b, { accent: '#f97316', pairing: { name: 'x', heading: 'Barlow Condensed', body: 'Barlow', mood: '' } });
  const fb = withResearch(defaultDesign('gym workout, dark mode'), brief, true);
  assert.equal(fb.theme, 'forest');
  assert.equal(fb.heading, 'Barlow Condensed');
  assert.equal(fb.body, 'Barlow');
  assert.equal(fb.accent, '#f97316');
  // On the light Sage theme the same orange reads under 3:1, so Forge keeps the theme's own accent.
  const light = withResearch(defaultDesign('gym workout'), brief, true);
  assert.equal(light.theme, 'sage');
  assert.ok(contrastRatio('#f97316', THEMES.sage.bg) < 3);
  assert.equal(light.accent, null);
  // The research accent on a theme where it can't be read is dropped; a colour the user asked for stays.
  const dark = parseDesign('THEME: midnight\nACCENT: #1e1b4b', 'music');
  assert.equal(withResearch(dark, { product: 'x', accent: '#1e1b4b' }, false).accent, null);
  assert.equal(withResearch(dark, { product: 'x', accent: '#f97316' }, false).accent, '#1e1b4b');
  assert.equal(withResearch(defaultDesign('x'), null, true).research, undefined);
});
