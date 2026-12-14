// What the agents send to the model: the planner, the designer, the builder (step, edit and fix
// prompts), the reviewer, and the handoff context used for every step and for resuming
// (plan section 8.4).
import { KIT_GUIDE, THEMES, THEME_IDS, FONTS, ICON_NAMES } from './kit.js';
import { refsPrompt } from './refs.js';

const ICON_HINT = ICON_NAMES.slice(0, 24).join(', ') + '...';

export const TEMPLATE_INFO = [
  ['static', 'Plain HTML, CSS and JavaScript in the browser, no backend. For small tools, games, landing pages and single screens.'],
  ['react-express-sqlite', 'React (Vite) + Express + SQLite. The default for full-stack apps with saved data, accounts or an API.'],
  ['html-fastapi-sqlite', 'HTML/JS + Python FastAPI + SQLite. When the user wants Python.'],
  ['react-express-postgres', 'React + Express + Postgres in Docker. Only when the user asks for Postgres or a real database server.']
];
export const TEMPLATE_IDS = TEMPLATE_INFO.map(t => t[0]);
const CONTEXT_CHARS = 48000;   // about 12,000 tokens of file contents (section 8.4)
const SKIP_CONTEXT = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.gitignore|forge-ui\.css|theme\.css)$|^\.forge\/|\.(png|jpe?g|gif|webp|ico|woff2?|ttf|mp3|mp4)$/i;
const APP_CSS = /(^|\/)(App|app|style|styles|index|main)\.css$/;

export const FORMAT_RULES = [
  'How to write files (always use these blocks, never Markdown code fences for project files):',
  '',
  'A whole new file, or a file you rewrite completely:',
  '<<<FILE path="frontend/src/App.jsx">>>',
  '...the complete file content...',
  '<<<END FILE>>>',
  '',
  'A change to part of an existing file:',
  '<<<EDIT path="backend/app.js">>>',
  '<<<SEARCH>>>',
  'exact lines copied from the current file',
  '<<<REPLACE>>>',
  'the new lines',
  '<<<END EDIT>>>',
  '',
  'Rules for blocks:',
  '- Paths are relative to the project root and use forward slashes.',
  '- SEARCH must copy the current file exactly and match exactly one place. Include a few lines of context so it is unique.',
  '- Use EDIT for small changes to big files. Use FILE for new files and when more than half of a file changes.',
  '- Never leave placeholders such as "// rest of the code" or "...". Every file must be complete and working.',
  '- Do not write RUN blocks: commands cannot run in the browser.'
].join('\n');

/**
 * The build brief: what a finished app has. Forge adds it to every build behind the user's own words
 * (the chat shows only what the user typed), so even a one-line request becomes a complete product
 * instead of a demo. template is the starting template id, or null while planning.
 */
export function buildBrief(template) {
  const backend = template && template !== 'static';
  const lines = [
    'Build a finished product for this goal, not a demo. Unless the goal says otherwise:',
    '- Data: give the main record the 3 to 6 fields its subject really needs, not just a title (an expense has amount, category, date and note; a recipe has ingredients, steps, time and servings). Validate them in the form' + (backend ? ' and on the server' : '') + '.',
    '- Main screen: a header with the app name, one line saying what it is for, and the main action. Then the main list, table, grid or board, with search and a filter or sort that fits the subject.',
    '- When the subject has numbers, a summary worked out from the real data: a total, counts by status or category, this month against last.',
    '- Create, edit and delete. Edit in place or in a modal; delete asks first or offers Undo.',
    '- Every state: loading (.skeleton rows), empty (.empty with the next action), error (.alert.error with Try again), saving (the button disabled and saying "Saving").',
    '- Formatting: money and numbers with Intl.NumberFormat, dates as "Today", "Yesterday" or a short date, plurals right ("1 item", "3 items").',
    '- Keyboard and phone: Enter submits, Escape closes, a label on every input, aria-label on icon buttons, works at 360px wide.',
    backend
      ? '- Sample data: 6 to 10 realistic records in backend/sample-data.json, keyed by API path with the fields the API returns, and the seed script loading them (see FORGE.md). The preview starts with these records. An endpoint that computes something (totals, stats, chart numbers, for example /api/analytics/summary) also gets its answer there, keyed by its path ("analytics/summary": { ... }), because the preview has no server to compute it.'
      : template === 'static'
        ? '- Saved: keep the user\'s data in localStorage so a reload keeps it, and start with a few realistic examples the first time.'
        : '- Sample data: realistic records, so the app never opens empty.',
    '- Focused: one app that does its job well. No login, settings pages or extra screens unless the goal asks for them.'
  ];
  return lines.join('\n');
}

/** What the planner gets: the user's request, then the build brief it should plan for. */
export function planPrompt(request) {
  return String(request || '') + '\n\n# Build brief (Forge adds this to every request; plan steps that deliver it)\n' + buildBrief(null);
}

export function planSystem(o) {
  const small = o && o.tier === 'small';
  return [
    'You are Forge, a coding agent. The user describes an app. Before any code is written, you make a short plan that the user approves.',
    '',
    'Pick ONE starting template:',
    TEMPLATE_INFO.map(t => '- ' + t[0] + ': ' + t[1]).join('\n'),
    '',
    'Write no code. Reply with one or two sentences saying what you will build, then a line TEMPLATE: <template id>, then a line NAME: <a short name for the app, 2 to 4 words>, then the plan as a Markdown checklist of ' + (small ? '2 to 4' : '2 to 6') + ' steps, each small enough to finish in one answer. Do not number these parts. For example:',
    '',
    'I will build a to-do app with filters that saves tasks in a database.',
    'TEMPLATE: react-express-sqlite',
    'NAME: Task tracker',
    '- [ ] 1. Short step title',
    '- [ ] 2. Short step title',
    '',
    'Templates already contain a working project: package files, server, database, README, .env.example and FORGE.md. Plan only the changes on top of the template.',
    'Plan the product in the build brief: the real data model, the main screen with its search, filters and summary, and every state. Each step delivers a working part of it, not a placeholder.',
    'Every template keeps the user interface in frontend/ and any server code in backend/. The static template starts empty: its first step creates frontend/index.html, frontend/style.css and frontend/app.js.',
    'A designer on the team picks the look and Forge adds a finished design kit, so never plan a separate "styling" step. Each step that builds a screen writes its markup and its CSS together.',
    'The last step should update README.md and FORGE.md when the app changed how it is run.'
  ].join('\n');
}

/**
 * Craft rules every build follows, whatever the model. Condensed from Impeccable's craft floor and
 * its list of AI-template habits (github.com/pbakaus/impeccable, Apache-2.0), short enough for
 * small models.
 */
export const CRAFT_RULES = [
  'Craft rules (what separates a designed app from a generic AI template):',
  '- One accent colour, spent on the main action, links and selection. No purple-to-blue gradients, no glowing shadows, no glass blur, no gradient text.',
  '- Hierarchy from size, weight and space: one clear h1, then section headings, 16px body text, muted meta text. More space above a heading than below it.',
  '- Icons: Forge UI icons (<i class="icon icon-plus" aria-hidden="true"></i>) or one consistent inline SVG set. Never emoji or symbols such as ✦ ★ ✓ → as icons.',
  '- No eyebrow labels above headings, no 01 / 02 / 03 section numbers, no page made only of identical icon + title + text cards, no big-number stat rows unless the numbers are real data.',
  '- Cards: a border or a shadow, not both. Never a card inside a card. Never a coloured bar down one side of a rounded box: use a full border, a tint or an icon.',
  '- Design every state: hover, focus, disabled, loading (.spinner or .skeleton), empty (.empty with a helpful line and the next action) and error (.alert.error that says what went wrong and how to fix it).',
  '- Buttons name their action ("Add expense", not "Submit"). Real, specific text for this app: no lorem ipsum, "Item 1", fake testimonials or made-up numbers shown as real.',
  '- At most one deliberate motion (for example new items sliding in); no fade on every section.',
  '- Readable: text contrast at least 4.5:1, lines under about 70 characters, nothing smaller than 13px.',
  '- Works on a phone: nothing wider than the screen, tap targets at least 40px.',
  '- Short labels never break onto two lines: dates as "Oct 12" in a <time>, amounts and labels with room in their row.',
  '- Charts: use Forge UI\'s .bars, .hbars and .meter (or inline SVG with a viewBox and real sizes). Each bar\'s --v is its value divided by the largest value. Never a hand-made bar with a width or height that may not apply.',
  '',
  'Layouts that look finished (pick what fits the app):',
  '- An app people use often: an .app-shell. The .sidebar holds the .brand (a .brand-mark with one icon, then the name) and a nav of the app\'s real sections or filters with .nav-count numbers; main.main holds the page. Keep this frame when you change the app: rename the brand and the sections, do not drop the sidebar.',
  '- A tracker or dashboard: a .page-head (h1, a .subtitle, the main action button) · a .stats row with 2 to 4 real totals, each .stat with an .icon-chip · a .split with the main list in a .card on the left and a chart (.bars or .hbars) in a .card on the right · the list as ul.list rows with .list-main and .list-end.',
  '- A list or library: a .page-head with the search · the add form and ul.list rows inside one .card, or a .grid of cards · an .empty state with the button that adds the first item.',
  '- A landing or personal page: header.site-nav (.brand, links, one .btn-primary) · a .hero with one clear promise · .features > .feature with an .icon-chip each · a .band · footer.',
  '- A form-first tool: one .card at most 640px wide with the form, the result below it in a second .card.',
  '- Every button that adds something opens a form or a .modal that really adds it; every item\'s edit and delete work; a delete asks first.'
].join('\n');

/** How the app should look: the builder's design rules, by model size (kit.js modelTier). */
export function designRules(o) {
  if (!o || !o.kit) return '';
  const tier = o.tier || 'standard';
  return [
    'How the app looks matters as much as how it works: people judge it in the first second.',
    KIT_GUIDE,
    '',
    CRAFT_RULES,
    '',
    'Rules for this project:',
    '- Follow DESIGN.md: its theme, layout and details. Build every screen from Forge UI.',
    '- Colours, fonts, corners and shadows only through the variables (var(--accent), var(--surface), var(--r)...). Never hard-code colours, and never style inputs or buttons back to plain browser looks.',
    '- Every class you use must exist in Forge UI or in your own CSS file. Before you finish, check that each className or class you wrote has a rule.',
    tier === 'small'
      ? '- Keep your own CSS (App.css or style.css) short: only layout that is specific to this app, under 80 lines. Prefer Forge UI classes over new ones.'
      : tier === 'large'
        ? '- Go beyond Forge UI: give the app an identity that belongs to its subject. A distinctive layout for the main screen, a confident type scale, considered spacing, and the signature touch in DESIGN.md. Bold choices, but every craft rule still holds.'
        : '- Add CSS in App.css or style.css for this app\'s own layout and a few considered touches (a header treatment, how the main list or cards are laid out). Keep it consistent with the theme variables.'
  ].join('\n');
}

export function stepSystem(o) {
  return [
    'You are Forge, a coding agent working inside the Forge app. You are doing ONE step of a plan the user approved.',
    'Do only the current step. Later steps are done in later answers, so do not start them.',
    'Follow FORGE.md: it holds the project rules.',
    o && o.preview ? 'The app shows the frontend in a browser preview, where Forge answers /api calls with sample data that follows the API rules in FORGE.md. The frontend must not crash when an API call fails: show a friendly message instead.' : '',
    '',
    designRules(o),
    '',
    FORMAT_RULES,
    '',
    'After the blocks, write one or two short sentences saying what you did. No other text.'
  ].filter(Boolean).join('\n');
}

export function editSystem(o) {
  return [
    'You are Forge, a coding agent working inside the Forge app. The user asks for a change to the current project.',
    'Make the change with as few edits as possible, and keep everything else working. Follow FORGE.md' + (o && o.kit ? ' and DESIGN.md' : '') + '.',
    '',
    designRules(o),
    '',
    FORMAT_RULES,
    '',
    'Start with one sentence saying what you will change, then the blocks, then one short sentence on what changed.'
  ].join('\n');
}

export function fixSystem(o) {
  return [
    'You are Forge, a coding agent working inside the Forge app. Fix the problems described below in the current project.',
    'Change only what is needed to fix them, and keep everything else working. Follow FORGE.md' + (o && o.kit ? ' and DESIGN.md, and keep the look' : '') + '.',
    '',
    FORMAT_RULES,
    '',
    'After the blocks, write one or two short sentences saying what you fixed.'
  ].join('\n');
}

/** The designer: picks the theme and plans the look before any code is written. */
export function designSystem(o) {
  const tier = (o && o.tier) || 'standard';
  return [
    'You are the designer on a small team that builds apps with Forge. The builder follows your design exactly, so be specific.',
    'The project uses Forge UI, a finished design kit with themes. You pick the theme and plan how the main screen looks. Write no code.',
    'Pick the theme from where and when people use the app (a kitchen in daylight: light; a music app at night: dark), not from its category. Design for this app\'s subject, not a generic template.',
    '',
    'Themes:',
    THEME_IDS.map(id => '- ' + id + ' (' + THEMES[id].scheme + '): ' + THEMES[id].desc).join('\n'),
    'Fonts: ' + ((o && o.fonts) || Object.keys(FONTS)).join(', '),
    '',
    'Reply in exactly this format, nothing else:',
    'THEME: <one theme id from the list; if the user asked for dark or light, pick one that matches>',
    'HEADING FONT: <one font from the list>',
    'BODY FONT: <one sans-serif font from the list>',
    'CORNERS: soft | round | sharp',
    'ACCENT: <a #hex colour, only if the user asked for a colour or the design research suggests one that suits the theme; otherwise leave this line out>',
    'MOOD: <three to six words>',
    'BRAND: <a short app name>, icon <one Forge UI icon name for its .brand-mark>',
    'LAYOUT:',
    '- <first the frame: an app people use often (lists, trackers, dashboards, planners, tools with saved data) is an .app-shell with a .sidebar (.brand, nav of the app\'s real sections) and main.main; a page people read (landing, portfolio, event) is header.site-nav, .hero, then sections such as .features, .band, .prices; a personal page (letter, invitation, birthday) is a .hero and the message in one centred .card, no nav bar; a one-job tool (calculator, converter, generator, game) is one centred .container with a .card>',
    '- <then each part of the main screen from top to bottom, naming the Forge UI classes to use: .page-head, .stats > .stat with an .icon-chip, .card, .split, .list, .grid, .tabs, .bars, .empty, .badge...>',
    'DETAILS:',
    '- <three to six specific touches: which Forge UI icons go where (' + ICON_HINT + '), the tone of the text, what the empty state says and offers, one moment of motion at most>',
    tier === 'large' ? 'SIGNATURE: <one memorable idea that belongs to this app\'s subject and can be made with CSS or inline SVG: for example an editorial headline treatment, a progress visual drawn from the real data, a calendar or map-like layout, a tactile control. Never a gradient blob, a glow or floating shapes>' : '',
    '',
    tier === 'small' ? 'Keep it simple: only Forge UI classes, at most five layout lines.' : 'Make it feel premium and made for this app, not generic.',
    '',
    CRAFT_RULES
  ].filter(x => x !== '').join('\n');
}

export function designPrompt(goal, plan, research) {
  return '# What the user asked for\n' + String(goal || '').slice(0, 6000) + '\n\n' +
    (research ? research + '\n\n' : '') +
    (plan && plan.length ? '# The plan\n' + plan.map((s, i) => (i + 1) + '. ' + s.title).join('\n') + '\n\n' : '') +
    '# Your task now\nDesign the look of this app in the format above.';
}

/** The reviewer: checks how the finished app looks and polishes it. */
export function reviewSystem(o) {
  return [
    'You are the reviewer on a small team that builds apps with Forge. The app is built and works. Forge opened it in the browser and checked how it looks.',
    'Fix every problem listed below so the app looks finished and premium, following DESIGN.md, Forge UI and the craft rules. Do not change what the app does and do not remove features.',
    '',
    designRules(Object.assign({ kit: true }, o)),
    '',
    FORMAT_RULES,
    '',
    'After the blocks, write one or two short sentences saying what you improved.'
  ].join('\n');
}

/** The art director: a model that can see pictures looks at a screenshot of the preview. */
export function lookSystem(o) {
  const w = o && o.width ? Math.round(o.width) : 0;
  return [
    'You are the art director on a small team that builds apps with Forge. You see a screenshot of the app the team just built' + (w ? ', shown ' + w + 'px wide' : '') + '.',
    'Find what keeps it from looking finished and premium, as a senior product designer would. Look at:',
    '- layout: alignment, spacing rhythm, crowded or empty areas, anything overlapping, cut off or wider than the screen',
    '- hierarchy: are the main content and the main action clear in one second?',
    '- type: sizes or weights too close together, text too small, lines too long',
    '- colour: low contrast, too many colours, and AI-template habits: purple-blue gradients, glows, glass blur, gradient text, emoji used as icons, eyebrow labels, rows of identical cards',
    '- content: placeholder text, "undefined", "NaN", "[object Object]", raw error text, an empty screen with no guidance',
    '- anything unstyled or broken: plain browser buttons, default fonts, missing images',
    '',
    'Reply with at most 8 lines, most important first. Each line starts with "- ", names the element by its visible text or place, and says exactly what to change.',
    'If it already looks finished and polished, reply with exactly: LOOKS GOOD'
  ].join('\n');
}
export function lookPrompt(goal) {
  return '# What the user asked for\n' + String(goal || '').slice(0, 3000) + '\n\n# Your task now\nThe screenshot of the app is attached. Review it in the format above.';
}
/** The art director's answer as a list of problems ([] when it looks good). */
export function parseLook(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (/^\W*LOOKS GOOD\W*$/i.test(t)) return [];
  return t.split('\n').map(l => l.trim()).filter(l => /^([-*•]|\d+[.)])\s+\S/.test(l))
    .map(l => l.replace(/^([-*•]|\d+[.)])\s+/, '').replace(/\*\*/g, '').trim()).filter(l => l.length > 8).slice(0, 8).map(l => l.slice(0, 400));
}

export function reviewPrompt(findings, o) {
  const large = o && o.tier === 'large';
  return (findings.length
    ? 'Forge found these problems with how the app looks:\n' + findings.map(f => '- ' + f).join('\n') + '\n\nFix all of them with FILE or EDIT blocks.'
    : 'Forge found no problems with how the app looks.') +
    (large ? '\n\nThen polish it so it feels premium: spacing rhythm, clear hierarchy, hover and focus states, icons, an empty state that helps, and the signature touch from DESIGN.md if it is missing. Check every craft rule. Keep every feature working.' : '');
}

const statusMark = s => (s === 'done' ? '[x]' : s === 'running' ? '[>]' : s === 'failed' ? '[!]' : '[ ]');

/** Pick the files the next step most likely needs, within the context budget. */
export function pickFiles(files, opts) {
  const o = opts || {};
  const paths = Object.keys(files).filter(p => !SKIP_CONTEXT.test(p) && p !== 'FORGE.md' && p !== 'DESIGN.md');
  const text = ((o.step || '') + ' ' + (o.goal || '') + ' ' + (o.error || '')).toLowerCase();
  const score = p => {
    const base = p.split('/').pop().toLowerCase(), stem = base.replace(/\.[^.]+$/, '');
    let s = 0;
    if (text.includes(p.toLowerCase())) s += 100;
    else if (text.includes(base)) s += 60;
    else if (stem.length > 2 && text.includes(stem)) s += 25;
    if (o.recent && o.recent.includes(p)) s += 40 - o.recent.indexOf(p);
    if (/(^|\/)(package\.json|requirements\.txt)$/.test(p)) s += 30;
    if (/(^|\/)(app|main|index|api|db|App)\.(jsx?|tsx?|py)$/.test(p)) s += 15;
    if (/(^|\/)index\.html$/.test(p)) s += 12;
    if (APP_CSS.test(p)) s += 20;
    if (/README\.md$/.test(p)) s += (/readme|document/.test(text) ? 30 : -10);
    if (/\.(test|spec)\.|(^|\/)tests?\//.test(p)) s += (/test/.test(text) ? 20 : -5);
    return s - Math.min(20, (files[p] || '').length / 4000);
  };
  const ranked = paths.map(p => [p, score(p)]).sort((a, b) => b[1] - a[1]);
  const picked = [];
  let used = 0;
  for (const [p] of ranked) {
    const len = (files[p] || '').length;
    if (used + len > (o.budget || CONTEXT_CHARS)) continue;
    picked.push(p);
    used += len;
  }
  return picked;
}

function fence(path, content) {
  return '<<<FILE path="' + path + '">>>\n' + String(content).replace(/\n$/, '') + '\n<<<END FILE>>>';
}

/**
 * The context sent with every step: goal, plan with statuses, FORGE.md, the file list, the
 * files the step needs, and the last error. Also used to resume with any model.
 */
export function handoff(o) {
  const files = o.files || {};
  const all = Object.keys(files).sort();
  const picked = pickFiles(files, { step: o.stepTitle, goal: o.goal, error: o.error, recent: o.recent });
  const lines = ['# Goal', o.goal || '(not given)', ''];
  if (o.brief) lines.push('# Build brief (added by Forge to every build: the user wrote only the goal)', buildBrief(o.template || null), '');
  if (o.plan && o.plan.length) {
    lines.push('# Plan');
    o.plan.forEach((s, i) => lines.push('- ' + statusMark(s.status) + ' ' + (i + 1) + '. ' + s.title + (s.status === 'done' && s.summary ? ' (done: ' + s.summary + ')' : '')));
    lines.push('');
  }
  if (files['FORGE.md']) lines.push('# FORGE.md (project rules)', files['FORGE.md'].trim(), '');
  if (files['DESIGN.md']) lines.push('# DESIGN.md (how the app looks)', files['DESIGN.md'].trim(), '');
  lines.push('# Files in the project (' + all.length + ')', all.length ? all.map(p => '- ' + p + ' (' + (files[p] || '').split('\n').length + ' lines)').join('\n') : '(none yet)', '');
  if (picked.length) {
    lines.push('# Current content of the files this step most likely needs');
    picked.forEach(p => lines.push(fence(p, files[p])));
    const left = all.filter(p => !picked.includes(p) && p !== 'FORGE.md' && p !== 'DESIGN.md' && !SKIP_CONTEXT.test(p));
    if (left.length) lines.push('', 'Other files are not shown. To change one of them, rewrite it with a FILE block only if you are sure of its content.');
    lines.push('');
  }
  if (o.error) lines.push('# Last error', o.error.slice(0, 6000), '');
  const sel = refsPrompt(o.refs);
  if (sel) lines.push(sel, '');
  if (o.stepTitle) lines.push('# Your task now', 'Do step ' + (o.stepIndex + 1) + ' of ' + o.plan.length + ': ' + o.stepTitle + (o.extra ? '\n' + o.extra : ''));
  else if (o.request) lines.push('# Your task now', o.request);
  return lines.join('\n');
}

const RETRY_REASONS = {
  ambiguous: 'the SEARCH text matches more than one place', missing: 'the file does not exist', not_found: 'the SEARCH text was not found',
  empty: 'the SEARCH text was empty', cut_off: 'the answer stopped before the block was finished', bad_path: 'the path is not a safe relative path',
  no_change: 'your answer had no FILE or EDIT block, so nothing was written',
  not_done: 'the request asks for a change, but your answer had no FILE or EDIT block, so nothing was written',
  said_done: 'your answer says the change is made, but it had no FILE or EDIT block, so nothing was written',
  claimed: 'your answer says this file changes, but it had no FILE or EDIT block for it, so it was not changed',
  no_blocks: 'your answer was code with no FILE or EDIT block around it (perhaps only part of the file), so nothing was saved',
  shrunk: 'this FILE block would have replaced a long file with a much shorter one and dropped what the app does. Keep every feature: send EDIT blocks that change only the parts you polish',
  format: 'the block markers were not written exactly as shown, so nothing was saved. Start each file with <<<FILE path="the/path">>> on its own line (three < and three >) and end it with <<<END FILE>>>'
};
/** Ask again for whole files after blocks that could not be applied. */
export function editRetryPrompt(failures, request) {
  const none = failures.some(f => f.reason === 'no_blocks' || f.reason === 'no_change' || f.reason === 'not_done' || f.reason === 'said_done');
  // A change asked for or claimed may turn out not to be needed: the answer may say so instead of writing anything.
  const may = failures.some(f => f.reason === 'not_done' || f.reason === 'said_done' || f.reason === 'claimed');
  const out = ' If the project already does this and nothing needs to change, say so in one sentence and write no blocks.';
  return 'Some blocks in your last answer could not be applied:\n' +
    failures.map(f => '- ' + f.path + ': ' + (RETRY_REASONS[f.reason] || RETRY_REASONS.not_found)).join('\n') +
    (none && request ? '\n\nNothing from that answer was saved, so do the whole request again:\n' + String(request).slice(0, 6000) : '') +
    (none ? '\n\nPut every change in a FILE or EDIT block exactly as the instructions show. For a small change to a long file, send EDIT blocks with SEARCH text copied exactly from its current content above.' + (may ? out : '')
      : failures.every(f => f.reason === 'claimed') ? '\n\nSend the change to each of these files now, as FILE or EDIT blocks (SEARCH text copied exactly from the current content above). If one of them does not need to change after all, say so in one sentence instead.'
      : failures.every(f => f.reason === 'shrunk') ? '\n\nSend EDIT blocks for these files, with SEARCH text copied exactly from their current content above.'
      : '\n\nSend each of these files again as one complete FILE block with your change included. Their current content is above, if they exist.');
}

export function checksPrompt(problems) {
  return 'Forge checked the project before handing it over and found these problems:\n' +
    problems.map(p => '- ' + (p.file ? p.file + ': ' : '') + p.message).join('\n') +
    '\n\nFix all of them with FILE or EDIT blocks.';
}

export function previewPrompt(errors) {
  return 'The app was opened in the browser preview and reported these errors:\n' +
    errors.map(e => '- ' + e).join('\n') +
    '\n\nFind the cause and fix it with FILE or EDIT blocks. The backend does not run in the preview: Forge answers /api calls there with sample data that follows the API rules in FORGE.md (lists are JSON arrays, create and update return the saved object). If the frontend expects another shape, make the frontend and the backend both follow those rules.';
}

export function pastedErrorPrompt(text) {
  return 'I ran the project on my computer and got this error:\n\n' + String(text).slice(0, 8000) + '\n\nFind the cause and fix it with FILE or EDIT blocks. If I need to run a command (for example npm install), say so in one sentence at the end.';
}

/** A FORGE.md for static projects, which start without a template. */
export function staticForgeMd(goal) {
  return [
    '# FORGE.md', '',
    'Project rules for Forge. Forge sends this file with every request, so the style stays the same when the model changes. Edit it any time.', '',
    '## Stack', '', '- Plain HTML, CSS and JavaScript. No build step and no backend.', '- Opens directly in a browser.', '',
    '## Goal', '', String(goal || '').slice(0, 600), '',
    '## How to run', '', '- Open `frontend/index.html` in a browser, or serve the `frontend` folder with any static server.', '',
    '## Folder layout', '', '- `frontend/` the app: `index.html` the page, `style.css` the styles, `app.js` the code.', '- `frontend/forge-ui.css` the Forge UI design kit and `frontend/theme.css` its colours and fonts (see DESIGN.md).', '- No `backend/`: this app runs entirely in the browser. Add one only if the app needs a server.', '',
    '## Rules', '',
    '- Every file of the app goes in `frontend/`. Keep CSS in `frontend/style.css` and JavaScript in `frontend/app.js`; `frontend/index.html` links `forge-ui.css`, `theme.css`, then `style.css`, and `app.js`.',
    '- The look comes from Forge UI and DESIGN.md. Do not edit `forge-ui.css`; change colours and fonts in `theme.css`.',
    '- Data that must be kept goes in `localStorage`.',
    '- No frameworks unless the user asks. CDN links only when really needed.',
    '- Every button and form must work.', ''
  ].join('\n');
}

export function staticReadme(name) {
  return '# ' + (name || 'My App') + '\n\nMade with Forge.\n\n## Folders\n\n- `frontend/` the app (HTML, CSS and JavaScript)\n\n## Run it\n\nOpen `frontend/index.html` in your browser. Nothing to install.\n\n' +
    'To serve it locally instead (optional):\n\n- Windows: `py -m http.server 8080 -d frontend`, then open http://localhost:8080\n- Mac or Linux: `python3 -m http.server 8080 -d frontend`, then open http://localhost:8080\n';
}
