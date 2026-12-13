// What the agents send to the model: the planner, the designer, the builder (step, edit and fix
// prompts), the reviewer, and the handoff context used for every step and for resuming
// (plan section 8.4).
import { KIT_GUIDE, THEMES, THEME_IDS, FONTS } from './kit.js';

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
    'Every template keeps the user interface in frontend/ and any server code in backend/. The static template starts empty: its first step creates frontend/index.html, frontend/style.css and frontend/app.js.',
    'A designer on the team picks the look and Forge adds a finished design kit, so never plan a separate "styling" step. Each step that builds a screen writes its markup and its CSS together.',
    'The last step should update README.md and FORGE.md when the app changed how it is run.'
  ].join('\n');
}

/** How the app should look: the builder's design rules, by model size (kit.js modelTier). */
export function designRules(o) {
  if (!o || !o.kit) return '';
  const tier = o.tier || 'standard';
  return [
    'How the app looks matters as much as how it works: people judge it in the first second.',
    KIT_GUIDE,
    'Rules:',
    '- Follow DESIGN.md: its theme, layout and details. Build every screen from Forge UI.',
    '- Colours, fonts, corners and shadows only through the variables (var(--accent), var(--surface), var(--r)...). Never hard-code colours, and never style inputs or buttons back to plain browser looks.',
    '- Every list has an .empty state with a friendly line, every load a .spinner or .skeleton, every error an .alert.error that says what to do next.',
    '- Real, warm, specific text. No lorem ipsum, no "Item 1", no TODO.',
    '- Use emoji or small inline SVG icons as visual cues. It must work on a phone: nothing wider than the screen.',
    '- Every class you use must exist in Forge UI or in your own CSS file. Before you finish, check that each className or class you wrote has a rule.',
    tier === 'small'
      ? '- Keep your own CSS (App.css or style.css) short: only layout that is specific to this app, under 80 lines. Prefer Forge UI classes over new ones.'
      : tier === 'large'
        ? '- Go beyond Forge UI: give the app a distinctive, polished identity. Refined spacing and hierarchy, a striking header or hero, subtle motion and hover states, inline SVG illustrations or icons, and the signature touch in DESIGN.md. Keep it consistent with the theme variables.'
        : '- Add CSS in App.css or style.css for this app\'s own layout and a few tasteful touches (hover states, a header treatment, icons). Keep it consistent with the theme variables.'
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
    '',
    'Themes:',
    THEME_IDS.map(id => '- ' + id + ' (' + THEMES[id].scheme + '): ' + THEMES[id].desc).join('\n'),
    'Fonts: ' + Object.keys(FONTS).join(', '),
    '',
    'Reply in exactly this format, nothing else:',
    'THEME: <one theme id from the list; if the user asked for dark or light, pick one that matches>',
    'HEADING FONT: <one font from the list>',
    'BODY FONT: <one sans-serif font from the list>',
    'CORNERS: soft | round | sharp',
    'ACCENT: <a #hex colour, only if the user asked for a colour; otherwise leave this line out>',
    'MOOD: <three to six words>',
    'LAYOUT:',
    '- <each part of the main screen from top to bottom, naming the Forge UI classes to use: .header, .hero, .card, .grid, .list, .tabs, .empty, .badge...>',
    'DETAILS:',
    '- <three to six specific touches: icons (emoji or inline SVG), hover effects, motion, the tone of the text, what the empty state says>',
    tier === 'large' ? 'SIGNATURE: <one memorable visual idea the builder can make with CSS or inline SVG, for example a glowing gradient hero, floating shapes or an animated illustration>' : '',
    '',
    tier === 'small' ? 'Keep it simple: only Forge UI classes, at most five layout lines.' : 'Make it feel premium and made for this app, not generic.'
  ].filter(x => x !== '').join('\n');
}

export function designPrompt(goal, plan) {
  return '# What the user asked for\n' + String(goal || '').slice(0, 6000) + '\n\n' +
    (plan && plan.length ? '# The plan\n' + plan.map((s, i) => (i + 1) + '. ' + s.title).join('\n') + '\n\n' : '') +
    '# Your task now\nDesign the look of this app in the format above.';
}

/** The reviewer: checks how the finished app looks and polishes it. */
export function reviewSystem(o) {
  return [
    'You are the reviewer on a small team that builds apps with Forge. The app is built and works. Forge opened it in the browser and checked how it looks.',
    'Fix every problem listed below so the app looks finished and premium, following DESIGN.md and Forge UI. Do not change what the app does and do not remove features.',
    '',
    designRules(Object.assign({ kit: true }, o)),
    '',
    FORMAT_RULES,
    '',
    'After the blocks, write one or two short sentences saying what you improved.'
  ].join('\n');
}

export function reviewPrompt(findings, o) {
  const large = o && o.tier === 'large';
  return (findings.length
    ? 'Forge found these problems with how the app looks:\n' + findings.map(f => '- ' + f).join('\n') + '\n\nFix all of them with FILE or EDIT blocks.'
    : 'Forge found no problems with how the app looks.') +
    (large ? '\n\nThen polish it so it feels premium: spacing rhythm, clear hierarchy, hover and focus states, smooth motion, icons, a delightful empty state, and the signature touch from DESIGN.md if it is missing. Keep every feature working.' : '');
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
  if (o.stepTitle) lines.push('# Your task now', 'Do step ' + (o.stepIndex + 1) + ' of ' + o.plan.length + ': ' + o.stepTitle + (o.extra ? '\n' + o.extra : ''));
  else if (o.request) lines.push('# Your task now', o.request);
  return lines.join('\n');
}

const RETRY_REASONS = {
  ambiguous: 'the SEARCH text matches more than one place', missing: 'the file does not exist', not_found: 'the SEARCH text was not found',
  empty: 'the SEARCH text was empty', cut_off: 'the answer stopped before the block was finished', bad_path: 'the path is not a safe relative path',
  format: 'the block markers were not written exactly as shown, so nothing was saved. Start each file with <<<FILE path="the/path">>> on its own line (three < and three >) and end it with <<<END FILE>>>'
};
/** Ask again for whole files after blocks that could not be applied. */
export function editRetryPrompt(failures) {
  return 'Some blocks in your last answer could not be applied:\n' +
    failures.map(f => '- ' + f.path + ': ' + (RETRY_REASONS[f.reason] || RETRY_REASONS.not_found)).join('\n') +
    '\n\nSend each of these files again as one complete FILE block with your change included. Their current content is above, if they exist.';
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
