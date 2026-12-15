// Forge app UI (moved from the v1 single file). startApp() is called after sign-in.
import { SAMPLES } from './samples.js';
import { markSVG } from './brand.js';
import { keyHelpHTML, startsFree, keyHelp, hostOf } from './keyhelp.js';
import { parseBlocks, planIntro, applyEditBlock, UNREAD_BLOCK, bareCode, fragmentFile } from './engine/blocks.js';
import { claimsChange, saysNoChange, asksForChange, missedFiles } from './engine/claims.js';
import { startPlan, startNeeds, withStarter } from './engine/starter.js';
import { runChecks } from './engine/checks.js';
import { buildPreview as bundlePreview, findEntry, hasBackend, isBackendRequest, LOADING_PAGE, loadingPage, packageUrls, SHOT_LIB } from './engine/preview.js';
import { inlinePackages, inlinedPackage, prefetchPackages } from './engine/vendor.js';
import { getPdf, putPdf } from './engine/pdfstore.js';
import { TEMPLATE_INFO, TEMPLATE_IDS, planSystem, planPrompt, stepSystem, editSystem, fixSystem, designSystem, designPrompt, reviewSystem, reviewPrompt, lookSystem, lookPrompt, parseLook, handoff, editRetryPrompt, checksPrompt, previewPrompt, pastedErrorPrompt, staticForgeMd, staticReadme } from './engine/prompts.js';
import { THEMES, kitFiles, kitPaths, hasKit, ensureKit, defaultDesign, parseDesign, designMd, themeCss } from './engine/kit.js';
import { designBrief, briefFonts, researchPrompt, withResearch } from './engine/research.js';
import { client as ghClient, parseRepo, repoName, repoUrl, importRepo, planPush, applyPush, commitMessage } from './engine/github.js';
import { filesFromZip, skippedNote, firstFile } from './engine/importer.js';
import { makeRef, refLabel, addRef, relocate } from './engine/refs.js';
import { taskState, groupTasks } from './engine/agents.js';
import { getShot, putShot, describePin, pinsPrompt } from './engine/shots.js';
import { canTest, parseTests, screenCode, testerPrompt, testerSystem, testFixPrompt, testSummary, TEST_FIX_ROUNDS } from './engine/tester.js';
import { modelTier, canSee } from './engine/tier.js';
import { styleFindings, sameTopic } from './engine/look.js';
import { safeName, downloadZip, exportPptx, exportDocx, exportXlsx, longDate, XLSX_FIRST_ROW } from './engine/exports.js';
import { layoutAt, isDark, kickerOf, figuresOf, labelOf, density, twoCols, cardBox, figBox, headBox, keyFigure, whenOf, closingLines, plain as plainText } from './engine/deck.js';
import { createDesktopUI } from './desktop-ui.js';
import { toLocalChat } from './sync.js';
import * as PA from './engine/paper.js';
import * as A2 from './engine/a2ui.js';
import * as LA from './engine/liveapps.js';
import * as GF from './engine/gforms.js';
import * as CD from './engine/cards.js';
import * as MC from './engine/mcp.js';
import { makeGoogle } from './engine/google.js';
import * as FG from './engine/figures.js';
import * as IG from './engine/integrity.js';
import * as VN from './engine/venues.js';
import * as PK from './engine/paperkit.js';
import * as RF from './engine/readfile.js';
import { askedFormat, targetWords, longPlan, chatTitle, shorten, parseContents, sectionsWritten, frontMatter, WORDS_PER_PAGE } from './engine/request.js';

export function startApp(hooks) {
hooks.ensureChat = hooks.ensureChat || (async () => null);
hooks.checkpoint = hooks.checkpoint || (async () => false);
let DK = { enabled: false };   // Forge for Windows (desktop-ui.js); set in init()
// "Create in Google" (engine/google.js): tests pass hooks.googleFetch and hooks.googleOAuth instead of Google.
const GG = makeGoogle({ fetch: (u, o) => (hooks.googleFetch || window.fetch.bind(window))(u, o), oauth2: hooks.googleOAuth ? () => hooks.googleOAuth : null });


// ---------------------------------------------------------------- helpers
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Server records use UUIDs, so local ids do too.
const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const L = (...lines) => lines.join('\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CANCEL = { cancelled: true };
const CUR = '⁣';
const numOr0 = v => { if (typeof v === 'number') return v; const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; };
function readJSON(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } }

const ICONS = {
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  thumbUp: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  thumbDown: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  cloud: '<path d="M17.5 19H7a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4.5 4.5 0 0 1-1.5 9z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
  terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  panelR: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
  panelL: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M15 8l2 2"/>',
  pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  chart: '<path d="M3 3v18h18M7 16v-5M12 16V8M17 16v-8"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/>',
  slides: '<path d="M2 3h20M4 3v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V3M12 16v5M8 21h8"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  max: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>'
};
const ic = (n, cls) => '<svg class="i ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[n] || '') + '</svg>';

// ---------------------------------------------------------------- models and settings
// Where answers come from:
//   Forge Cloud - models on the Forge server, with a daily prompt limit per person
//   My key      - the user's own provider key, stored encrypted on the Forge server (never in this browser)
//   Local       - Ollama on this computer, called straight from the browser
// The sample chats ("Try a sample") are played back without AI and are labelled Sample.
const SOURCE_COLORS = { forge: '#FF6B3D', key: '#56B6C2', local: '#A7B86F', demo: '#B59A7A' };
const GROUPS = ['Forge Cloud', 'My key', 'Local'];
const DEFAULTS = { ollamaUrl: 'http://localhost:11434', ollamaModel: 'qwen2.5-coder:7b', byokModels: {}, myModels: [] };
const settings = Object.assign({}, DEFAULTS, readJSON('forge.settings', {}));
settings.byokModels = Object.assign({}, settings.byokModels);
settings.myModels = Array.isArray(settings.myModels) ? settings.myModels.filter(x => x && typeof x.p === 'string' && typeof x.m === 'string') : [];
try { localStorage.removeItem('forge.keys'); } catch (e) { /* the old demo kept provider keys in the browser: never again */ }
let catalog = { loaded: false, platform: { available: false, models: [], notice: '', quota: null }, mock: !!hooks.mockAI, providers: [] };

function saveSettings() {
  writeJSON('forge.settings', { ollamaUrl: settings.ollamaUrl, ollamaModel: settings.ollamaModel, byokModels: settings.byokModels, myModels: settings.myModels });
}
// My keys form: the Forge server's provider list, or (desktop app, no account or offline) the
// providers whose keys can stay on this PC.
const keyProviders = () => (catalog.providers.length || !DK.enabled ? catalog.providers : DK.pcProviders());
const providerInfo = id => keyProviders().find(p => p.id === id);
function byokModelFor(p) {
  const mine = settings.myModels.find(x => x.p === p.id);
  return (mine && mine.m) || settings.byokModels[p.id] || ((p.models.find(m => m.code) || p.models[0] || {}).id) || '';
}
// My keys: the models the person added, in their order, like Forge Cloud's list: the first is the primary and the
// others are fallbacks. When the chosen one is out of quota or not answering, the server tries the others in order.
function myModels() {
  const saved = new Set(allowKeys() ? catalog.providers.filter(p => p.saved).map(p => p.id) : []);
  // A key saved before Forge kept a list brings its one model, and the key model in use joins the list too.
  const join = [];
  Object.keys(settings.byokModels).forEach(pid => { if (!settings.myModels.some(y => y.p === pid)) join.push({ p: pid, m: settings.byokModels[pid] }); });
  const chosen = /^key:([^:]+):(.+)$/.exec(S.modelId || '');
  if (chosen) join.push({ p: chosen[1], m: chosen[2] });
  let added = false;
  join.forEach(x => {
    if (x.m && saved.has(x.p) && !settings.myModels.some(y => y.p === x.p && y.m === x.m)) { settings.myModels.push(x); added = true; }
  });
  if (added) saveMyModels();
  return settings.myModels.filter(x => saved.has(x.p));
}
function saveMyModels() {
  // The old one-model-per-key setting follows the list (the first of each key), so it never brings back a removed model.
  settings.byokModels = {};
  settings.myModels.forEach(x => { if (!settings.byokModels[x.p]) settings.byokModels[x.p] = x.m; });
  saveSettings();
}
function addMyModel(pid, id) {
  if (!pid || !id) return false;
  if (settings.myModels.some(x => x.p === pid && x.m === id)) return false;
  settings.myModels.push({ p: pid, m: id }); saveMyModels();
  return true;
}
/** The person's other models, sent with a My key request: the server tries them in order when this one fails. */
function keyFallbacks(m) {
  if (!m || m.mode !== 'byok' || m.onPc) return [];
  return myModels().filter(x => !(x.p === m.provider && x.m === m.model)).slice(0, 8).map(x => ({ provider: x.p, model: x.m }));
}
const fmtTok = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : String(n);
// The admin's daily cost limit (an estimate in US dollars): a warning from 80%, and Forge Cloud stops at 97%
// (the server's COST_WARN_AT and COST_STOP_AT, sent with the quota).
function costState() {
  const q = catalog.platform.quota, c = q && q.cost_day;
  if (!c || c.limit == null || !(c.limit > 0)) return null;
  const pct = c.used / c.limit;
  return { pct, used: c.used, limit: c.limit, stopAt: c.stop_at || 0.97, level: pct >= (c.stop_at || 0.97) ? 'stop' : pct >= (c.warn_at || 0.8) ? 'warn' : '' };
}
const usd = v => '$' + (v > 0 && v < 0.01 ? v.toFixed(4) : v.toFixed(2));
function costText(cs) {
  const p = Math.min(100, Math.round(cs.pct * 100));
  return cs.level === 'stop' ? 'You\'ve used ' + p + '% of today\'s Forge Cloud limit, so Forge Cloud stops until tomorrow. Use My key or Local to keep going.'
    : 'You\'ve used ' + p + '% of today\'s Forge Cloud limit (' + usd(cs.used) + ' of ' + usd(cs.limit) + '). It stops at ' + Math.round(cs.stopAt * 100) + '%.';
}
function quotaText() {
  const q = catalog.platform.quota;
  if (!q) return 'Free daily prompts';
  const parts = [q.left == null ? 'No daily prompt limit' : q.left + ' of ' + q.limit + ' prompts left today'];
  const cs = costState();
  if (cs) parts.push(usd(cs.used) + ' of ' + usd(cs.limit) + ' used today');
  const td = q.tokens_day, tm = q.tokens_month;
  if (td && td.left != null) parts.push(fmtTok(td.left) + ' tokens left today');
  else if (tm && tm.left != null) parts.push(fmtTok(tm.left) + ' tokens left this month');
  return parts.join(' · ');
}
const quotaShort = () => {
  const q = catalog.platform.quota, cs = costState();
  if (cs && cs.level === 'stop') return 'stopped for today';
  if (cs && cs.level === 'warn') return Math.round(cs.pct * 100) + '% of today\'s limit';
  return q && q.left != null ? q.left + ' left' : '';
};
const allowKeys = () => catalog.allow_byok !== false;
const allowLocal = () => catalog.allow_local !== false;
function modelList() {
  // The admin's first Forge Cloud model is the primary: everyone starts with it ("forge:auto", so a new
  // primary applies to everyone who didn't pick a model). The rest are fallbacks, tried in order when the
  // chosen one is busy. "Auto" shows only while no Forge Cloud model is set up.
  const pm = catalog.platform.available ? (catalog.platform.models || []) : [], primary = pm[0];
  // Code mode starts with the admin's model for Code when there is one (the server picks it for "auto").
  const chat = S.cur ? cur() : null, codeM = chat && chat.mode === 'code' && catalog.platform.code_model ? pm.find(x => x.id === catalog.platform.code_model) : null;
  let fb = codeM ? pm.filter(x => x !== codeM) : pm.slice(1);   // with a Code model, the primary becomes its first fallback
  if (chat && chat.mode === 'code') fb = bySize(fb);              // the server falls back to the biggest models first for Code
  const out = [codeM
    ? { id: 'forge:auto', mode: 'platform', provider: 'forge', group: 'Forge Cloud', name: codeM.name, primary: true, tag: 'Code', color: SOURCE_COLORS.forge, speed: 1.4, live: true,
      desc: restingText(codeM) || 'Forge Cloud\'s model for Code · then ' + plural(pm.length - 1, 'fallback') + ' if busy · ' + quotaText() }
    : primary
    ? { id: 'forge:auto', mode: 'platform', provider: 'forge', group: 'Forge Cloud', name: primary.name, primary: true, tag: 'Primary', color: SOURCE_COLORS.forge, speed: 1.4, live: true,
      desc: restingText(primary) || (fb.length === 1 ? 'Then ' + fb[0].name + ' if busy' : fb.length ? 'Then ' + fb.length + ' fallbacks if busy' : 'Forge Cloud') + ' · ' + quotaText() }
    : { id: 'forge:auto', mode: 'platform', provider: 'forge', group: 'Forge Cloud', name: 'Forge Cloud', menuName: 'Auto', tag: 'Recommended', color: SOURCE_COLORS.forge, speed: 1.4, live: true,
      desc: catalog.noAccount ? 'Needs a Forge account · sign in to use it' : catalog.loaded && !catalog.platform.available ? 'Not set up on this server yet' : 'Picks a Forge Cloud model · ' + quotaText() }];
  fb.forEach((x, i) => out.push({ id: 'forge:' + x.id, mode: 'platform', provider: 'forge', group: 'Forge Cloud', name: x.name, model: x.id,
    tag: x.resting ? 'Resting' : 'Fallback', color: SOURCE_COLORS.forge, speed: 1.4, live: true, desc: restingText(x) || 'Fallback ' + (i + 1) + (x.provider ? ' · ' + x.provider : '') }));
  if (catalog.mock) out.push({ id: 'forge:mock', mode: 'mock', provider: 'forge', group: 'Forge Cloud', name: 'Forge test model', tag: 'Test', color: SOURCE_COLORS.forge, speed: 1.6, live: true, desc: 'Instant test answers. Uses no quota.' });
  const mine = myModels();
  mine.forEach((x, i) => {
    const p = catalog.providers.find(q => q.id === x.p), info = p.models.find(m => m.id === x.m), rest = mine.length - 1;
    const key = p.name + (p.last4 ? ' · your key ••' + p.last4 : ' · your key');
    out.push({ id: 'key:' + p.id + ':' + x.m, mode: 'byok', provider: p.id, providerName: p.name, model: x.m, group: 'My key', name: (info && info.name) || x.m,
      tag: rest ? (i ? 'Fallback' : 'Primary') : p.name, primary: !i, color: SOURCE_COLORS.key, speed: 1.3, live: true,
      desc: i ? 'Fallback ' + i + ' · ' + key : (rest ? 'Then ' + (rest === 1 ? mine[1].m : rest + ' fallbacks') + ' if busy · ' : '') + key });
  });
  // Desktop app: keys kept on this PC, called from this computer (no Forge server, no account).
  if (DK.enabled) DK.pcModels().forEach(x => out.push(Object.assign({ mode: 'byok', onPc: true, group: 'My key', color: SOURCE_COLORS.key, speed: 1.3, live: true }, x, { tag: x.tag || x.providerName })));
  if (!allowLocal()) return out;
  out.push({ id: 'local', mode: 'local', provider: 'ollama', group: 'Local', name: 'Local · ' + settings.ollamaModel, menuName: settings.ollamaModel, tag: 'Ollama', model: settings.ollamaModel, color: SOURCE_COLORS.local, speed: 0.8, live: true,
    desc: 'On this computer · ' + settings.ollamaUrl.replace(/^https?:\/\//, '') });
  // Desktop app: your own OpenAI-compatible server, its key in Windows Credential Manager.
  const srv = DK.enabled && DK.server();
  if (srv) out.push({ id: 'local:server', mode: 'local', provider: 'openai', group: 'Local', name: srv.model, tag: 'Your server', model: srv.model, color: SOURCE_COLORS.local, speed: 0.9, live: true,
    desc: 'Your server · ' + srv.url.replace(/^https?:\/\//, '') + (srv.last4 ? ' · key ••' + srv.last4 : '') });
  return out;
}
const getModel = id => { const list = modelList(); return list.find(m => m.id === (id || S.modelId)) || list[0]; };
// Forge Cloud models that failed lately rest for a while (the server says why and until when, in the model list).
const SIZE_RANK = { large: 0, standard: 1, small: 2 };
const sizeOf = x => x.size || modelTier({ model: x.id, name: x.name });
const bySize = list => list.map((x, i) => [x, i]).sort((a, b) => (SIZE_RANK[sizeOf(a[0])] - SIZE_RANK[sizeOf(b[0])]) || a[1] - b[1]).map(p => p[0]);
const clock = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
function restingText(x) {
  const r = x && x.resting;
  if (!r || (r.until && Date.parse(r.until) <= Date.now())) return '';
  return 'Resting: ' + (r.reason || 'failed lately') + (r.until ? ' · back at ' + clock(r.until) : '');
}
/** The Forge Cloud model a menu entry stands for ("Auto" is the Code model or the primary). */
function platformEntry(m) {
  const pm = catalog.platform.models || [];
  if (!m || m.mode !== 'platform') return null;
  if (m.id === 'forge:auto') { const c = S.cur ? cur() : null; return (c && c.mode === 'code' && pm.find(x => x.id === catalog.platform.code_model)) || pm[0] || null; }
  return pm.find(x => x.id === m.model) || null;
}
// A notice from the server ("X has used up its quota, so..."): mark X resting now, and ask for the real times soon.
let restRefresh = 0;
function noteResting(d) {
  const x = d && d.model && d.code ? (catalog.platform.models || []).find(y => y.name === d.model) : null;
  if (x && !restingText(x)) x.resting = { code: d.code, reason: '', until: null };
  if (Date.now() - restRefresh > 30000) { restRefresh = Date.now(); setTimeout(loadCatalog, 1500); }
}
const isLive = m => !!m.live;
function sourceName(m) {
  return m.mode === 'byok' ? m.providerName : m.mode === 'local' ? (m.provider === 'openai' ? 'Your server' : 'Ollama') : 'Forge Cloud';
}
// With no account (desktop app, no-account.js) only the local model can answer.
function defaultModelId() {
  if (catalog.noAccount) return allowLocal() ? 'local' : 'forge:auto';
  if (catalog.loaded && !catalog.platform.available) {
    const other = modelList().find(m => m.mode === 'mock') || modelList().find(m => m.mode !== 'platform');
    if (other) return other.id;
  }
  return 'forge:auto';
}
function fixModelChoice() {
  const m = modelList().find(x => x.id === S.modelId);
  // Your keys and the Forge Cloud models are known only once the server's list arrives, so a saved
  // choice of one of them is kept until then instead of being replaced by Forge Cloud on every reload.
  if (!m && !catalog.loaded && /^(key|forge):/.test(S.modelId || '')) return;
  if (!m || (m.mode === 'platform' && catalog.loaded && !catalog.platform.available)) S.modelId = defaultModelId();
}
async function loadCatalog() {
  try {
    const data = await hooks.api.aiModels();
    const texBefore = !!catalog.tex;
    catalog = Object.assign({ loaded: true }, data);
    catalog.loadedAt = Date.now();
    // A paper's card and the PDF tab depend on whether this server makes PDFs; they were drawn before the list came.
    if (!!catalog.tex !== texBefore && isPaper(cur())) { renderMessages(); renderWorkspace(); }
    if (catalog.tex && isPaper(cur())) wakeTex();   // a paper chat opened before the list came
  } catch (e) { return false; }
  fixModelChoice();
  renderTop();
  renderHistory();   // auto-delete's note and countdowns come with the catalog
  renderMaintenance();
  if ($('#settingsModal').classList.contains('open')) renderKeys();
  return true;
}
function setQuota(q) {
  if (!q) return;
  const before = costState();
  catalog.platform.quota = q;
  const now = costState();
  if (now && now.level && (!before || before.level !== now.level)) toast(costText(now), 8000);   // just crossed 80% or 97%
  renderTop();
}

// ---------------------------------------------------------------- how much each saved key was used
// From /api/keys/usage: answers and tokens through Forge (today, this month), plus what the provider says
// is left for OpenRouter and DeepSeek. Keys kept on this PC (Forge for Windows) aren't counted here.
const keyUse = { data: null, at: 0, busy: false };
function loadKeyUsage(fresh) {
  if (keyUse.busy || !hooks.api || !hooks.api.keyUsage || catalog.noAccount || !catalog.providers.some(p => p.saved)) return;
  if (!fresh && Date.now() - keyUse.at < 60000) return;
  keyUse.busy = true; keyUse.at = Date.now();
  hooks.api.keyUsage(fresh).then(r => { keyUse.data = r.providers || {}; paintKeyUsage(); })
    .catch(() => { /* offline: keep the last numbers */ }).finally(() => { keyUse.busy = false; });
}
const money = (v, c) => (c === 'USD' ? '$' : c === 'CNY' ? '¥' : '') + v.toFixed(v > 0 && v < 0.1 ? 3 : 2) + (c === 'USD' || c === 'CNY' ? '' : ' ' + c);
function useShort(pid, model) {
  const u = keyUse.data && keyUse.data[pid], b = u && u.balance;
  if (!u) return '';
  if (b && b.free_left != null && /:free$/.test(model || '')) return b.free_left + ' free left today';
  if (b && b.left != null) return money(b.left, b.currency) + ' left';
  if (b && b.spent_today) return money(b.spent_today, b.currency) + ' spent today';
  return u.today.requests ? plural(u.today.requests, 'answer') + ' today' : '';
}
function useLong(pid) {
  const u = keyUse.data && keyUse.data[pid], b = u && u.balance;
  if (!u) return '';
  const out = [];
  if (b && b.free_left != null && b.free_limit != null) out.push(b.free_left + ' of ' + b.free_limit + ' free-model requests left today');
  if (b && b.left != null) out.push(money(b.left, b.currency) + (pid === 'deepseek' ? ' left in your balance' : ' left on this key'));
  if (b && b.spent_today != null) out.push(money(b.spent_today, b.currency) + ' spent today, ' + money(b.spent_month || 0, b.currency) + ' this month');
  out.push('Through Forge: ' + plural(u.today.requests, 'answer') + ' (' + fmtTok(u.today.tokens) + ' tokens) today, ' + plural(u.month.requests, 'answer') + ' this month');
  return out.join(' · ');
}
// The line under a saved key in My keys, with a link to the provider's own page when it doesn't say what is left.
function useRowHTML(p) {
  const u = keyUse.data && keyUse.data[p.id];
  if (!u) return keyUse.data ? '' : '<span class="muted">Checking usage…</span>';
  const h = keyHelp(p), url = h && h.url;
  const label = 'Balance on ' + esc(hostOf(url || ''));
  const link = u.balance || !url ? '' : ' · ' + (DK.enabled
    ? '<button type="button" class="kk-link" data-act="dk-open-url" data-url="' + esc(url) + '">' + label + '</button>'
    : '<a class="kk-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>');
  return esc(useLong(p.id)) + (u.balance_error ? ' · <span class="kk-warn">' + esc(u.balance_error) + '</span>' : '') + link;
}
function paintKeyUsage() {
  renderTop();
  document.querySelectorAll('[data-use]').forEach(el => { const p = providerInfo(el.dataset.use); if (p) el.innerHTML = useRowHTML(p); });
}
function refreshQuota() { hooks.api.aiQuota().then(setQuota).catch(() => { /* offline */ }); }

// ---------------------------------------------------------------- app state
const S = { chats: [], cur: null, modelId: 'forge:auto', theme: 'dark', shared: [], teams: [] };   // shared: what others shared with you; teams: yours
let sharedOpen = null;   // the shared chat on screen (view only); never in S.chats, so it is never saved or synced
const cur = () => S.chats.find(c => c.id === S.cur) || (sharedOpen && sharedOpen.id === S.cur ? sharedOpen : undefined);
const isCur = chat => !!chat && chat.id === S.cur;
function newWS(kind) {
  const ws = { tab: kind === 'code' ? 'editor' : kind === 'paper' ? 'document' : 'slides', files: {}, order: [], active: null, term: [], tests: null,
    slides: [], slideIdx: 0, slidesTitle: '', doc: '', docWriting: false, sheet: null, sources: [], device: 'desktop', previewKey: 0, termBusy: false,
    drafts: {}, changed: [], pvErrors: [], template: null, checks: null, outFrom: null };
  if (kind === 'paper') ws.paper = true;
  return ws;
}
// Paper mode: an Agent chat whose workspace says paper (saved with the chat), listed with the other chats.
const isPaper = c => !!c && c.mode === 'agent' && !!(c.ws && c.ws.paper);
const chatKind = c => (isPaper(c) ? 'paper' : c.mode);
const modeOf = kind => (kind === 'paper' ? 'agent' : kind);
function createChat(mode) {
  const c = { id: uid(), title: 'New chat', mode: modeOf(mode), created: Date.now(), messages: [], ws: newWS(mode) };
  S.chats.unshift(c);
  return c;
}
let saveTimer = null;
function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 400); }
function saveState() {
  const chats = S.chats.map(c => { const o = Object.assign({}, c); delete o.running; o.ws = Object.assign({}, c.ws, { termBusy: false, drafts: {}, pvErrors: [] }); return o; });
  hooks.saveLocal({ v: 1, cur: S.cur, modelId: S.modelId, chats: chats });
  hooks.onChange(S);
  if (DK.enabled) DK.mirrorSoon(S.chats);
}

// ---------------------------------------------------------------- markdown
function inlineMd(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function codeCardHTML(lang, body, closed) {
  const name = !lang || /^html?$/i.test(lang) ? 'index.html' : 'snippet.' + lang.toLowerCase();
  const n = body ? body.split('\n').length : 0;
  return '<div class="codecard">' + ic('file') + '<div><div class="n">' + esc(name) + '</div><div class="d">' + n + ' lines' + (closed ? '' : ' · writing…') + '</div></div><button class="mini" data-act="open-editor">' + ic('code') + ' Open in editor</button></div>';
}
// A figure: an image line whose source is a picture data URL (Paper mode's charts). Never a web address.
const FIG_LINE = /^\s*!\[([^\]]*)\]\((data:image\/(?:svg\+xml|png|jpeg|webp);base64,[A-Za-z0-9+/=]+)\)\s*$/;
function md(src, opt) {
  opt = opt || {};
  const lines = String(src).replace(/\r/g, '').split('\n');
  let out = '', i = 0;
  const isBlock = l => FIG_LINE.test(l) || /^```/.test(l) || /^#{1,6}\s/.test(l) || /^\s*[-*+]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l) || /^\s*\|/.test(l) || /^\s*(---+|\*\*\*+)\s*$/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const lang = l.slice(3).trim(); const code = []; let closed = false; i++;
      while (i < lines.length) { if (/^```/.test(lines[i])) { closed = true; i++; break; } code.push(lines[i]); i++; }
      const body = code.join('\n').replace(CUR, '');
      out += opt.codeCard ? codeCardHTML(lang, body, closed) : '<pre class="mdpre"><code>' + esc(body) + '</code></pre>';
      continue;
    }
    const fig = FIG_LINE.exec(l);
    if (fig) { out += '<figure class="md-fig"><img src="' + fig[2] + '" alt="' + esc(fig[1]) + '"><figcaption>' + inlineMd(fig[1]) + '</figcaption></figure>'; i++; continue; }
    if (/^#{1,6}\s/.test(l)) { const n = Math.min(3, l.match(/^#+/)[0].length); out += '<h' + n + '>' + inlineMd(l.replace(/^#+\s*/, '')) + '</h' + n + '>'; i++; continue; }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) { out += '<hr>'; i++; continue; }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const row = s => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const head = row(l); i += 2; const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(row(lines[i])); i++; }
      out += '<table><thead><tr>' + head.map(h => '<th>' + inlineMd(h) + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map(r => '<tr>' + r.map(c => '<td>' + inlineMd(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }
    if (/^\s*[-*+]\s+/.test(l)) {
      out += '<ul>';
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { out += '<li>' + inlineMd(lines[i].replace(/^\s*[-*+]\s+/, '')) + '</li>'; i++; }
      out += '</ul>'; continue;
    }
    if (/^\s*\d+[.)]\s+/.test(l)) {
      out += '<ol>';
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { out += '<li>' + inlineMd(lines[i].replace(/^\s*\d+[.)]\s+/, '')) + '</li>'; i++; }
      out += '</ol>'; continue;
    }
    if (!l.trim()) { i++; continue; }
    const para = [l]; i++;
    while (i < lines.length && lines[i].trim() && !isBlock(lines[i])) { para.push(lines[i]); i++; }
    out += '<p>' + inlineMd(para.join(' ')) + '</p>';
  }
  return out;
}
const withCursor = html => html.replace(CUR, '<span class="cursor"></span>');

// ---------------------------------------------------------------- syntax highlighting
// ---------------------------------------------------------------- slides
// The Forge deck theme (engine/deck.js). Sizes are in slide widths (cqw): 1 inch of the
// 13.33 x 7.5 in PowerPoint slide is 7.5cqw, so the Slides tab, the PDF and the .pptx match.
const SLIDE_CSS = `
.slide{position:absolute;inset:0;overflow:hidden;background:#fff;color:#1C1917;font-family:"Segoe UI",system-ui,-apple-system,sans-serif;text-align:left}
.slide *{box-sizing:border-box}
.slide li strong::after{content:":"}
.slide .deco{position:absolute;left:85.5cqw;top:-11.25cqw;width:25.5cqw;height:25.5cqw;border-radius:50%;background:#FCEEE7}
.slide .k{position:absolute;left:5.625cqw;top:4.35cqw;display:flex;align-items:center;gap:1cqw;font-size:1.15cqw;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#E8552A;white-space:nowrap}
.slide .k i{display:block;width:3cqw;height:.3cqw;background:#E8552A}
.slide h2{position:absolute;left:5.625cqw;right:10cqw;top:6.6cqw;margin:0;font:400 3.33cqw/1.12 Georgia,"Times New Roman",serif;letter-spacing:-.01em;color:inherit}
.slide .body{position:absolute;left:5.625cqw;right:5.625cqw;top:16.5cqw;bottom:7.5cqw}
.slide .foot{position:absolute;left:5.625cqw;right:5.625cqw;top:51.4cqw;padding-top:.9cqw;border-top:.08cqw solid #E7E2DA;display:flex;justify-content:space-between;gap:2cqw;font-size:.94cqw;color:#78716C;letter-spacing:.02em}
.slide .foot span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.slide strong{font-weight:650;color:#1C1917}
/* list */
.slide .lead{margin:0 0 1.6cqw;font-size:1.77cqw;line-height:1.45;color:#78716C;max-width:80cqw}
.slide ul{list-style:none;margin:0;padding:0;font-size:2.08cqw;line-height:1.38;color:#44403C}
.slide.d1 ul{font-size:1.875cqw}.slide.d2 ul{font-size:1.67cqw}
.slide li{position:relative;padding-left:2.2cqw;margin:0 0 .62em}
.slide li::before{content:"";position:absolute;left:0;top:.5em;width:.55em;height:.55em;background:#E8552A}
.slide ul.two{columns:2;column-gap:4.5cqw}.slide ul.two li{break-inside:avoid}
/* cards */
.slide .cards{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:2.25cqw;height:24.75cqw}
.slide .cards.q{grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;height:31.5cqw}
.slide .card{position:relative;background:#FAF7F2;border-top:.375cqw solid #E8552A;padding:2.25cqw;overflow:hidden;display:flex;flex-direction:column}
.slide .card p{margin-top:auto!important}
.slide .card em{display:block;font:400 2.7cqw/1 Georgia,"Times New Roman",serif;font-style:normal;color:#E8552A;margin-bottom:2.3cqw}
.slide .card p{margin:0;font-size:1.56cqw;line-height:1.42;color:#44403C}
.slide .card strong{display:block;font-size:1.67cqw;margin-bottom:.5cqw}
.slide .cards.q .card{display:grid;grid-template-columns:5.2cqw 1fr;align-items:start;padding:2cqw 2.25cqw}
.slide .cards.q .card p{margin-top:0!important}
.slide .cards.q .card em{margin:0;font-size:2.5cqw}
.slide .cards.q .card p{font-size:1.46cqw}
/* figures */
.slide .figs{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:2.25cqw;margin-top:1.5cqw}
.slide .fig{background:#FAF7F2;padding:2.4cqw 2.25cqw 2.6cqw;height:var(--h,19.5cqw);border-left:.3cqw solid #E8552A;display:flex;flex-direction:column}
.slide .fig span{margin-top:auto}
.slide .fig b{display:block;font:400 4.58cqw/1 Georgia,"Times New Roman",serif;color:#E8552A;margin-bottom:2cqw;white-space:nowrap}
.slide .figs.n4 .fig b{font-size:3.75cqw}
.slide .fig span{display:block;font-size:1.56cqw;line-height:1.4;color:#44403C}
.slide .snote{position:absolute;left:0;right:0;top:25cqw;font-size:1.25cqw;color:#78716C}
/* chart */
.slide .bars{display:flex;align-items:flex-end;gap:2.2cqw;height:var(--bh,24cqw);margin-top:3.5cqw;border-bottom:.1cqw solid #E7E2DA}
.slide .bar{flex:1;background:#E8552A;position:relative;transform-origin:bottom;animation:barGrow .6s ease-out both}
.slide .bar span{position:absolute;top:-2.6cqw;left:0;right:0;text-align:center;font-size:1.46cqw;color:#1C1917;font-weight:650}
.slide .bar em{position:absolute;bottom:-2.7cqw;left:0;right:0;text-align:center;font-size:1.35cqw;color:#78716C;font-style:normal}

/* dark: the title slide and a closing slide */
.slide.dark{background:#171311;color:#F5F0EA}
.slide.dark .deco{background:#E8552A;opacity:.2}
.slide.dark .c1,.slide.dark .c2{position:absolute;border-radius:50%}
.slide.dark .c1{left:60cqw;top:-16.5cqw;width:54cqw;height:54cqw;background:#E8552A;opacity:.2}
.slide.dark .c2{left:79.5cqw;top:25.5cqw;width:33cqw;height:33cqw;background:#F59E0B;opacity:.16}
.slide.dark .k{color:#F59E0B}.slide.dark .k i{background:#F59E0B}
.slide.dark .foot{color:#B8AEA4;border-top-color:#3A322D}
.slide.dark strong{color:#F5F0EA}
.slide.dark ul,.slide.dark .card p,.slide.dark .fig span{color:#D9D1C8}
.slide.dark .lead{color:#B8AEA4}
.slide.dark .card,.slide.dark .fig{background:#231D1A}
.slide.title .tbar{position:absolute;left:5.625cqw;top:18.4cqw;width:4.5cqw;height:.45cqw;background:#E8552A}
.slide.title .k{top:19.9cqw}.slide.title .k i{display:none}
.slide.title h2{top:22.5cqw;right:auto;width:64.5cqw;font-size:4.8cqw;line-height:1.08;color:#fff}
.slide.title p{position:absolute;left:5.625cqw;width:60cqw;margin:0;font-size:1.875cqw;line-height:1.45;color:#B8AEA4}
.slide .lead1{position:absolute;left:5.625cqw;width:80cqw;margin:0;font-size:1.56cqw;line-height:1.42;color:#78716C}
.slide.dark .lead1{color:#B8AEA4}
.slide.dm ul{font-size:2.29cqw}.slide.dm li{margin-bottom:.85em}
/* agenda */
.slide ol.agenda{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr;grid-auto-rows:var(--rh)}
.slide ol.agenda.two{grid-template-columns:1fr 1fr;column-gap:4.5cqw;grid-auto-flow:column;grid-template-rows:repeat(var(--rows),var(--rh))}
.slide ol.agenda li{display:flex;align-items:flex-start;gap:2cqw;border-top:.1cqw solid #E7E2DA;padding:1.3cqw 0 0;margin:0}
.slide ol.agenda li::before{display:none}
.slide ol.agenda em{font:400 2.3cqw/1 Georgia,"Times New Roman",serif;font-style:normal;color:#E8552A;min-width:3.5cqw}
.slide ol.agenda span{font-size:1.88cqw;line-height:1.35;color:#1C1917}
/* roadmap */
.slide .tl{position:relative;display:grid;grid-template-columns:repeat(var(--n),1fr);height:100%}
.slide .tl-line{position:absolute;left:0;right:0;top:8.9cqw;height:.22cqw;background:#E7E2DA}
.slide .tl-p{position:relative;text-align:center;padding:3cqw .75cqw 0}
.slide .tl-p b{display:block;font:400 2.1cqw/1.1 Georgia,"Times New Roman",serif;color:#1C1917;height:4.4cqw}
.slide .tl-p .dot{position:absolute;left:50%;top:8.2cqw;width:1.6cqw;height:1.6cqw;margin-left:-.8cqw;border-radius:50%;background:#E8552A;box-shadow:0 0 0 .5cqw #fff}
.slide .tl-p span{position:absolute;left:.75cqw;right:.75cqw;top:12.6cqw;height:var(--ch);display:flex;align-items:center;justify-content:center;padding:1.5cqw;background:#FAF7F2;border-top:.3cqw solid #E8552A;font-size:1.56cqw;line-height:1.4;color:#44403C}
/* list with a key figure */
.slide .sl{position:absolute;left:0;top:0;width:51cqw}
.slide .panel{position:absolute;left:55.5cqw;right:0;top:0;background:#171311;border-top:.375cqw solid #E8552A;padding:3cqw;overflow:hidden}
.slide .panel small{display:block;font-size:1.04cqw;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#F59E0B;margin-bottom:2.2cqw}
.slide .panel b{display:block;font:400 5.6cqw/1 Georgia,"Times New Roman",serif;color:#E8552A;margin-bottom:2cqw;white-space:nowrap}
.slide .panel span{display:block;font-size:1.67cqw;line-height:1.4;color:#D9D1C8}
@keyframes barGrow{from{transform:scaleY(0)}}
`;
// Lines a title takes at a size (letters per line measured for Georgia), for placing what follows.
const titleLines = (t, perLine) => Math.max(1, Math.min(3, Math.ceil(plainText(t).length / perLine)));
function pointHTML(b) {
  const l = labelOf(b);
  return l.label ? '<strong>' + esc(l.label) + '</strong> ' + esc(l.text) : inlineMd(b);
}
function slideHTML(s, i, n) {
  const lay = layoutAt(s, i, n), dark = isDark(s, i, n), k = kickerOf(s, i), hb = headBox(s), room = 48.75 - hb.bodyTop;
  const foot = '<div class="foot"><span>' + esc(plainText(s.footer || 'Sample data · made with Forge')) + '</span><span>' + (i + 1) + ' / ' + n + '</span></div>';
  const kick = k ? '<div class="k"><i></i>' + esc(k) + '</div>' : '';
  const shapes = dark ? '<i class="c1"></i><i class="c2"></i>' : '<i class="deco"></i>';
  if (lay === 'title' || lay === 'closing') {
    const top = 22.5 + titleLines(s.title, 26) * 5.2 + 1.6;
    const sub = lay === 'closing' ? closingLines(s).map(esc).join('<br>') : esc(plainText(s.sub || ''));
    return '<div class="slide title dark">' + shapes + '<div class="tbar"></div>' + kick + '<h2>' + esc(plainText(s.title)) + '</h2>' +
      (sub ? '<p style="top:' + top.toFixed(2) + 'cqw">' + sub + '</p>' : '') + foot + '</div>';
  }
  let body = '';
  if (lay === 'chart') {
    const max = Math.max.apply(null, s.bars.map(b => b[1])), bh = Math.max(12, room - 10);
    body = '<div class="bars" style="--bh:' + bh.toFixed(2) + 'cqw">' + s.bars.map((b, j) => '<div class="bar" style="height:' + (b[1] / max * 100).toFixed(1) + '%;animation-delay:' + (j * 60) + 'ms"><span>' + esc(fmtBar(b[1])) + '</span><em>' + esc(b[0]) + '</em></div>').join('') + '</div>' +
      (s.note ? '<div class="snote" style="top:' + (bh + 7.2).toFixed(2) + 'cqw">' + esc(plainText(s.note)) + '</div>' : '');
  } else if (lay === 'agenda') {
    const b = s.bullets, two = b.length > 3, rows = two ? Math.ceil(b.length / 2) : b.length, rh = Math.min(11, room / rows);
    body = '<ol class="agenda' + (two ? ' two' : '') + '" style="--rows:' + rows + ';--rh:' + rh.toFixed(2) + 'cqw">' + b.map((x, j) => '<li><em>' + String(j + 1).padStart(2, '0') + '</em><span>' + esc(plainText(x)) + '</span></li>').join('') + '</ol>';
  } else if (lay === 'timeline') {
    const pts = s.bullets.map(whenOf);
    body = '<div class="tl" style="--n:' + pts.length + ';--ch:' + tlCard(room).toFixed(2) + 'cqw"><i class="tl-line"></i>' + pts.map(p => '<div class="tl-p"><b>' + esc(p.when) + '</b><i class="dot"></i><span>' + esc(p.text) + '</span></div>').join('') + '</div>';
  } else if (lay === 'split') {
    const kf = keyFigure(s), fs = splitFont(s);
    body = '<ul class="sl" style="font-size:' + fs + 'cqw">' + s.bullets.map(b => '<li>' + pointHTML(b) + '</li>').join('') + '</ul>' +
      '<div class="panel" style="height:' + (room - 1).toFixed(2) + 'cqw"><small>' + esc(kf.label) + '</small><b>' + esc(kf.big) + '</b><span>' + esc(kf.text) + '</span></div>';
  } else if (lay === 'figures') {
    const f = figuresOf(s), fh = figBox(f, room).h;
    body = '<div class="figs n' + f.length + '" style="--n:' + f.length + ';--h:' + fh + 'cqw">' + f.map(x => '<div class="fig"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>').join('') + '</div>' +
      (s.note ? '<div class="snote" style="top:' + (fh + 3.5).toFixed(2) + 'cqw">' + esc(plainText(s.note)) + '</div>' : '');
  } else if (lay === 'cards') {
    const b = s.bullets, cb = cardBox(s, room);
    body = '<div class="cards' + (cb.q ? ' q' : '') + '" style="--n:' + b.length + ';height:' + (cb.q ? cb.h * 2 + 2.25 : cb.h).toFixed(2) + 'cqw">' + b.map((x, j) => '<div class="card"><em>' + String(j + 1).padStart(2, '0') + '</em><p>' + pointHTML(x) + '</p></div>').join('') + '</div>';
  } else {
    body = (s.paras || []).map(p => '<p class="lead">' + inlineMd(p) + '</p>').join('') +
      (s.bullets && s.bullets.length ? '<ul' + (twoCols(s) ? ' class="two"' : '') + '>' + s.bullets.map(b => '<li>' + pointHTML(b) + '</li>').join('') + '</ul>' : '');
  }
  const d = lay === 'list' ? density(s) : 0;
  const lead = hb.lead ? '<p class="lead1" style="top:' + hb.leadTop.toFixed(2) + 'cqw">' + esc(hb.lead) + '</p>' : '';
  return '<div class="slide L-' + lay + (dark ? ' dark' : '') + (d > 0 ? ' d' + d : d < 0 ? ' dm' : '') + '">' + shapes + kick + '<h2>' + esc(plainText(s.title)) + '</h2>' + lead +
    '<div class="body" style="top:' + hb.bodyTop.toFixed(2) + 'cqw">' + body + '</div>' + foot + '</div>';
}
// Text size of the list beside a key figure, from how much there is (in slide widths).
const tlCard = room => Math.max(6, Math.min(12, room - 14));
function splitFont(s) { const n = s.bullets.reduce((a, b) => a + plainText(b).length, 0); return n > 480 ? 1.46 : n > 340 ? 1.56 : 1.77; }
const fmtBar = v => (Number.isInteger(v) ? v.toLocaleString('en') : Number(v).toLocaleString('en', { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
function slidesDocument(slides, title) {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' +
    'body{margin:0;background:#e9e9ef;padding:24px;font-family:system-ui,sans-serif}' +
    '.stage{max-width:960px;margin:0 auto 24px;aspect-ratio:16/9;background:#fff;border-radius:10px;position:relative;overflow:hidden;container-type:inline-size;box-shadow:0 4px 20px rgba(0,0,0,.08)}' +
    SLIDE_CSS + '@page{size:13.333in 7.5in;margin:0}@media print{html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{padding:0;margin:0;background:#fff}' +
    '.stage{width:13.333in;height:7.5in;max-width:none;aspect-ratio:auto;box-shadow:none;border-radius:0;margin:0;break-after:page;break-inside:avoid}.stage:last-child{break-after:auto}.slide .bar{animation:none}}</style></head><body>' +
    slides.map((s, i) => '<div class="stage">' + slideHTML(s, i, slides.length) + '</div>').join('') + '</body></html>';
}

// ---------------------------------------------------------------- sample chats (played back without AI)
const SUGS = {
  code: [
    { i: 'list', t: 'Build a to-do app with filters' },
    { i: 'code', t: 'Make a calculator that works with the keyboard' },
    { i: 'globe', t: 'Create a landing page for a coffee shop' }
  ],
  agent: [
    { i: 'slides', t: 'Make a pitch deck on the EV market in India' },
    { i: 'doc', t: 'Write a research report on remote work trends' },
    { i: 'table', t: 'Create a monthly budget spreadsheet' },
    { i: 'globe', t: 'Find cinemas near T Nagar, Chennai and get 2 tickets ready for Saturday' }
  ],
  paper: [
    { i: 'book', t: 'A survey of retrieval-augmented generation for small language models' },
    { i: 'doc', t: 'A position paper on how to evaluate AI coding agents' },
    { i: 'chart', t: 'A short paper on federated learning for hospitals, with an evaluation plan' }
  ]
};

const CODE_SC = {
  todo: {
    title: 'To-do app', match: /to-?do|tasks?\b|checklist/i, plan: 'plan: 3 files · vanilla HTML, CSS and JavaScript',
    tests: ['renders the starting tasks', 'adds a new task', 'marks a task as done', 'filters active and done tasks', 'deletes a task'],
    summary: L(
      'I built a **to-do app** and it\'s running in the Preview tab now.', '',
      '**What it does**',
      '- Add a task with the box at the top (press Enter or click **Add**)',
      '- Tick a task to mark it done, or click ✕ to delete it',
      '- Filter by **All**, **Active** or **Done**, and clear finished tasks',
      '- Shows how many tasks are left', '',
      '**Files:** `frontend/index.html`, `frontend/style.css`, `frontend/app.js`', '',
      '**Try it:** the preview is a real, working app. You can change the code in the Code tab and press **Run**.')
  },
  calc: {
    title: 'Calculator', match: /calc|arithmetic|math/i, plan: 'plan: 3 files · keypad layout, keyboard support',
    tests: ['adds and subtracts', 'multiplies and divides', 'handles percentages', 'ignores repeated operators', 'supports the keyboard'],
    summary: L(
      'I built a **calculator** and it\'s running in the Preview tab.', '',
      '**What it does**',
      '- Add, subtract, multiply and divide, plus **%**',
      '- Shows the last calculation above the result',
      '- **⌫** deletes the last digit and **C** clears everything',
      '- Works with your keyboard too: numbers, + − * /, Enter and Backspace', '',
      '**Files:** `frontend/index.html`, `frontend/style.css`, `frontend/app.js`', '',
      '**Try it:** click inside the preview and type `12*3` then Enter.')
  },
  landing: {
    title: 'Coffee shop landing page', match: /landing|coffee|caf[eé]|website|homepage|shop|restaurant|bakery|portfolio|business/i, plan: 'plan: 3 files · hero, menu, booking form',
    tests: ['renders 4 menu items', 'adds items to the cart', 'checks the booking form', 'scrolls to each section'],
    summary: L(
      'I built a **landing page for a coffee shop** called Ember Coffee. It\'s live in the Preview tab.', '',
      '**What\'s on the page**',
      '- A hero section with a call to action',
      '- Today\'s menu with **Add** buttons and a working cart counter',
      '- A table booking form that checks for a name and confirms the time',
      '- Smooth scrolling from the top menu links', '',
      '**Files:** `frontend/index.html`, `frontend/style.css`, `frontend/app.js`', '',
      '**Try it:** add a few items, then click **Cart**. Switch the preview to the phone view to check the mobile layout.')
  }
};

const DECK = {
  title: 'The EV opportunity in India',
  sources: [
    { t: 'India EV market outlook (sample)', d: 'market-research.example', s: 'Sales forecasts for electric two-wheelers, three-wheelers and cars to 2030.' },
    { t: 'EV sales tracker, 2022 to 2026 (sample)', d: 'ev-data.example', s: 'Monthly registrations of electric vehicles by segment and state.' },
    { t: 'Battery price trends (sample)', d: 'energy-review.example', s: 'How lithium-ion battery pack prices have changed over the last decade.' },
    { t: 'National EV incentive schemes (sample)', d: 'policy-portal.example', s: 'Summary of purchase subsidies and tax benefits for EV buyers.' },
    { t: 'Public charging network report (sample)', d: 'infra-watch.example', s: 'Number and spread of public chargers across major cities.' },
    { t: 'Battery swapping pilots (sample)', d: 'mobility-news.example', s: 'Early results from swap-station pilots for delivery riders.' }
  ],
  slides: [
    { type: 'title', kicker: 'Investor pitch · sample deck', title: 'The EV opportunity in India', sub: 'Market overview, growth drivers and where we fit' },
    { type: 'bullets', kicker: '01 · Opportunity', title: 'Why now', bullets: ['Fuel prices and city pollution push buyers toward electric', 'Two-wheelers and three-wheelers are electrifying fastest', 'Government incentives lower the upfront price', 'Battery costs keep falling every year'] },
    { type: 'chart', kicker: '02 · Market size', title: 'EV sales are growing fast', note: 'Annual EV sales in millions of units. Illustrative figures for this demo.', bars: [['2022', 1.0], ['2023', 1.5], ['2024', 2.0], ['2025', 2.6], ['2026', 3.4], ['2028', 5.5], ['2030', 8.5]] },
    { type: 'stats', kicker: '03 · Segments', title: 'Where the volume is', stats: [['~60%', 'Two-wheelers'], ['~30%', 'Three-wheelers'], ['~10%', 'Cars and buses']], note: 'Share of EV unit sales. Illustrative figures for this demo.' },
    { type: 'bullets', kicker: '04 · Drivers', title: 'What is driving growth', bullets: ['Lower running cost per kilometre than petrol', 'Delivery and ride-hailing fleets switching to electric', 'More models at lower price points', 'State-level road tax and registration waivers'] },
    { type: 'bullets', kicker: '05 · Challenges', title: 'What still holds it back', bullets: ['Too few public chargers outside big cities', 'Higher upfront price than petrol models', 'Battery supply depends on imports', 'Buyers worry about battery life and resale value'] },
    { type: 'bullets', kicker: '06 · Our solution', title: 'Battery swapping for two-wheelers', bullets: ['Swap a battery in under two minutes', 'Stations at fuel pumps, markets and metro stops', 'Pay per swap, with no battery to buy', 'Start in three cities, then expand'] },
    { type: 'title', kicker: '07 · The ask', title: 'Raising a seed round', sub: 'To build the first 150 swap stations · founders@example.com' }
  ],
  notes: L(
    '# EV market in India: deck outline', '',
    '*Speaker notes for the sample deck. All figures are illustrative.*', '',
    '## 1. Title', 'Introduce the team and say what you want from the meeting.', '',
    '## 2. Why now', 'Explain the four forces making EVs attractive right now.', '',
    '## 3. Market size', 'Walk through the chart. Stress the speed of growth, not the exact numbers.', '',
    '## 4. Segments', 'Two-wheelers and three-wheelers are the biggest opportunity.', '',
    '## 5. Drivers and 6. Challenges', 'Be honest about charging gaps. They are why our product exists.', '',
    '## 7. Our solution', 'Battery swapping removes charging time and the upfront battery cost.', '',
    '## 8. The ask', 'Say how much you are raising and what it pays for.'),
  summary: L(
    'Your **8-slide pitch deck** on the EV market in India is ready in the Slides tab.', '',
    '**What\'s inside**',
    '1. Title slide', '2. Why now', '3. Market size chart (2022 to 2030)', '4. Segments: two-wheelers, three-wheelers, cars', '5. Growth drivers', '6. Challenges', '7. Your solution: battery swapping', '8. The ask', '',
    'I used **6 sources** (see the Sources tab) and put speaker notes in the Document tab. The numbers are **sample data** for this demo, so check them before you use the deck.', '',
    'Use the arrows to flip through, **Present** to show it full screen, **PowerPoint** to download it as a .pptx file, or **HTML** for a page you can print to PDF.')
};

const REPORT = {
  sources: [
    { t: 'Hybrid work survey 2026 (sample)', d: 'workplace-study.example', s: 'Survey of office workers on how many days they work from home.' },
    { t: 'Remote hiring trends (sample)', d: 'jobs-data.example', s: 'Share of job ads that offer remote or hybrid work.' },
    { t: 'Office use and real estate (sample)', d: 'property-insights.example', s: 'How companies are resizing and redesigning offices.' },
    { t: 'Productivity and async work (sample)', d: 'research-journal.example', s: 'Study comparing meeting-heavy and async-first teams.' },
    { t: 'Employee wellbeing report (sample)', d: 'people-analytics.example', s: 'Commute time, flexibility and burnout across work styles.' }
  ],
  doc: L(
    '# Remote work trends: 2026 brief', '',
    '*Sample report played back without AI. Figures are illustrative.*', '',
    '## Summary',
    'Hybrid work has become the default for office jobs. Most companies now ask people to come in two or three days a week, while fully remote roles are fewer but still common in tech, design and customer support.', '',
    '## Key findings',
    '- **Hybrid is the norm.** About half of office workers split their week between home and the office.',
    '- **Fully remote is shrinking slowly.** Remote-only job ads have dropped, but they still get the most applicants.',
    '- **Offices are being redesigned** for meetings and teamwork instead of rows of desks.',
    '- **Async tools matter more than video calls.** Teams that write things down report fewer meetings and less burnout.', '',
    '## Work arrangements at a glance',
    '| Arrangement | Share of office workers | Trend |',
    '|---|---|---|',
    '| Hybrid | 50% | Growing |',
    '| Fully on-site | 32% | Stable |',
    '| Fully remote | 18% | Shrinking slowly |', '',
    '## What employees want',
    'Flexibility now ranks next to pay when people choose a job. Most say they would accept a small pay cut to keep two or more home days. The biggest complaints about the office are the commute and coming in only to sit on video calls.', '',
    '## Recommendations',
    '1. Pick shared **anchor days** so teams are in the office together.',
    '2. Use office days for planning, workshops and onboarding, not solo work.',
    '3. Write decisions down so people who are remote stay in the loop.',
    '4. Measure results, not hours online.'),
  summary: L(
    'Your **research report on remote work trends** is ready in the Document tab.', '',
    '**Highlights**',
    '- Hybrid work is now the default, at about half of office workers',
    '- Fully remote roles are shrinking slowly but stay popular with applicants',
    '- Offices are being redesigned around meetings and teamwork',
    '- Four practical recommendations for teams', '',
    'I read **5 sources** (Sources tab). The figures are **sample data** for this demo.', '',
    'You can copy the report or download it as Markdown or a Word file.')
};

const BUDGET = {
  title: 'Monthly budget',
  baseCols: [{ name: 'Category', type: 'text' }, { name: 'Budget', type: 'num', fmt: 'money' }, { name: 'Actual', type: 'num', fmt: 'money' }],
  calcCols: [{ name: 'Left', type: 'calc', f: 'left', fmt: 'money' }, { name: 'Status', type: 'calc', f: 'status' }],
  rows: [['Rent', 1200, 1200], ['Groceries', 400, 452], ['Transport', 150, 128], ['Utilities', 180, 171], ['Phone and internet', 60, 60], ['Dining out', 200, 265], ['Entertainment', 120, 90], ['Savings', 500, 500]],
  notes: L(
    '# Budget notes', '',
    '*Sample played back without AI, with made-up numbers.*', '',
    '## Where the money went',
    'You spent **$2,866** against a budget of **$2,810**, so you were **$56 over**.', '',
    '## Over budget',
    '- **Dining out:** $65 over',
    '- **Groceries:** $52 over', '',
    '## Ideas for next month',
    '- Plan meals for the week and shop once',
    '- Set a weekly limit for eating out',
    '- Move the $61 you saved on transport, utilities and entertainment into savings'),
  summary: L(
    'Your **monthly budget spreadsheet** is ready in the Sheet tab.', '',
    '- **8 categories** with budget and actual amounts',
    '- Formulas for **what\'s left** and an **over or on track** status',
    '- A chart comparing actual spending with the budget', '',
    'With the sample numbers you spent **$2,866** against a budget of **$2,810**, so you\'re **$56 over**, mostly from **Dining out** (+$65) and **Groceries** (+$52).', '',
    '**Edit any number** in the Budget or Actual columns and the totals, status and chart update right away. Use **Excel** to download it with the formulas and chart, or **CSV** for Google Sheets.')
};

// A sample app's files, in frontend/ like every project Forge builds.
function sample(name) {
  const out = {};
  SAMPLES.filter(x => x.s === name).forEach(x => { out['frontend/' + x.f] = x.v; });
  return out;
}
const pickCode = t => ['calc', 'landing', 'todo'].find(k => CODE_SC[k].match.test(t)) || null;
function pickAgent(t) {
  if (/slide|deck|pitch|presentation|ppt/i.test(t)) return 'deck';
  if (/budget|spreadsheet|sheet|excel|expense|finance|tracker|table/i.test(t)) return 'budget';
  if (/report|research|doc|brief|article|essay|summary|write|analysis|trend/i.test(t)) return 'report';
  return null;
}
// ---------------------------------------------------------------- run context
class Ctx {
  constructor(chat, msg, model, instant) {
    this.chat = chat; this.msg = msg; this.model = model; this.speed = model.speed || 1;
    this.instant = !!instant; this.cancelled = false; this.pending = new Set();
    this.ac = new AbortController(); this.stopReason = null;
  }
  wait(ms) {
    if (this.cancelled) return Promise.reject(CANCEL);
    if (this.instant) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const p = { reject: reject };
      p.t = setTimeout(() => { this.pending.delete(p); resolve(); }, Math.max(0, ms / this.speed));
      this.pending.add(p);
    });
  }
  check() { if (this.cancelled) throw CANCEL; }
  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    try { this.ac.abort(); } catch (e) { /* ignore */ }
    this.pending.forEach(p => { clearTimeout(p.t); p.reject(CANCEL); });
    this.pending.clear();
  }
}

function addStep(ctx, s) { const st = Object.assign({ status: 'running' }, s); ctx.msg.steps.push(st); renderMsg(ctx.chat, ctx.msg); return st; }
function endStep(ctx, st, status) { st.status = status || 'done'; renderMsg(ctx.chat, ctx.msg); }
async function step(ctx, s, ms, fn) {
  ctx.check();
  const st = addStep(ctx, s);
  if (fn) await fn(st);
  await ctx.wait(ms || 0);
  endStep(ctx, st);
  return st;
}
async function streamText(ctx, text) {
  const m = ctx.msg; ctx.check();
  if (ctx.instant) { m.text = text; return; }
  m.streaming = true; m.text = '';
  const parts = text.split(/(\s+)/);
  for (let i = 0; i < parts.length; i += 4) {
    m.text += parts.slice(i, i + 4).join('');
    renderMsg(ctx.chat, m);
    await ctx.wait(26);
  }
  m.text = text; m.streaming = false; renderMsg(ctx.chat, m);
}
async function typeFile(ctx, name, content) {
  const ws = ctx.chat.ws;
  if (!ws.order.includes(name)) ws.order.push(name);
  ws.active = name; ws.files[name] = '';
  setTab(ctx.chat, 'editor');
  if (ctx.instant) { ws.files[name] = content; return; }
  const chunk = Math.max(4, Math.ceil(content.length / 80));
  for (let i = chunk; i < content.length; i += chunk) {
    ws.files[name] = content.slice(0, i);
    liveEditor(ctx.chat);
    await ctx.wait(18);
  }
  ws.files[name] = content; liveEditor(ctx.chat); scheduleSave();
}
async function addSources(ctx, list) {
  const ws = ctx.chat.ws;
  for (const s of list) { ws.sources.push(s); refresh(ctx.chat, 'sources'); await ctx.wait(320); }
}
// ---------------------------------------------------------------- sample playback
async function runSim(ctx, text) {
  await step(ctx, { label: 'Understanding your request', detail: 'Sample · played back without AI' }, 700);
  if (ctx.chat.mode === 'code') return runCodeScenario(ctx, pickCode(text) || 'todo');
  const key = pickAgent(text) || 'report';
  if (key === 'deck') return runDeck(ctx);
  if (key === 'budget') return runBudget(ctx);
  return runReport(ctx);
}

async function runCodeScenario(ctx, key) {
  const sc = CODE_SC[key], chat = ctx.chat, ws = chat.ws, files = sample(key);
  ws.files = {}; ws.order = []; ws.active = null; ws.template = 'static';
  await step(ctx, { label: 'Planning the ' + sc.title.toLowerCase(), detail: sc.plan }, 900);
  for (const name of Object.keys(files)) {
    const n = files[name].split('\n').length;
    await step(ctx, { label: 'Writing ' + name, detail: n + ' lines' }, 150, () => typeFile(ctx, name, files[name]));
  }
  await step(ctx, { label: 'Opening the preview', detail: 'frontend/index.html' }, 200, () => { ws.previewKey++; setTab(chat, 'preview'); });
  await streamText(ctx, sc.summary);
}

async function runDeck(ctx) {
  const chat = ctx.chat, ws = chat.ws;
  ws.sources = []; ws.slides = [];
  await step(ctx, { label: 'Planning the deck', detail: 'plan: 8 slides · investor audience' }, 900);
  await step(ctx, { label: 'Searching the web', detail: 'web_search("India EV market size forecast")' }, 0, async () => { setTab(chat, 'sources'); await addSources(ctx, DECK.sources.slice(0, 3)); });
  await step(ctx, { label: 'Searching the web', detail: 'web_search("India EV policy and charging network")' }, 0, () => addSources(ctx, DECK.sources.slice(3)));
  await step(ctx, { label: 'Reading 6 pages', detail: 'read_page × 6 · pulling out figures' }, 1400);
  await step(ctx, { label: 'Writing the outline and speaker notes', detail: 'write_doc("Deck outline")' }, 700, () => { ws.doc = DECK.notes; });
  await step(ctx, { label: 'Building the market size chart', detail: 'create_chart("bar", 2022–2030)' }, 800);
  ws.slidesTitle = DECK.title; ws.slideIdx = 0;
  await step(ctx, { label: 'Designing slides', detail: '0 of ' + DECK.slides.length }, 0, async st => {
    setTab(chat, 'slides');
    for (let k = 0; k < DECK.slides.length; k++) {
      ws.slides.push(DECK.slides[k]); ws.slideIdx = k;
      st.detail = 'create_slide(' + (k + 1) + ') · ' + (k + 1) + ' of ' + DECK.slides.length;
      renderMsg(chat, ctx.msg); refresh(chat, 'slides');
      await ctx.wait(450);
    }
    ws.slideIdx = 0; refresh(chat, 'slides');
  });
  await streamText(ctx, DECK.summary);
}

async function runReport(ctx) {
  const chat = ctx.chat, ws = chat.ws;
  ws.sources = [];
  await step(ctx, { label: 'Planning the report', detail: 'plan: summary, findings, table, recommendations' }, 900);
  await step(ctx, { label: 'Searching the web', detail: 'web_search("hybrid work statistics 2026")' }, 0, async () => { setTab(chat, 'sources'); await addSources(ctx, REPORT.sources.slice(0, 3)); });
  await step(ctx, { label: 'Searching the web', detail: 'web_search("async work productivity study")' }, 0, () => addSources(ctx, REPORT.sources.slice(3)));
  await step(ctx, { label: 'Reading 5 pages', detail: 'read_page × 5 · comparing findings' }, 1300);
  await step(ctx, { label: 'Writing the report', detail: 'write_doc("Remote work trends")' }, 200, async () => {
    setTab(chat, 'document'); ws.doc = ''; ws.docWriting = true;
    const words = REPORT.doc.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 10) {
      ws.doc += words.slice(i, i + 10).join('');
      refresh(chat, 'document');
      await ctx.wait(32);
    }
    ws.doc = REPORT.doc; ws.docWriting = false; refresh(chat, 'document');
  });
  await streamText(ctx, REPORT.summary);
}

async function runBudget(ctx) {
  const chat = ctx.chat, ws = chat.ws;
  await step(ctx, { label: 'Planning the spreadsheet', detail: 'plan: categories, budget vs actual, formulas, chart' }, 800);
  await step(ctx, { label: 'Creating the sheet', detail: 'create_sheet("' + BUDGET.title + '")' }, 400, () => {
    ws.sheet = { title: BUDGET.title, cols: BUDGET.baseCols.slice(), rows: [], chart: { label: 0, value: 2, ref: 1 } };
    setTab(chat, 'sheet');
  });
  await step(ctx, { label: 'Adding 8 categories', detail: 'write_rows(A2:C9)' }, 100, async st => {
    for (let k = 0; k < BUDGET.rows.length; k++) {
      ws.sheet.rows.push(BUDGET.rows[k].slice()); st.detail = 'write_rows · ' + (k + 1) + ' of ' + BUDGET.rows.length;
      renderMsg(chat, ctx.msg); refresh(chat, 'sheet'); await ctx.wait(230);
    }
  });
  await step(ctx, { label: 'Adding formulas', detail: 'D = Budget − Actual · E = status' }, 600, () => { ws.sheet.cols = BUDGET.baseCols.concat(BUDGET.calcCols); refresh(chat, 'sheet'); });
  await step(ctx, { label: 'Building the chart and notes', detail: 'create_chart("bar") · write_doc("Budget notes")' }, 700, () => { ws.doc = BUDGET.notes; });
  await streamText(ctx, BUDGET.summary);
}

// ---------------------------------------------------------------- live AI (optional API keys)
const SYS_AGENT = L(
  'You are Forge, a general AI agent. You produce finished deliverables in Markdown.',
  '- For slides, a deck or a presentation: write 10 slides unless the user asks for another number. Start each slide with "## " and its title, and put a line containing only --- between slides. Write nothing before the first slide. Make every slide full and specific, with real names, figures and examples, never placeholder text:',
  '  1. Title slide: the title, then one line saying what the deck is about. No bullets.',
  '  2. "## Agenda": 4 to 6 bullets naming the sections that follow.',
  '  3 to 9. Content slides. Under the title write one sentence (not a bullet) with the slide\'s main point. Then 3 to 5 bullets, each written as "**Short label:** one or two sentences of detail with a fact or figure". Across these slides include: one slide of 3 or 4 key numbers where each bullet starts with the number (for example "- $100B: market size by 2030"); one slide with a small Markdown table of a name column and one number column (it becomes a bar chart); and one roadmap or timeline slide whose bullets start with a period such as "Q1 2027:" or "Phase 1:".',
  '  10. A closing slide titled "Next steps" or "Thank you", with 2 or 3 short lines.',
  '- For a spreadsheet, budget, tracker or table: give one Markdown table with a header row. Write numbers as plain numbers without currency symbols or thousands separators. You may add a short explanation after the table.',
  '- For a greeting or a quick question, just answer in a few sentences.',
  '- For a report, document, article, essay, plan or any other deliverable: write a complete document of about 700 to 900 words, so it fills about two printed pages, unless the user asks for a length. Start with a # title, then "## Executive summary" with 3 to 5 bullets of the key findings. Then 4 to 6 ## sections, each with paragraphs of real detail and a list where it helps, at least one Markdown table of figures, and a final "## Conclusion" (or "## Recommendations") section. Use specific facts, figures and examples, never placeholder text.');
// This request's format, file and length (from the person's words, engine/request.js), on top of SYS_AGENT.
const FILE_NAMES = { pdf: 'a PDF', word: 'a Word file', pptx: 'a PowerPoint file', excel: 'an Excel file', csv: 'a CSV file' };
const SECTION_RULE = 'Make each section about 600 words: several paragraphs of real detail with facts, figures and examples, a list where it helps, and a table of figures where it fits.';
function agentSystem(ask, long, sources) {
  const out = [SYS_AGENT], file = FILE_NAMES[ask && ask.file], words = targetWords(ask);
  const noFiles = ' Forge turns your Markdown into the file, so never say that you cannot create files.';
  if (ask && ask.kind === 'document') {
    out.push('THIS REQUEST: the user asked for a document' + (file ? ', delivered as ' + file : '') + '. Write ONE document in Markdown: a # title, then ## sections with paragraphs, lists and tables. ' +
      'Do not write slides, and do not put --- lines between sections.' + noFiles);
    if (long) {
      out.push('It is long: about ' + long.words + ' words (about ' + Math.round(long.words / WORDS_PER_PAGE) + ' printed pages), so Forge asks for it in ' + long.parts + ' parts. ' +
        'In this first part write: the # title; then "## Contents", a numbered list of exactly ' + long.sections + ' main sections in order (the first "Executive summary", the last "Conclusion"); ' +
        'then sections 1 to ' + long.perPart + ' in full. Start each section with "## " and its name exactly as in the contents. ' + SECTION_RULE +
        ' Stop after section ' + long.perPart + ': Forge asks for the rest next.' + (sources ? ' Write the "## Sources" list only at the very end of the last part.' : ''));
    } else if (words) out.push('Length: about ' + words + ' words (about ' + Math.max(1, Math.round(words / WORDS_PER_PAGE)) + ' printed pages). Write all of it.');
  } else if (ask && ask.kind === 'slides') {
    out.push('THIS REQUEST: the user asked for slides' + (file ? ' (they will download ' + file + ')' : '') + '. Use the slide format above' +
      (ask.slides ? ', with exactly ' + ask.slides + ' slides' : '') + ': "## " titles and a line containing only --- between slides.' + noFiles);
  } else if (ask && ask.kind === 'sheet') {
    out.push('THIS REQUEST: the user asked for a spreadsheet' + (file ? ' (they will download ' + file + ')' : '') + '. Give one Markdown table with a header row, as described above, then at most a short note.' + noFiles +
      (ask.google ? ' They want it in Google Sheets: Forge makes it into a real Google Sheet with a button under your answer, so never say you cannot create Google Sheets.' : ''));
  } else if (ask && ask.kind === 'quiz') {
    out.push('THIS REQUEST: the user wants a quiz or flashcards. Forge shows it as an interactive card that checks the answers, so never write the answers in your text. ' +
      'Write one short sentence, then ONE ```quiz block of JSON: {"title": "...", "questions": [{"question": "...", "options": ["...", "...", "...", "..."], "answer": "the exact text of the right option", "explain": "one sentence on why"}]}. ' +
      'As many questions as asked, else 8; 4 options each with exactly one clearly right; mix easy and harder ones. For flashcards write {"title": "...", "cards": [{"front": "...", "back": "..."}]} instead. Nothing after the block.');
  } else if (ask && ask.kind === 'plan') {
    out.push('THIS REQUEST: the user wants a trip or day plan. Forge shows it as cards with a Google Maps link for every stop. Write one short sentence, then ONE ```plan block of JSON: ' +
      '{"title": "...", "place": "city or area", "days": [{"title": "Day 1: ...", "stops": [{"time": "9:00", "name": "the place\'s real name", "where": "area", "note": "what to do there", "cost": "₹200"}]}], "total": "rough total", "tips": ["..."]}. ' +
      'Only real, well-known places that exist (never invented ones), 3 to 6 stops a day in a sensible order, with travel time in mind. Costs are rough estimates. After the block, at most one short line.');
  } else if (ask && ask.kind === 'choices') {
    out.push('THIS REQUEST: the user wants options to pick from. Forge shows each option as a card with a "Use this" button. Write one short sentence, then ONE ```choices block of JSON: ' +
      '{"question": "Which one do you like?", "options": [{"title": "...", "detail": "one line on why"}]} with 3 to 6 strong, clearly different options (as many as asked). Nothing after the block.');
  } else if (ask && ask.kind === 'form' && ask.followForm) {
    out.push('THIS CHAT made a form earlier (the ```form block in an earlier answer), which Forge turns into a Google Form. If the user asks to change the form, write the whole changed form again as ONE ```form block in the same JSON format, ' +
      'with one short sentence before it. Otherwise answer normally, without a form block.');
  } else if (ask && ask.kind === 'form') {
    out.push('THIS REQUEST: the user asked for a form' + (ask.google ? ' (a Google Form)' : '') + '. Forge turns it into a real Google Form with a button under your answer, so never say you cannot create Google Forms or that the user must build it by hand. ' +
      'Write one short sentence, then the whole form as ONE ```form block of JSON: {"title": "...", "description": "one or two sentences", "questions": [{"title": "...", "type": "short", "required": true}, ...]}. ' +
      'Types: short (one line), paragraph (a long answer), choice (pick one, with "options": [...]), checkboxes (pick any, with "options"), dropdown (with "options"), ' +
      'scale ("low": 1, "high": 5, "lowLabel": "...", "highLabel": "..."), date, time. A question may have "help": one line shown under it. ' +
      'Ask only what the form needs (usually 5 to 15 questions), in a sensible order, with clear options. Never ask for passwords, card or bank details, or ID numbers. ' +
      'After the block, at most one short line. When the user asks to change the form, write the whole changed form again as one ```form block.');
  }
  return out.join('\n');
}
// The request a brief was about, with the length or slide count its answers gave ("How long?: Short (1 to 2 pages)").
function briefAsk(um) {
  const a = Object.assign({}, um.briefOf);
  for (const line of String(um.text || '').split('\n')) {
    const m = /^- (.+?): (.+)$/.exec(line.trim());
    if (!m || !/\b(long|length|size|pages?|words?|slides?|how many)\b/i.test(m[1])) continue;
    const v = m[2].trim(), f = askedFormat(/^\d+$/.test(v) && /slides?/i.test(m[1]) ? v + ' slides' : v);
    if (f.slides && a.kind === 'slides') a.slides = f.slides;
    if (f.pages && a.kind !== 'slides') a.pages = f.pages;
    if (f.words) a.words = f.words;
    if (/\b(short|brief|one[- ]pager)\b/i.test(v)) a.short = true;
  }
  return a;
}
// The format asked for in the latest message (none: the model chooses, as before).
function askFor(chat, msg) {
  const earlier = chat.messages.slice(0, chat.messages.indexOf(msg)), before = earlier.filter(m => m.role === 'user');
  // The answers to a brief ("Here are the details …") are for the document or slides the brief was about.
  if (before.length && before[before.length - 1].briefOf) return briefAsk(before[before.length - 1]);
  const a = askedFormat(before.length ? before[before.length - 1].text : '');
  // A change to a document this chat already made ("fix the title of the report") keeps that document's length.
  if (a.kind === 'document' && !a.pages && !a.words && !a.short) {
    const prev = earlier.filter(m => m.ask && m.ask.kind === 'document').pop(), w = prev && targetWords(prev.ask);
    if (w) a.words = w;
  }
  // After a form ("add a question about age"): the model may write the changed form again.
  if (!a.kind) { const prev = earlier.filter(m => m.role === 'ai' && !m.error).pop(); if (prev && prev.form) { a.kind = 'form'; a.followForm = true; } }
  return a;
}
const SYS_NO_SEARCH = 'You cannot search the web here, so say clearly when figures are estimates and where to check them.';
function sourcesBlock(list) {
  return 'Sources found on the web for this request. Use them for facts and figures, cite them inline as [1], [2], and end with a "## Sources" list of the ones you used, with their links. Say when a figure is an estimate.\n' +
    list.map((x, i) => '[' + (i + 1) + '] ' + x.t + ' (' + x.u + ')\n' + (x.s || '')).join('\n');
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }

function apiHistory(chat, upto) {
  const out = [];
  for (const [i, m] of chat.messages.entries()) {
    if (m === upto) break;
    // A message the guardrails stopped is never sent again (it would stop the next message too).
    const next = chat.messages[i + 1];
    if (m.role === 'user' && next && next !== upto && next.paused && next.paused.code === 'guardrail' && !(next.text || '').trim()) continue;
    // A press on a live-app card goes to the model as the A2UI action; a live-app answer carries a note of its lookups.
    const content = m.role === 'user' ? (m.action ? m.text + '\n\n' + A2.actionMessage(m.action) : m.text)
      : m.liveApp ? [LA.liveContext(m), A2.visibleText(m.text || '')].filter(Boolean).join('\n\n') : (m.text || '');
    if (!content.trim()) continue;
    const role = m.role === 'user' ? 'user' : 'assistant';
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += '\n\n' + content;
    else out.push({ role: role, content: content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
async function* readLines(resp) {
  const reader = resp.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    buf += dec.decode(r.value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); }
  }
  if (buf.trim()) yield buf;
}
function sseData(line) {
  if (!line.startsWith('data:')) return null;
  const v = line.slice(5).trim();
  if (v === '[DONE]') return '[DONE]';
  if (!v) return null;
  try { return JSON.parse(v); } catch (e) { return null; }
}
// A stop the user can recover from: shown as a "Paused" box with Continue.
class Paused extends Error {
  constructor(code, message, resetsAt) { super(message); this.name = 'Paused'; this.code = code; this.resetsAt = resetsAt || null; }
}
async function ollamaError(r, model) {
  let detail = '';
  try {
    const t = await r.text();
    try { const j = JSON.parse(t); const e = j.error; detail = (e && typeof e === 'object' ? e.message : e) || t; } catch (e) { detail = t; }
  } catch (e) { /* ignore */ }
  detail = String(detail || '').slice(0, 200);
  if (r.status === 404) return new Paused('model_not_found', 'Ollama doesn\'t have the model "' + model + '". Run: ollama pull ' + model);
  if (r.status === 403) return new Paused('auth_failed', 'Ollama refused this page. Start Ollama with OLLAMA_ORIGINS set to ' + location.origin + '.');
  if (r.status === 401) return new Paused('auth_failed', 'The local server needs a key.' + (detail ? ' (' + detail + ')' : ''));
  if (r.status === 429) return new Paused('rate_limited', 'The local server is busy.' + (detail ? ' (' + detail + ')' : ''));
  if (r.status === 400 && /context|too long|tokens/i.test(detail)) return new Paused('context_too_long', 'The conversation is too long for this model. (' + detail + ')');
  return new Paused('provider_down', 'Ollama returned ' + r.status + (detail ? ': ' + detail : ''));
}
async function* ollamaStream(o) {
  const base = (settings.ollamaUrl || DEFAULTS.ollamaUrl).replace(/\/+$/, '');
  let r;
  try {
    r = await fetch(base + '/api/chat', {
      method: 'POST', signal: o.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: o.apiId, stream: true, messages: [{ role: 'system', content: o.system }].concat(o.messages),
        // Ollama's default context is small; agent prompts carry project files.
        options: { num_ctx: Math.min(32768, Math.max(4096, Math.ceil((o.system.length + o.messages.reduce((n, x) => n + x.content.length, 0)) / 3) + 2048)) } })
    });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw new Paused('network', 'Couldn\'t reach Ollama at ' + base + '. Make sure it\'s running and was started with OLLAMA_ORIGINS set to ' + location.origin + '.');
  }
  if (!r.ok) throw await ollamaError(r, o.apiId);
  o.onOpen();
  o.onModel('Ollama · ' + o.apiId);
  for await (const line of readLines(r)) {
    if (!line.trim()) continue;
    let d; try { d = JSON.parse(line); } catch (e) { continue; }
    if (d.error) throw new Paused('provider_down', 'Ollama: ' + d.error);
    if (d.message && d.message.content) yield d.message.content;
    if (d.done && d.done_reason) o.onStop(d.done_reason === 'length' ? 'max_tokens' : d.done_reason);
    if (d.done && o.onUsage) o.onUsage({ in: d.prompt_eval_count || 0, out: d.eval_count || 0 });
  }
}
// In the desktop app Forge calls Ollama itself, so OLLAMA_ORIGINS isn't needed.
function localStream(o) {
  if (!DK.enabled) return ollamaStream(o);
  const m = o.model || {};
  const where = m.onPc ? DK.pcStream(m.provider) : m.provider === 'openai' ? DK.serverStream() : { baseUrl: settings.ollamaUrl || DEFAULTS.ollamaUrl };
  if (!where) return (async function* () { throw new Paused('auth_failed', 'The ' + (m.providerName || 'provider') + ' key is no longer on this PC. Add it again in Models and keys.'); })();
  return DK.localStream(Object.assign({}, o, where, { makeError: (code, message) => new Paused(code, message) }));
}
// Forge Cloud, My key and test mode all go through the Forge server's AI gateway. When the connection drops
// before any text came (the server restarting for an update, or a new copy starting), the request is sent
// again by itself, a little later each time: nothing was counted, and nothing was shown yet.
const STREAM_RECONNECTS = [2000, 5000, 10000];
async function* gatewayStream(o) {
  const st = { opened: false };
  for (let i = 0; ; i++) {
    let got = false;
    try {
      for await (const text of gatewayOnce(o, st)) { got = true; yield text; }
      return;
    } catch (e) {
      // (Couldn't connect at all: the request layer already tried again for a minute and a half.)
      const dropped = e instanceof Paused && e.code === 'network' && !e.connect;
      if (!dropped || got || i >= STREAM_RECONNECTS.length || (o.signal && o.signal.aborted)) throw e;
      o.onInfo('Reconnecting to the Forge server', 'it may be restarting · trying again in ' + STREAM_RECONNECTS[i] / 1000 + 's');
      st.again = true;   // the next start says so again, so "Reconnecting" doesn't stay on screen
      if (st.opened && o.onNotice) o.onNotice('The connection dropped before the answer started, so Forge asked again.');
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, STREAM_RECONNECTS[i]);
        if (o.signal) o.signal.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('Stopped'), { name: 'AbortError' })); }, { once: true });
      });
    }
  }
}
async function* gatewayOnce(o, st) {
  const m = o.model;
  const body = { mode: m.mode, model: m.mode === 'byok' || (m.mode === 'platform' && m.model) ? m.model : 'auto', purpose: o.purpose || 'agent',
    messages: [{ role: 'system', content: o.system }].concat(o.messages) };
  if (m.mode === 'byok') { body.provider = m.provider; const fb = keyFallbacks(m); if (fb.length) body.fallbacks = fb; }
  if (o.runId) { body.run_id = o.runId; if (o.step != null) body.step = o.step; }
  if (o.docId) body.doc_id = o.docId;   // the parts of one long document count as one Forge Cloud prompt
  if (o.chat && isTeamChat(o.chat)) body.chat_id = o.chat.id;   // counts for the team too (numbers only)
  if (o.request) body.request = String(o.request).slice(0, 20000);   // what the guardrails check in Code
  let r;
  try { r = await hooks.api.streamAI(body, o.signal); } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    if (e && e.offline) throw Object.assign(new Paused('network', 'Couldn\'t reach the Forge server. Check your connection.'), { connect: true });
    throw new Paused('provider_down', (e && e.message) || 'The Forge server refused this request.');
  }
  let finished = false;
  for await (const line of readLines(r)) {
    const d = sseData(line);
    if (!d || d === '[DONE]') continue;
    if (d.type === 'delta') yield d.text;
    else if (d.type === 'queue') o.onInfo('Waiting in line', 'Forge Cloud is busy · you are number ' + d.position + ' · about ' + Math.max(1, d.eta_s) + 's');
    else if (d.type === 'status') o.onInfo(d.text, '');
    else if (d.type === 'start') { if (!st.opened || st.again) { st.opened = true; st.again = false; o.onOpen(); } o.onModel(d.label); }
    else if (d.type === 'notice') { noteResting(d); o.onNotice(d.text); }
    else if (d.type === 'done') {
      finished = true;
      if (d.quota) setQuota(d.quota);
      if (m.mode === 'byok') setTimeout(() => loadKeyUsage(true), 1500);
      if (d.usage && o.onUsage) o.onUsage(d.usage);
      if (d.guard) addGuard(o.guardMsg, d.guard);
      o.onStop(d.stop_reason === 'length' ? 'max_tokens' : d.stop_reason === 'refusal' ? 'refusal' : 'end_turn');
    } else if (d.type === 'error') {
      if (m.mode === 'platform') refreshQuota();
      if (d.code === 'maintenance' || d.code === 'not_allowed' || d.code === 'guardrail') loadCatalog();
      throw new Paused(d.code, d.message, d.resets_at);
    }
  }
  if (!finished) throw new Paused('network', 'The connection to the Forge server dropped before the answer finished.');
}

function parseSlides(text, footer) {
  if (!/^\s*---\s*$/m.test(text)) return null;
  const chunks = text.split(/^\s*---\s*$/m).map(c => c.trim()).filter(Boolean);
  const slides = [];
  for (const c of chunks) {
    let title = ''; const bullets = [], paras = [], table = [];
    c.split('\n').forEach(l => {
      const t = l.trim(); if (!t) return;
      if (/^#{1,4}\s/.test(t)) { if (!title) title = t.replace(/^#+\s*/, '').replace(/\*\*/g, '').replace(/^slide\s*\d+\s*[:.\-–—]\s*/i, ''); else paras.push(t.replace(/^#+\s*/, '')); }
      else if (/^\|/.test(t)) table.push(t);
      else if (/^([-*+]|\d+[.)])\s+/.test(t)) bullets.push(t.replace(/^([-*+]|\d+[.)])\s+/, ''));
      else paras.push(t);
    });
    if (!title) continue;
    // The sentence under the title is the slide's main point, shown as one line below it.
    const lead = (bullets.length || table.length) && paras.length ? plainText(paras.shift()) : '';
    const tb = table.length > 2 ? parseTable(table.join('\n')) : null;
    if (tb && tb.chart && tb.rows.length >= 2) {
      const bars = tb.rows.slice(0, 8).map(r => [String(r[tb.chart.label]), Number(r[tb.chart.value]) || 0]);
      slides.push({ type: 'chart', title: title, lead: lead, bars: bars, note: paras[0] || bullets[0] || '', footer: footer });
      continue;
    }
    slides.push({ type: 'bullets', title: title, lead: lead, bullets: bullets.slice(0, 8), paras: paras.slice(0, 2), footer: footer });
  }
  if (slides.length < 2) return null;
  if (slides[0].type === 'bullets' && slides[0].bullets.length <= 1) { const s = slides[0]; slides[0] = { type: 'title', kicker: 'Presentation', title: s.title, sub: (s.lead || s.bullets[0] || s.paras[0] || '').replace(/\*\*/g, ''), footer: footer }; }
  // Footers: the deck's title on every slide, "Made with Forge" on the title slide.
  if (!footer) slides.forEach((s, k) => { s.footer = k === 0 ? 'Made with Forge' : slides[0].title; });
  return slides;
}
function parseTable(text) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) continue;
    const row = s => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim().replace(/\*\*/g, ''));
    const head = row(lines[i]); const rows = [];
    for (let j = i + 2; j < lines.length && /^\s*\|/.test(lines[j]); j++) rows.push(row(lines[j]));
    if (!rows.length) return null;
    const isNum = v => /^-?[$€£₹]?\s?-?[\d,]+(\.\d+)?%?$/.test(String(v).trim());
    const cols = head.map((h, ci) => {
      const vals = rows.map(r => r[ci]).filter(v => v != null && v !== '');
      const numeric = ci > 0 && vals.length > 0 && vals.every(isNum);
      const sym = numeric ? (vals.join('').match(/[$€£₹]/) || [])[0] : null;
      return { name: h || 'Column ' + (ci + 1), type: numeric ? 'num' : 'text', fmt: sym ? 'money' : '', sym: sym || undefined };
    });
    const data = rows.map(r => cols.map((c, ci) => c.type === 'num' ? numOr0(r[ci]) : (r[ci] || '')));
    const firstNum = cols.findIndex(c => c.type === 'num');
    return { title: 'Table', cols: cols, rows: data, chart: firstNum > 0 ? { label: 0, value: firstNum } : null };
  }
  return null;
}
const PAUSE_TITLES = {
  quota_exceeded: 'quota used up', rate_limited: 'too many requests', auth_failed: 'key not accepted',
  model_not_found: 'model not available', provider_down: 'provider problem', context_too_long: 'conversation too long',
  content_refused: 'request refused', network: 'connection lost', empty_answer: 'empty answer', interrupted: 'interrupted', stopped: 'you stopped it', error: 'error',
  maintenance: 'maintenance', not_allowed: 'not allowed on this server', guardrail: 'stopped by guardrails', integrity: 'claims to check'
};
function pauseFrom(e, msg) {
  if (e && e.name === 'Paused') return { code: e.code, message: e.message, resets_at: e.resetsAt, partial: !!(msg.text || '').trim() };
  if (e && e.name === 'TypeError' && /fetch|network|load/i.test(e.message || '')) {
    return { code: 'network', message: 'The connection was lost.', resets_at: null, partial: !!(msg.text || '').trim() };
  }
  return null;
}
function resetText(iso) {
  const t = new Date(iso), secs = Math.round((t - Date.now()) / 1000);
  if (!(secs > 0)) return 'You can try again now.';
  if (secs < 90) return 'Try again in ' + secs + 's.';
  const sameDay = t.toDateString() === new Date().toDateString();
  return 'It resets ' + (sameDay ? 'at ' : 'on ' + t.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ' at ') +
    t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.';
}
const CONTINUE_PROMPT = 'Your previous answer was cut off. Continue exactly where it stopped, starting with the next character. ' +
  'Do not repeat anything you already wrote and do not add an introduction.';

async function runLive(ctx) {
  const chat = ctx.chat, msg = ctx.msg, model = ctx.model, ws = chat.ws;
  const apiId = model.mode === 'local' && model.provider !== 'openai' ? settings.ollamaModel : (model.model || model.mode);
  const resume = !!ctx.resume && !!(msg.text || '').trim();
  if (!msg.ask) msg.ask = askFor(chat, msg);
  const ask = msg.ask;
  // A short request for a document or slides: a few questions first (a brief card), then it's written.
  if (!resume && needsBrief(chat, msg, ask)) {
    msg.text = '';
    await streamAnswer(ctx, { system: briefSystem(ask), messages: apiHistory(chat, msg), apiId: apiId, label: 'Asking a few details first' });
    const card = CD.parseCard(msg.text);
    if (card && card.kind === 'brief') {
      msg.briefFor = Object.assign({}, ask);
      setCard(msg, card);
      renderMsg(chat, msg); scheduleSave();
      return;
    }
    msg.text = '';   // no usable questions: write it now
  }
  if (!resume && !msg.long) { const lp = longPlan(ask); if (lp) msg.long = Object.assign(lp, { id: uid(), names: null, next: 0, part: 0, mark: 0 }); }
  const history = apiHistory(chat, msg);
  // Sources (plan section 11): search first when the server has a search provider.
  if (!resume && catalog.search && history.length) {
    const q = history[history.length - 1].content.replace(/\s+/g, ' ').trim().slice(0, 380);
    const sS = addStep(ctx, { label: 'Searching the web', detail: q.slice(0, 120) });
    try {
      const r = await hooks.api.search(q, 6);
      ctx.check();
      msg.sources = (r.results || []).map(x => ({ t: x.title, d: hostOf(x.url), s: x.snippet, u: x.url }));
      ws.sources = msg.sources.slice();
      sS.detail = ws.sources.length + (ws.sources.length === 1 ? ' source' : ' sources') + ' · ' + r.provider;
      endStep(ctx, sS);
      refresh(chat, 'sources');
    } catch (e) {
      if (e === CANCEL || ctx.cancelled) throw CANCEL;
      msg.sources = [];
      sS.detail = 'Search failed (' + ((e && e.message) || e) + '). Answering without sources.';
      endStep(ctx, sS, 'error');
    }
  }
  const hasSources = !!(msg.sources && msg.sources.length);
  // Tools from the person's online MCP servers (Settings → Tools), for a normal answer (not a long document).
  if (chat.mode === 'agent' && mcpOn() && !MCP.loaded) await loadMcp();
  const toolText = chat.mode === 'agent' && !msg.long && mcpOn() ? MC.toolsPrompt(MCP.servers) : '';
  const sys = part1 => agentSystem(ask, part1 ? msg.long : null, hasSources) + '\n' + (hasSources ? sourcesBlock(msg.sources) : SYS_NO_SEARCH) + (toolText ? '\n\n' + toolText : '');
  if (msg.long) await writeLong(ctx, { history: history, sys: sys, apiId: apiId, resume: resume, sources: hasSources });
  else {
    if (resume) history.push({ role: 'assistant', content: msg.text }, { role: 'user', content: CONTINUE_PROMPT });
    else msg.text = '';
    await streamAnswer(ctx, { system: sys(false), messages: history, apiId: apiId, resume: resume, label: 'Writing the answer' });
    if (toolText && MC.writesCall(msg.text)) await toolLoop(ctx, { history: history, system: sys(false), apiId: apiId });
  }
  if (ctx.stopReason === 'refusal') msg.note = 'The model declined this request.';
  else if (ctx.stopReason === 'max_tokens' || ctx.stopReason === 'length') msg.note = 'The answer hit the length limit and was cut off.';
  if (!msg.text.trim()) { if (!msg.note) msg.note = 'The model returned an empty answer.'; renderMsg(chat, msg); return; }
  // A form: a card with Create Google Form and a preview to try (A2UI).
  const form = ask.kind === 'form' || GF.writesForm(msg.text) ? GF.parseForm(msg.text) : null;
  if (form) {
    await step(ctx, { label: 'Building the form', detail: plural(form.questions.length, 'question') }, 250, () => {});
    msg.form = form;
    msg.a2ui = A2.applyMessages(null, A2.checkMessages(GF.toA2ui(form)).messages).state;
    if (chat.autoTitle === 'first') { chat.title = shorten(form.title, 60); chat.autoTitle = 'done'; renderHistory(); }
    renderMsg(chat, msg);
    scheduleSave();
    return;
  }
  if (ask.kind === 'form' && !ask.followForm) msg.note = 'The model didn\'t write the form in the format Forge can make into a Google Form. Ask again, or pick another model.';
  // A quiz, a plan or options to pick from: an interactive card (A2UI).
  const card = ['quiz', 'plan', 'choices'].includes(ask.kind) || CD.writesCard(msg.text) ? CD.parseCard(msg.text) : null;
  if (card && card.kind !== 'brief') {
    await step(ctx, { label: { quiz: card.spec.cards ? 'Making the flashcards' : 'Making the quiz', plan: 'Making the plan', choices: 'Laying out the options' }[card.kind],
      detail: card.kind === 'quiz' ? plural((card.spec.cards || card.spec.questions).length, card.spec.cards ? 'card' : 'question') : card.kind === 'plan' ? plural(card.spec.days.length, 'day') : plural(card.spec.options.length, 'option') }, 250, () => {});
    setCard(msg, card);
    if (chat.autoTitle === 'first' && card.kind !== 'choices') { chat.title = shorten(card.spec.title, 60); chat.autoTitle = 'done'; renderHistory(); }
    renderMsg(chat, msg); scheduleSave();
    return;
  }
  // What it made: the kind the person asked for; when they named none, worked out from the answer.
  const footer = '', text = msg.text;
  let slides = null, table = null, isDoc = false;
  if (ask.kind === 'document') isDoc = true;
  else if (ask.kind === 'slides') slides = parseSlides(text, footer) || parseSlides(headingsToSlides(text), footer);
  else if (ask.kind === 'sheet') table = sheetFrom(text) || parseTable(text);
  if (!slides && !table && !isDoc) {
    slides = looksLikeDeck(text) ? parseSlides(text, footer) : null;
    table = slides ? null : sheetFrom(text);
    isDoc = !slides && !table && looksLikeDocument(text);
  }
  if (slides || table || isDoc) ws.outFrom = msg.id;
  if (slides) {
    await step(ctx, { label: 'Building ' + slides.length + ' slides', detail: 'create_slides()' }, 300, () => { ws.slides = slides; ws.slideIdx = 0; ws.slidesTitle = slides[0].title; setTab(chat, 'slides'); });
    msg.output = outputMeta(text, footer, slides, null);
  } else if (table) {
    await step(ctx, { label: 'Building the spreadsheet', detail: table.rows.length + ' rows × ' + table.cols.length + ' columns' }, 300, () => { ws.sheet = table; setTab(chat, 'sheet'); });
    msg.output = outputMeta(text, footer, null, table);
  } else if (isDoc) {
    await step(ctx, { label: ask.file === 'pdf' ? 'Making the PDF' : ask.file === 'word' ? 'Making the Word file' : 'Saving the document', detail: 'write_doc()' }, 250, () => { ws.doc = text; setTab(chat, 'document'); });
    msg.output = outputMeta(text, footer, null, null);
  }
  if (msg.output) {
    msg.output.file = ask.file || null;
    if (ask.google && msg.output.kind === 'sheet') msg.output.google = true;
    // The chat takes the name of the first thing it made.
    if (chat.autoTitle === 'first' && msg.output.title) { chat.title = shorten(msg.output.title, 60); chat.autoTitle = 'done'; renderHistory(); }
  }
  // A deliverable opens in the workspace by itself (on wide screens; narrow ones use the card's Open).
  if (msg.output && isCur(chat) && window.innerWidth > 1000) $('#content').classList.remove('nows');
  renderMsg(chat, msg);
  scheduleSave();
}
// ---------------------------------------------------------------- live apps (A2UI)
// A request to find and book something real (a film, a bus, food): the agent looks things up with the server's
// tools, Forge shows the results as A2UI cards, the agent asks for the rest with a form, and a last card links to
// the provider's own site. Forge never books or takes payments.
function liveRequest(chat, text, replacing) {
  const a = askedFormat(text);
  if (a.kind) return false;   // a document, slides or a spreadsheet about it
  if (LA.wantsLiveApp(text)) return true;
  const before = replacing ? chat.messages.slice(0, chat.messages.indexOf(replacing) - 1) : chat.messages;
  return text.length <= 240 && LA.inLiveApp(before);   // "2 seats, tomorrow" in the middle of one
}
const TOOL_STEP = {
  places: a => ({ label: 'Finding ' + (String(a.kind || 'places').replace(/_/g, ' ')) + (a.cuisine ? ' (' + a.cuisine + ')' : '') + ' near ' + String(a.near || '').slice(0, 60), detail: 'OpenStreetMap' }),
  movies: a => ({ label: 'Finding films in cinemas now', detail: 'TMDB · ' + String(a.region || 'IN').toUpperCase() }),
  web_search: a => ({ label: 'Searching the web', detail: String(a.query || '').slice(0, 100) })
};
function toolArgs(name, a) {
  if (name === 'places') {
    const kind = String(a.kind || '').toLowerCase().replace(/\s+/g, '_'), near = String(a.near || a.location || a.city || a.area || '').trim();
    if (!LA.PLACE_KINDS.includes(kind)) return { error: 'places needs kind, one of: ' + LA.PLACE_KINDS.join(', ') + '.' };
    if (near.length < 2) return { error: 'places needs near: the area and city, like "T Nagar, Chennai".' };
    const r = Math.round(+a.radius_m || 0);
    return Object.assign({ kind: kind, near: near.slice(0, 160) }, a.cuisine ? { cuisine: String(a.cuisine).slice(0, 40) } : {}, r ? { radius_m: Math.min(8000, Math.max(300, r)) } : {});
  }
  if (name === 'movies') return { region: /^[A-Za-z]{2}$/.test(a.region || '') ? a.region.toUpperCase() : 'IN' };
  const query = String(a.query || a.q || '').trim();
  return query.length < 2 ? { error: 'web_search needs a query.' } : { query: query.slice(0, 400) };
}
async function liveTool(ctx, tool) {
  const chat = ctx.chat, msg = ctx.msg, name = tool.name, args = tool.args || {}, n = msg.liveTools.length + 1;
  const brief = JSON.parse(JSON.stringify(args, (k, v) => typeof v === 'string' ? v.slice(0, 80) : v));
  if (name === 'handoff') {
    const h = LA.handoffCard('forge_handoff_' + n, args, LA.findItem(chat.messages, args.place_id));
    msg.a2ui = A2.applyMessages(msg.a2ui, [h.message], 'forge').state;
    endStep(ctx, addStep(ctx, { label: 'Making links to book on their site', detail: h.links.map(l => l.host).filter((x, i, all) => all.indexOf(x) === i).join(', ') }));
    msg.liveTools.push({ name: name, args: brief, summary: 'a "Not booked yet" card with ' + plural(h.links.length, 'link'), urls: h.links.map(l => l.url) });
    renderMsg(chat, msg); scheduleSave();
    return 'Tool result for handoff: the person now sees a "Not booked yet: finish on their site" card: ' + h.facts.join(' | ') + '. Links: ' + h.links.map(l => l.label + ' (' + l.host + ')').join(', ') +
      '. Nothing is booked. Now say in one sentence that they book and pay on the provider\'s site with those buttons. Call no more tools.';
  }
  const tools = catalog.tools || {};
  if (!TOOL_STEP[name] || !tools[name]) {
    endStep(ctx, addStep(ctx, { label: 'Asked for a tool this server doesn\'t have', detail: name }), 'error');
    msg.liveTools.push({ name: name, args: brief, summary: 'not available' });
    return 'Tool error: "' + name + '" is not available here. Available: ' + ['places', 'movies', 'web_search'].filter(t => tools[t]).concat('handoff').join(', ') + '.';
  }
  const clean = toolArgs(name, args);
  if (clean.error) { msg.liveTools.push({ name: name, args: brief, summary: 'bad arguments' }); return 'Tool error for ' + name + ': ' + clean.error + ' Call it again with that fixed.'; }
  const s = addStep(ctx, TOOL_STEP[name](clean));
  try {
    const res = await hooks.api.tool(name, clean);
    ctx.check();
    const list = res.results || [];
    if (list.length) msg.a2ui = A2.applyMessages(msg.a2ui, [LA.toolCard(name, 'forge_' + name + '_' + n, Object.assign({}, args, clean), res)], 'forge').state;
    s.detail = (list.length ? plural(list.length, 'result') : 'nothing found') + ' · ' + s.detail;
    endStep(ctx, s);
    msg.liveTools.push({ name: name, args: brief, summary: list.length ? plural(list.length, 'result') + ': ' + list.slice(0, 5).map(x => x.name || x.title).join(', ') : 'nothing found' });
    renderMsg(chat, msg); scheduleSave();
    return LA.toolResultText(name, clean, res);
  } catch (e) {
    if (e === CANCEL || ctx.cancelled) throw CANCEL;
    s.detail = (e && e.message) || String(e);
    endStep(ctx, s, 'error');
    msg.liveTools.push({ name: name, args: brief, summary: 'failed' });
    return 'Tool error for ' + name + ': ' + s.detail + ' Tell the person in a sentence and go on without it: a form and handoff still work.';
  }
}
async function runLiveApp(ctx) {
  const chat = ctx.chat, msg = ctx.msg, model = ctx.model;
  const apiId = model.mode === 'local' && model.provider !== 'openai' ? settings.ollamaModel : (model.model || model.mode);
  msg.liveApp = true; msg.text = ''; msg.a2ui = null; msg.liveTools = []; msg.liveDone = false;
  const d = new Date(), today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const system = LA.liveSystem({ tools: catalog.tools || {}, today: today });
  const history = apiHistory(chat, msg);
  for (let round = 0; ; round++) {
    ctx.check();
    const base = msg.text;
    await streamAnswer(ctx, { system: system, messages: history, apiId: apiId, join: true, compact: round > 0, label: round ? 'Reading the results' : 'Writing the answer' });
    const raw = msg.text.slice(base.length), got = A2.splitAnswer(raw);
    msg.text = [base.trim(), got.text].filter(Boolean).join('\n\n');
    if (got.messages.length) {
      const r = A2.applyMessages(msg.a2ui, got.messages, 'model');
      msg.a2ui = r.state;
      if (r.errors.length) endStep(ctx, addStep(ctx, { label: 'The model\'s card had problems', detail: r.errors.slice(0, 2).join(' ') }), 'error');
    }
    renderMsg(chat, msg); scheduleSave();
    if (!got.tool) break;
    if (round >= LA.MAX_ROUNDS - 1) { msg.note = 'Stopped after ' + LA.MAX_ROUNDS + ' lookups in one answer. Say what to do next.'; break; }
    const result = await liveTool(ctx, got.tool);
    history.push({ role: 'assistant', content: raw.trim() }, { role: 'user', content: result });
  }
  if (msg.liveTools.some(t => t.name === 'handoff')) msg.liveDone = true;
  if (!msg.text.trim() && !(msg.a2ui && msg.a2ui.order.length) && !msg.note) msg.note = 'The model returned an empty answer.';
  renderMsg(chat, msg); scheduleSave();
}
const A2_ICONS = { star: '★', check: '✓', calendar: '📅', event: '📅', clock: '🕒', time: '🕒', location: '📍', place: '📍', map: '📍', phone: '📞', call: '📞', movie: '🎬', film: '🎬', bus: '🚌', train: '🚆', food: '🍽', restaurant: '🍽', ticket: '🎟', person: '👤', people: '👥', info: 'ℹ', warning: '⚠' };
function a2uiHTML(chat, m) {
  if (!m.a2ui || !m.a2ui.order || !m.a2ui.order.length) return '';
  const trusted = LA.trustedUrls(chat.messages);
  return '<div class="a2-wrap">' + A2.renderAll(m.a2ui, { mid: m.id, esc: esc, inline: inlineMd, icon: n => esc(A2_ICONS[String(n).toLowerCase()] || ''), trusted: u => trusted.has(u), disabled: !!chat.readOnly || !mineChat(chat) }) + '</div>';
}
function a2Find(chat, el) {
  const box = el.closest('.a2-surface'), m = box && chat.messages.find(x => x.id === box.dataset.a2M);
  return m && m.a2ui ? { box: box, m: m, sid: box.dataset.a2S } : null;
}
function a2Note(box, text) {
  let n = box.querySelector(':scope > .a2-err');
  if (!text) { if (n) n.remove(); return; }
  if (!n) { n = document.createElement('div'); n.className = 'a2-err'; n.setAttribute('role', 'alert'); box.appendChild(n); }
  n.textContent = text;
}
// A button on a card: its action goes to the agent as the next message.
function a2Act(chat, el) {
  const f = a2Find(chat, el);
  if (!f) return;
  if (chat.running) { a2Note(f.box, 'Wait for the answer to finish, or stop it first.'); return; }
  const c = f.m.a2ui.s[f.sid] && f.m.a2ui.s[f.sid].components[el.dataset.a2C], ev = c && c.action && c.action.event;
  const r = A2.actionFor(f.m.a2ui, f.sid, el.dataset.a2C, el.dataset.a2Scope || '', { noChecks: !!f.m.card && !CD.needsAnswers(ev && ev.name) });
  if (r.error) { a2Note(f.box, r.error); return; }
  a2Note(f.box, '');
  if (f.m.card && cardAct(chat, f.m, r.action)) return;
  sendNow(r.label, { action: r.action, quiet: true }, chat);
}
function a2Field(chat, el) {
  const f = a2Find(chat, el);
  if (!f) return;
  const v = el.type === 'checkbox' ? el.checked : el.dataset.a2Num ? (el.value === '' ? null : +el.value) : el.value;
  if (!A2.setField(f.m.a2ui, f.sid, el.dataset.a2Bind, v)) return;
  if (el.type === 'range') { const o = el.parentElement.querySelector('output'); if (o) o.textContent = el.value; }
  a2Note(f.box, '');
  scheduleSave();
}

// One request to the model, streamed onto the end of the answer. `compact` shows a single step (later parts).
async function streamAnswer(ctx, o) {
  const chat = ctx.chat, msg = ctx.msg, model = ctx.model;
  const s1 = o.compact ? addStep(ctx, { label: o.label, detail: o.detail || 'waiting for ' + sourceName(model) })
    : addStep(ctx, { label: (o.resume ? 'Continuing with ' : 'Connecting to ') + sourceName(model), detail: model.mode === 'platform' ? (model.model || model.name) : o.apiId });
  let sThink = null, sGen = o.compact ? s1 : null, started = false, added = 0;
  ctx.stopReason = null;
  const opts = {
    model: model, apiId: o.apiId, system: o.system, purpose: 'agent', messages: o.messages, signal: ctx.ac.signal, docId: o.docId, guardMsg: msg, chat: chat,
    onStop: r => { ctx.stopReason = r; },
    onOpen: () => { if (o.compact || sThink) return; endStep(ctx, s1); sThink = addStep(ctx, { label: 'Thinking', detail: model.name }); },
    onInfo: (label, detail) => { if (!o.compact && s1.status === 'running') { s1.label = label; s1.detail = detail; renderMsg(chat, msg); } },
    onModel: label => { msg.modelLabel = label; if (sThink && sThink.status === 'running') sThink.detail = label; renderMsg(chat, msg); },
    onNotice: text => { const n = addStep(ctx, { label: 'Switched model', detail: text }); endStep(ctx, n); }
  };
  const gen = model.mode === 'local' || model.onPc ? localStream(opts) : gatewayStream(opts);
  const pre = o.detail ? o.detail + ' · ' : '';
  for await (const delta of gen) {
    ctx.check();
    if (!started) {
      started = true;
      if (sThink) endStep(ctx, sThink);
      if (!sGen) sGen = addStep(ctx, { label: o.label, detail: 'streaming' });
      msg.streaming = true;
      if (o.join && msg.text.trim()) msg.text = msg.text.replace(/\s+$/, '') + '\n\n';
    }
    msg.text += delta; added += delta.length;
    sGen.detail = pre + 'streaming · ~' + Math.round(added / 4) + ' tokens';
    renderMsg(chat, msg);
  }
  msg.streaming = false;
  if (sThink && sThink.status === 'running') endStep(ctx, sThink);
  if (sGen) { sGen.detail = pre + '~' + Math.round(added / 4) + ' tokens'; endStep(ctx, sGen); }
  if (s1.status === 'running') endStep(ctx, s1);
}
// A long document: part 1 writes the title, the contents and the first sections; each later part writes
// the next sections, with only the title, the contents and the end of the last section as context.
async function writeLong(ctx, o) {
  const chat = ctx.chat, msg = ctx.msg, L = msg.long;
  if (!L.id) L.id = uid();   // every part carries it: the whole document is one prompt
  if (o.resume) msg.text = msg.text.slice(0, L.mark);   // a part that stopped half-way is written again
  if (!L.names) {
    L.mark = 0; msg.text = '';
    await streamAnswer(ctx, { system: o.sys(true), messages: o.history, apiId: o.apiId, resume: o.resume, docId: L.id, label: 'Writing part 1 of ' + L.parts, detail: 'title, contents and sections 1 to ' + L.perPart });
    L.names = parseContents(msg.text);
    if (!L.names) { msg.long = null; return; }   // no contents list: keep what the model wrote
    L.next = Math.max(1, sectionsWritten(msg.text, L.names)); L.part = 1;
    scheduleSave();
  }
  const request = o.history.filter(m => m.role === 'user').pop();
  while (L.next < L.names.length && L.part < 10) {
    ctx.check();
    const partsLeft = Math.max(1, L.parts - L.part), take = Math.ceil((L.names.length - L.next) / partsLeft);
    const names = L.names.slice(L.next, L.next + take), last = L.next + take >= L.names.length;
    const from = L.next + 1, to = L.next + names.length;
    L.mark = msg.text.length;
    const context = frontMatter(msg.text) + '\n\n[Sections 1 to ' + L.next + ' are written. The end of section ' + L.next + ':]\n\n…' + msg.text.slice(-1500);
    const ask = 'Write the next part of the document: ' + (names.length > 1 ? 'sections ' + from + ' to ' + to : 'section ' + from) + ' of the contents (' + names.map(n => '"' + n + '"').join(', ') + '). ' +
      'Start with "## ' + names[0] + '". ' + SECTION_RULE + ' ' +
      (last ? 'This is the last part: the last section closes the whole document.' + (o.sources ? ' End with the "## Sources" list.' : '') : 'Stop after "' + names[names.length - 1] + '".' + (o.sources ? ' No Sources list yet.' : '')) +
      ' Do not repeat earlier sections, do not write the title or the contents again, and do not add an introduction.';
    await streamAnswer(ctx, {
      system: o.sys(false), messages: [request, { role: 'assistant', content: context }, { role: 'user', content: ask }], apiId: o.apiId, docId: L.id,
      compact: true, join: true, label: 'Writing part ' + (L.part + 1) + ' of ' + Math.max(L.parts, L.part + 1), detail: names.length > 1 ? 'sections ' + from + ' to ' + to : 'section ' + from
    });
    L.part++; L.next += take;
    renderMsg(chat, msg); scheduleSave();
  }
}
// Slides with "## " titles but no --- lines between them.
function headingsToSlides(t) { return String(t).replace(/\n+(?=#{1,2}\s)/g, '\n\n---\n\n'); }
// When nobody asked for slides, --- lines make a deck only when the parts are slide-sized:
// a document whose long sections are split by --- rules stays a document.
function looksLikeDeck(t) {
  const chunks = t.split(/^\s*---\s*$/m).map(c => c.trim()).filter(Boolean);
  return chunks.length >= 3 && chunks.reduce((a, c) => a + c.length, 0) / chunks.length < 900;
}
// A short chat reply stays a reply; a long or structured answer is a document.
function looksLikeDocument(t) { return t.length > 1500 || (t.length > 400 && /^#{1,2}\s+\S/m.test(t)); }
// The answer's table, named after its # title (or "Spreadsheet"), so the Excel file gets that name.
// Only when the table is the answer: a report that contains a table stays a document.
function sheetFrom(text) {
  const t = parseTable(text);
  if (!t) return null;
  const rest = text.split('\n').filter(l => !/^\s*\|/.test(l)).join('\n').trim();
  if (rest.length > 700 || (rest.match(/^#{2,4}\s/gm) || []).length >= 2) return null;
  t.title = /^#\s+/m.test(text) ? docTitle(text) : 'Spreadsheet';
  return t;
}
function outputMeta(text, footer, slides, table) {
  if (slides) return { kind: 'slides', title: slides[0].title, n: slides.length, footer: footer };
  if (table) return { kind: 'sheet', title: table.title, n: table.rows.length, cols: table.cols.length };
  const words = text.split(/\s+/).filter(Boolean).length;
  return { kind: 'document', title: docTitle(text), words: words, pages: Math.max(1, Math.round(words / WORDS_PER_PAGE)) };
}
// Answers saved before cards existed get one too, worked out once from their text.
function guessOutput(chat, m) {
  if (chat.mode !== 'agent' || m.role !== 'ai' || !m.live || m.kind || m.output !== undefined || !m.text || m.error || m.paused) return;
  const footer = '';
  const slides = parseSlides(m.text, footer), table = slides ? null : sheetFrom(m.text);
  m.output = slides || table || looksLikeDocument(m.text) ? outputMeta(m.text, footer, slides, table) : null;
}

// ---- What an Agent answer made: a card in the chat (Open, PowerPoint / Excel / Word, PDF), rebuilt from
// that message's own text, so an older card opens and downloads its own deck, not the latest one.
const OUTPUT_KINDS = { slides: ['slides', 'Slides', 'PowerPoint', 'slides'], sheet: ['table', 'Spreadsheet', 'Excel', 'sheet'], document: ['doc', 'Document', 'Word', 'document'] };
// The file the person asked for: [download format, button label, what the card calls it].
const ASKED_FILE = { pdf: ['pdf', 'PDF', 'PDF'], word: ['office', 'Word', 'Word document'], pptx: ['office', 'PowerPoint', 'PowerPoint'], excel: ['office', 'Excel', 'Excel'], csv: ['csv', 'CSV', 'CSV'] };
function outputCardHTML(m) {
  const o = m.output, k = OUTPUT_KINDS[o.kind];
  const meta = o.kind === 'slides' ? plural(o.n, 'slide') : o.kind === 'sheet' ? plural(o.n, 'row') + ' × ' + plural(o.cols, 'column')
    : (o.pages > 1 ? 'about ' + o.pages + ' pages · ' : '') + o.words.toLocaleString() + ' words';
  const dl = (fmt, label, main) => '<button class="mini' + (main ? ' primary' : '') + '" data-act="out-dl" data-id="' + m.id + '" data-fmt="' + fmt + '">' + ic('download') + ' ' + label + '</button>';
  const f = ASKED_FILE[o.file], gmain = o.kind === 'sheet' && o.google && !f;
  // A spreadsheet can also become a Google Sheet; when that's what they asked for, it's the main button.
  const gs = o.kind === 'sheet' ? '<button class="mini' + (gmain ? ' primary' : '') + '" data-act="g-sheet" data-id="' + m.id + '">' + ic('table') + ' Google Sheets</button>' : '';
  if (gs && googleOn()) GG.preload();
  // Asked for one file (a PDF, say): that download is the main button and the only one.
  const buttons = f ? dl(f[0], f[1], true) + '<button class="mini" data-act="out-open" data-id="' + m.id + '">' + ic('panelR') + ' Open</button>' + gs
    : (gmain ? gs : '') + '<button class="mini' + (gmain ? '' : ' primary') + '" data-act="out-open" data-id="' + m.id + '">' + ic('panelR') + ' Open</button>' + dl('office', k[2]) + (o.kind === 'sheet' ? dl('csv', 'CSV') : dl('pdf', 'PDF')) +
      (m.paper && m.paper.outline ? dl('latex', 'LaTeX') : '') + (gmain ? '' : gs);
  const kindName = m.paper ? 'Paper' : f && !(o.kind === 'slides' && o.file === 'pdf') ? f[2] : f ? 'Slides · PDF' : k[1];
  return '<div class="outcard"><span class="oc-ic">' + ic(k[0]) + '</span><div class="oc-t"><b>' + esc(o.title) + '</b><small>' + esc(kindName) + ' · ' + esc(meta) + '</small></div>' +
    '<div class="oc-act">' + buttons + '</div></div>' + (m.google && m.google.sheet ? googleMadeHTML([['Open the Google Sheet', m.google.sheet.url]]) : '');
}
// ---- Google Forms and Sheets (engine/google.js, engine/gforms.js). With the server's GOOGLE_CLIENT_ID the person
// signs in with Google and the file is made in their own Drive; without it (or in the desktop app, where Google's
// sign-in window can't open) Forge gives the no-setup way: an Apps Script for forms, an Excel file for sheets.
// ---- Agent mode's interactive cards (engine/cards.js): a brief before writing, options, quizzes, plans.
function setCard(msg, card) {
  msg.card = { kind: card.kind, spec: card.spec, st: card.st || {} };
  msg.a2ui = A2.applyMessages(null, A2.checkMessages(CD.cardA2ui(msg.card)).messages, 'forge').state;
}
// Only a short first request for something new gets a brief; "just write it" in the request skips it.
function needsBrief(chat, msg, ask) {
  if (chat.mode !== 'agent' || !ask || (ask.kind !== 'document' && ask.kind !== 'slides')) return false;
  const before = chat.messages.slice(0, chat.messages.indexOf(msg)), um = before.filter(m => m.role === 'user').pop();
  if (!um || um.briefOf || um.action || um.shot) return false;
  if (before.some(m => m.role === 'ai' && (m.output || m.card || m.form || m.liveApp))) return false;   // a follow-up to something made here
  if (/\b(just write|no questions|don'?t ask|without asking|skip the questions|right away)\b/i.test(um.text)) return false;
  return um.text.trim().split(/\s+/).length <= 40;
}
function briefSystem(ask) {
  const what = ask.kind === 'slides' ? 'slides' : ask.short ? 'a short document' : 'a document';
  return 'You are Forge. The user asked for ' + what + '. Before writing, ask them for the few details that change the result most. ' +
    'Reply with ONE short sentence, then ONE ```brief block of JSON: {"title": "A few details first", "questions": [...]} with 3 to 6 questions, each ' +
    '{"title": "...", "type": "choice" | "checkboxes" | "dropdown" | "short" | "paragraph" | "date", "options": ["..."], "required": false}. ' +
    'Prefer choice questions with 3 to 5 sensible options, so the person clicks instead of typing; end with one optional paragraph question for anything else. ' +
    'For an invoice, receipt, certificate, resume, letter or anything built from exact facts, ask for those facts instead (names, dates, items with amounts, addresses), with short or paragraph questions, and mark the essential ones required. ' +
    'Never ask about what the user already said, and never ask for passwords, card or bank details or ID numbers. Write nothing else: the ' + what.replace(/^a /, '') + ' is written after they answer.';
}
// A button on one of these cards: checking a quiz or flipping a card stays here; a pick or the brief's answers go
// to the agent as the next message. False: not one of Forge's own actions.
function cardAct(chat, m, a) {
  const c = m.card, ctx = a.context || {}, s = m.a2ui && m.a2ui.s[a.surfaceId];
  const data = (s && s.data) || {}, redraw = () => { setCard(m, c); renderMsg(chat, m); scheduleSave(); };
  switch (a.name) {
    case 'brief_submit': c.st = { answers: data.answers || {}, sent: true }; redraw(); sendNow(CD.briefMessage(c.spec, c.st.answers), { briefOf: m.briefFor || { kind: 'document' } }, chat); return true;
    case 'brief_skip': c.st = { answers: data.answers || {}, sent: true }; redraw(); sendNow('Just write it with sensible choices.', { briefOf: m.briefFor || { kind: 'document' } }, chat); return true;
    case 'pick': { const i = +ctx.option; if (c.spec.options && c.spec.options[i]) sendNow(CD.pickMessage(c.spec, i), {}, chat); return true; }
    case 'quiz_check': c.st = { answers: data.answers || {}, checked: true }; redraw(); return true;
    case 'quiz_again': c.st = {}; redraw(); return true;
    case 'quiz_more': sendNow(CD.quizMoreMessage(c.spec, c.st.answers), {}, chat); return true;
    case 'flip': c.st = Object.assign({}, c.st, { flipped: Object.assign({}, c.st.flipped, { [+ctx.card]: true }) }); redraw(); return true;
    case 'flip_all': c.st = Object.assign({}, c.st, { flipped: Object.fromEntries((c.spec.cards || []).map((_, i) => [i, true])) }); redraw(); return true;
    case 'plan_doc': sendNow('Write this plan as a document I can download, with every day, stop, time and cost.', {}, chat); return true;
  }
  return false;
}
// ---- Agent mode's tools: online MCP servers (Settings → Tools; engine/mcp.js). Forge's server makes the calls, so
// they work the same on the web and in the desktop app when signed in. Every call is shown first; it runs only when
// the person allows it (or always allows a read-only tool).
const MCP = { servers: [], loaded: false, max: 10, busy: '', err: '', addErr: '', form: null, open: {} };
const mcpOn = () => !!(hooks.api && hooks.api.mcpServers) && !catalog.noAccount && catalog.allow_mcp !== false;
async function loadMcp() {
  if (!mcpOn()) { MCP.servers = []; return; }
  try { const r = await hooks.api.mcpServers(); MCP.servers = r.servers || []; MCP.max = r.max || 10; MCP.loaded = true; MCP.err = ''; }
  catch (e) { MCP.err = 'Couldn\'t load your tools: ' + ((e && e.message) || e); }
}
function mcpSet(row) { const i = MCP.servers.findIndex(s => s.id === row.id); if (i >= 0) MCP.servers[i] = row; else MCP.servers.push(row); }
const mcpRedraw = () => { if (keyForm.tab === 'tools' && $('#settingsModal').classList.contains('open')) renderKeys(); };
function toolsPaneHTML() {
  let h = '<div><h4>Tools</h4><p>Connect online MCP servers, such as GitHub, so Agent mode can use their tools. Forge\'s server makes the calls, so tools work the same on the web and in the desktop app. ' +
    'Every call is shown to you first and runs only when you allow it.</p></div>';
  if (catalog.noAccount || !(hooks.api && hooks.api.mcpServers)) return h + '<div class="kd-warn">Tools need a Forge account. Sign in to connect them.</div>';
  if (catalog.allow_mcp === false) return h + '<div class="kd-warn">The admin of this Forge server turned tools off.</div>';
  if (MCP.err) h += '<div class="kd-warn">' + esc(MCP.err) + '</div>';
  h += MCP.servers.map(mcpServerHTML).join('');
  return h + (MCP.servers.length < MCP.max ? mcpFormHTML() : '<div class="kd-warn">You can connect up to ' + MCP.max + ' servers. Remove one to add another.</div>');
}
function mcpServerHTML(s) {
  const busy = MCP.busy === s.id, dis = busy ? ' disabled' : '', open = !!MCP.open[s.id];
  let h = '<div class="kd-card mcp-srv' + (s.enabled ? '' : ' off') + '"><div class="mcp-row"><div class="mcp-name"><b>' + esc(s.name) + '</b><small>' + esc(hostOf(s.url) || s.url) + ' · ' +
    plural(s.tools.length, 'tool') + ' · ' + (s.token ? 'token ••••' + esc(s.last4) : 'no token') + '</small></div><div class="mcp-acts">' +
    '<button class="mini' + (s.enabled ? ' primary' : '') + '" data-act="mcp-toggle" data-id="' + s.id + '"' + dis + ' title="' + (s.enabled ? 'On: Agent mode can use it. Click to turn off.' : 'Off: Agent mode won\'t use it. Click to turn on.') + '">' + (s.enabled ? 'On' : 'Off') + '</button>' +
    '<button class="mini ghost" data-act="mcp-refresh" data-id="' + s.id + '"' + dis + ' title="Read its tools again">' + (busy ? '<span class="spin"></span>' : ic('refresh')) + '</button>' +
    '<button class="mini ghost" data-act="mcp-remove" data-id="' + s.id + '"' + dis + ' title="Remove this server and its token">' + ic('trash') + '</button></div></div>' +
    '<button class="mcp-more" data-act="mcp-open" data-id="' + s.id + '">' + (open ? 'Hide' : 'Show') + ' its tools</button>';
  if (open) h += '<ul class="mcp-tools">' + s.tools.map(t => '<li><div><code>' + esc(t.name) + '</code>' + (t.description ? '<small>' + esc(t.description) + '</small>' : '') + '</div>' +
    (MC.canAlways(t) ? '<button class="mini' + ((s.allowed || []).includes(t.name) ? ' primary' : ' ghost') + '" data-act="mcp-always" data-id="' + s.id + '" data-tool="' + esc(t.name) + '"' + dis +
      ' title="It only reads, so you can let it run without asking">' + ((s.allowed || []).includes(t.name) ? ic('check') + ' Always allowed' : 'Always allow') + '</button>'
      : '<span class="mcp-asks" title="It can change or send something, so Forge asks every time">Asks every time</span>') + '</li>').join('') + '</ul>';
  return h + '</div>';
}
function mcpFormHTML() {
  const f = MCP.form || {}, adding = MCP.busy === 'add';
  const inp = (id, label, v, ph, type) => '<div class="field"><label for="' + id + '">' + label + '</label><div class="row"><input id="' + id + '" type="' + (type || 'text') + '" value="' + esc(v || '') + '" placeholder="' + esc(ph) +
    '" autocomplete="off" spellcheck="false" maxlength="' + (id === 'mcpToken' ? 4096 : id === 'mcpUrl' ? 2000 : 60) + '">' + (type === 'password' ? '<button class="btn" data-act="show-key" data-for="' + id + '">Show</button>' : '') + '</div></div>';
  return '<div class="kd-card mcp-add"><b>Connect a server</b>' + inp('mcpName', 'Name', f.name, 'GitHub') + inp('mcpUrl', 'Address', f.url, 'https://api.githubcopilot.com/mcp/') +
    inp('mcpToken', 'Token <span class="opt">optional</span>', f.token, 'Sent as Authorization: Bearer …', 'password') +
    '<details class="mcp-adv"' + (f.header ? ' open' : '') + '><summary>Send the token in another header</summary>' + inp('mcpHeader', 'Header name', f.header, 'X-API-Key') + '</details>' +
    (MCP.addErr ? '<div class="kd-warn">' + esc(MCP.addErr) + '</div>' : '') +
    '<div class="mcp-go"><button class="btn primary" data-act="mcp-add"' + (adding ? ' disabled' : '') + '>' + (adding ? '<span class="spin"></span> Connecting…' : ic('plus') + ' Connect') + '</button></div>' +
    '<p class="mcp-help">Forge connects and reads the server\'s tools before saving it. Example: GitHub\'s server is <code>https://api.githubcopilot.com/mcp/</code> with a GitHub personal access token. ' +
    'Servers that only let you sign in through a browser window (OAuth) can\'t be added yet. The token is encrypted on the Forge server and never shown again.</p></div>';
}
async function mcpAdd() {
  const val = id => ($('#' + id) ? $('#' + id).value.trim() : '');
  const f = MCP.form = { name: val('mcpName'), url: val('mcpUrl'), token: val('mcpToken'), header: val('mcpHeader') };
  if (!f.name || !f.url) { MCP.addErr = 'Enter a name and the server\'s address.'; mcpRedraw(); return; }
  MCP.busy = 'add'; MCP.addErr = ''; mcpRedraw();
  try {
    const row = await hooks.api.mcpAdd(f);
    mcpSet(row); MCP.form = null; MCP.open[row.id] = true;
    toast('Connected ' + row.name + ': ' + plural(row.tools.length, 'tool') + '.', 3000);
  } catch (e) { MCP.addErr = (e && e.message) || String(e); }
  finally { MCP.busy = ''; mcpRedraw(); }
}
async function mcpChange(id, change) {
  const s = MCP.servers.find(x => x.id === id);
  if (!s || MCP.busy) return;
  MCP.busy = id; mcpRedraw();
  try { mcpSet(await hooks.api.mcpPatch(id, change(s))); MCP.err = ''; } catch (e) { MCP.err = (e && e.message) || String(e); }
  finally { MCP.busy = ''; mcpRedraw(); }
}
async function mcpRefresh(id) {
  if (MCP.busy) return;
  MCP.busy = id; mcpRedraw();
  try { const row = await hooks.api.mcpRefresh(id); mcpSet(row); MCP.err = ''; toast(row.name + ': ' + plural(row.tools.length, 'tool') + '.', 2500); }
  catch (e) { MCP.err = (e && e.message) || String(e); }
  finally { MCP.busy = ''; mcpRedraw(); }
}
async function mcpRemove(id) {
  const s = MCP.servers.find(x => x.id === id);
  if (!s || MCP.busy || !confirm('Remove ' + s.name + ' from Forge? Its saved token is deleted too.')) return;
  MCP.busy = id; mcpRedraw();
  try { await hooks.api.mcpRemove(id); MCP.servers = MCP.servers.filter(x => x.id !== id); MCP.err = ''; } catch (e) { MCP.err = (e && e.message) || String(e); }
  finally { MCP.busy = ''; mcpRedraw(); }
}
// The model asked for a tool (a ```tool block): show the call, wait for the person's answer, run it, and let the model
// answer again with the result. Up to MC.MAX_CALLS calls; after that it has to answer without tools.
async function toolLoop(ctx, o) {
  const chat = ctx.chat, msg = ctx.msg, turns = o.history.slice();
  for (let n = 0; n <= MC.MAX_CALLS; n++) {
    const call = MC.parseCall(msg.text, MCP.servers);
    if (!call) return;
    const said = msg.text, step = { id: uid(), lead: MC.visibleText(said), status: 'waiting' };
    if (call.error) Object.assign(step, { server: '?', name: 'Tool', tool: '?', status: 'error', error: call.error });
    else Object.assign(step, { sid: call.server.id, server: call.server.slug, name: call.server.name, tool: call.tool.name, args: call.args, always: MC.canAlways(call.tool) });
    if (n === MC.MAX_CALLS && step.status === 'waiting') Object.assign(step, { status: 'error', error: 'That was too many tool calls for one answer.' });
    (msg.tools = msg.tools || []).push(step);
    msg.text = '';
    renderMsg(chat, msg);
    if (step.status === 'waiting') {
      if (MC.isAllowed(call.server, call.tool)) step.answer = 'once';
      else { scheduleSave(); while (!step.answer) { await sleep(150); ctx.check(); } }
      if (step.answer === 'deny') step.status = 'denied';
      else await runTool(ctx, step, call);
    }
    renderMsg(chat, msg); scheduleSave();
    turns.push({ role: 'assistant', content: said }, { role: 'user', content: MC.resultMessage(step) });
    await streamAnswer(ctx, { system: o.system, messages: turns, apiId: o.apiId, compact: true, label: 'Writing the answer' });
  }
  if (MC.writesCall(msg.text)) msg.text = MC.visibleText(msg.text);   // it still wanted a tool: show what it said
}
async function runTool(ctx, step, call) {
  if (step.answer === 'always' && step.always) {   // remember it for this read-only tool (best effort)
    const s = call.server, allowed = (s.allowed || []).concat(step.tool);
    hooks.api.mcpPatch(s.id, { allowed: allowed }).then(mcpSet).catch(() => {});
    s.allowed = allowed;
  }
  step.status = 'running'; renderMsg(ctx.chat, ctx.msg);
  const sS = addStep(ctx, { label: 'Using ' + step.name, detail: step.tool });
  try {
    const r = await hooks.api.mcpCall(step.sid, step.tool, step.args);
    ctx.check();
    if (r.ok || r.is_error) Object.assign(step, { status: 'done', result: r.text || '', isError: !!r.is_error, truncated: !!r.truncated, ms: r.ms });
    else Object.assign(step, { status: 'error', error: r.error || 'The tool failed.' });
  } catch (e) {
    if (e === CANCEL || ctx.cancelled) { step.status = 'stopped'; throw CANCEL; }
    Object.assign(step, { status: 'error', error: (e && e.message) || String(e) });
  }
  endStep(ctx, sS, step.status === 'done' && !step.isError ? undefined : 'error');
}
function toolAnswer(chat, t) {
  const m = chat.messages.find(x => x.id === t.dataset.id), step = m && (m.tools || []).find(x => x.id === t.dataset.step);
  if (!step || step.status !== 'waiting' || step.answer || !(chat.running && chat.running.msg === m)) return;
  step.answer = t.dataset.act === 'tool-deny' ? 'deny' : t.dataset.act === 'tool-always' && step.always ? 'always' : 'once';
  renderMsg(chat, m);
}
function toolStepsHTML(chat, m, running) {
  return m.tools.map(st => {
    const waiting = st.status === 'waiting' && running && !st.answer, stopped = (st.status === 'waiting' || st.status === 'running') && !running;
    const label = waiting ? 'Waiting for you' : stopped || st.status === 'stopped' ? 'Stopped before it ran' : st.status === 'running' || (st.status === 'waiting' && st.answer) ? 'Running…'
      : st.status === 'denied' ? 'You said no' : st.status === 'error' ? 'Failed' : st.isError ? 'The tool reported an error' : 'Done' + (st.ms != null ? ' · ' + (st.ms / 1000).toFixed(1) + ' s' : '');
    const cls = waiting ? 'wait' : st.status === 'done' && !st.isError ? 'ok' : st.status === 'error' || st.isError ? 'err' : '';
    let h = '<div class="tool-step ' + cls + '"><div class="ts-head">' + ic('wrench') + '<b>' + esc(st.name || st.server) + '</b><code>' + esc(st.tool) + '</code><span class="ts-st">' +
      (st.status === 'running' && running ? '<span class="spin"></span> ' : '') + esc(label) + '</span></div>';
    if (st.lead) h += '<div class="ts-lead">' + inlineMd(st.lead) + '</div>';
    if (st.args) h += '<details class="ts-more"' + (waiting ? ' open' : '') + '><summary>What it sends</summary><pre>' + esc(MC.argsText(st.args)) + '</pre></details>';
    if (waiting) h += '<div class="ts-acts"><button class="mini primary" data-act="tool-allow" data-id="' + m.id + '" data-step="' + st.id + '">' + ic('check') + ' Allow</button>' +
      (st.always ? '<button class="mini ghost" data-act="tool-always" data-id="' + m.id + '" data-step="' + st.id + '" title="It only reads: don\'t ask again for this tool">Always allow</button>' : '') +
      '<button class="mini ghost" data-act="tool-deny" data-id="' + m.id + '" data-step="' + st.id + '">' + ic('x') + ' Deny</button></div>';
    if (st.status === 'done') h += '<details class="ts-more"><summary>What it returned' + (st.truncated ? ' (cut)' : '') + '</summary><pre>' + esc(String(st.result || '(empty)').slice(0, 4000)) + '</pre></details>';
    if (st.status === 'error') h += '<div class="ts-err">' + esc(st.error || 'The tool failed.') + '</div>';
    return h + '</div>';
  }).join('');
}
const googleOn = () => !!catalog.google_client_id && !DK.enabled;
let gDlg = {};   // what the Google dialog on screen is about: {script, sheet, fallback}
function formCardHTML(m) {
  const f = m.form, on = googleOn();
  if (on) GG.preload();
  const buttons = (on ? '<button class="mini primary" data-act="g-form" data-id="' + m.id + '">' + ic('list') + ' Create Google Form</button>' : '') +
    '<button class="mini' + (on ? '' : ' primary') + '" data-act="g-script" data-id="' + m.id + '">' + ic(on ? 'code' : 'list') + (on ? ' Apps Script' : ' Make it in Google Forms') + '</button>' +
    '<button class="mini ghost" data-act="g-copy-form" data-id="' + m.id + '">' + ic('copy') + ' Copy</button>';
  return '<div class="outcard"><span class="oc-ic">' + ic('list') + '</span><div class="oc-t"><b>' + esc(f.title) + '</b><small>Form · ' + esc(plural(f.questions.length, 'question')) + '</small></div>' +
    '<div class="oc-act">' + buttons + '</div></div>' +
    (m.google && m.google.form ? googleMadeHTML([['Open the form to share', m.google.form.url], ['Edit in Google Forms', m.google.form.editUrl]]) : '');
}
function googleMadeHTML(links) {
  return '<div class="g-made">' + ic('check') + '<span>Made in your Google Drive:</span>' +
    links.map(l => '<a href="' + esc(l[1]) + '" target="_blank" rel="noopener">' + esc(l[0]) + ' ' + ic('external') + '</a>').join('') + '</div>';
}
function googleDialog(title, sub, body, state) {
  modalKind = 'google'; gDlg = state || {};
  $('#shareTitle').textContent = title;
  $('#shareSub').textContent = sub || '';
  $('#shareBody').innerHTML = '<div class="g-dlg">' + body + '</div>';
  $('#shareModal').classList.add('open');
  const b = $('#shareBody .btn.primary'); if (b) b.focus();
}
const gLink = (url, label, primary) => '<a class="btn' + (primary ? ' primary' : '') + '" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(label) + ' ' + ic('external') + '</a>';
// The button shows it's working; a failure says why, with the no-setup way one click away. While Google's sign-in
// window is open the button stays pressable: pressing it again starts a fresh sign-in (the window may have been
// closed without the page being told).
const gRuns = {};
async function googleRun(btn, label, work, fallback) {
  if (btn.disabled) return;
  const key = btn.dataset.act + ':' + (btn.dataset.id || ''), run = gRuns[key] = (gRuns[key] || 0) + 1;
  const cur = () => $('[data-act="' + btn.dataset.act + '"]' + (btn.dataset.id ? '[data-id="' + btn.dataset.id + '"]' : '')) || btn;
  const show = (html, off) => { const b = cur(); b.innerHTML = html; b.disabled = !!off; };
  const before = btn.innerHTML;
  try {
    if (!GG.signedIn(catalog.google_client_id)) {
      show('<span class="spin"></span> Waiting for Google sign-in…');
      await GG.signIn(catalog.google_client_id);
      if (run !== gRuns[key]) return;
    }
    show('<span class="spin"></span> ' + esc(label), true);
    await work();
  } catch (e) {
    if (e && e.kind === 'superseded') return;   // pressed again: the newer run carries on
    const msg = (e && e.message) || String(e);
    if (e && e.kind === 'signin' && /cancelled|closed|didn't finish/.test(msg)) toast(msg, 3500);
    else googleDialog('Couldn\'t make it in Google', '', '<p class="g-err">' + ic('alert') + '<span>' + esc(msg) + '</span></p>' +
      '<p>You can still make it the no-setup way, by hand in your own Google account.</p>' +
      '<div class="g-act"><button class="btn primary" data-act="g-fallback">Use the no-setup way</button><button class="btn" data-act="close-share">Close</button></div>', { fallback: fallback });
  } finally {
    if (run === gRuns[key]) show(before, false);
  }
}
function googleSheet(chat, sheet, btn, m) {
  if (!sheet) return;
  if (!googleOn()) { sheetImportDialog(sheet); return; }
  googleRun(btn, 'Making the Google Sheet…', async () => {
    const r = await GG.createSheet(catalog.google_client_id, sheetForExport(sheet, 2));
    if (m) { m.google = Object.assign({}, m.google, { sheet: { url: r.url, at: Date.now() } }); renderMsg(chat, m); }
    else { sheet.google = r.url; if (isCur(chat)) renderWorkspace(); }
    scheduleSave();
    googleDialog('Your Google Sheet is ready', '', '<p><b>' + esc(sheet.title || 'Spreadsheet') + '</b> is now a Google Sheet in your Google Drive. Only you can see it until you share it from Google Sheets.</p>' +
      '<div class="g-act">' + gLink(r.url, 'Open the Google Sheet', true) + '</div>');
  }, () => sheetImportDialog(sheet));
}
function googleForm(chat, m, btn) {
  if (!googleOn()) { formScriptDialog(m.form); return; }
  googleRun(btn, 'Making the Google Form…', async () => {
    const r = await GG.createForm(catalog.google_client_id, m.form);
    m.google = Object.assign({}, m.google, { form: { url: r.url, editUrl: r.editUrl, at: Date.now() } });
    renderMsg(chat, m); scheduleSave();
    googleDialog('Your Google Form is ready', '', '<p><b>' + esc(m.form.title) + '</b> is now a Google Form in your Google Drive, with ' + esc(plural(m.form.questions.length, 'question')) + '. ' +
      'Send the share link to the people who should fill it in. Their answers collect in Google Forms (the Responses tab), where you can also link a Google Sheet.</p>' +
      '<div class="g-act">' + gLink(r.url, 'Open the form to share', true) + gLink(r.editUrl, 'Edit in Google Forms') + '</div>');
  }, () => formScriptDialog(m.form));
}
function formScriptDialog(form) {
  const script = GF.appsScript(form);
  googleDialog('Make “' + shorten(form.title, 40) + '” in Google Forms', 'No setup needed: a short script makes the form in your own Google account.',
    '<ol class="g-steps"><li>Press <b>Copy the script</b>.</li>' +
    '<li>Press <b>Open Apps Script</b> (sign in to Google if asked). Delete what\'s in the editor and paste.</li>' +
    '<li>Press <b>Run</b>. Google asks to let the script make forms in your account: allow it. Google may say it hasn\'t verified the app: it\'s your own script, so choose <b>Advanced</b>, then <b>Go to</b> the project.</li>' +
    '<li>Open the <b>Execution log</b> at the bottom: it has the link to share and the link to edit.</li></ol>' +
    '<pre class="g-script">' + esc(script) + '</pre>' +
    '<div class="g-act"><button class="btn primary" data-act="g-copy-script">' + ic('copy') + ' Copy the script</button>' + gLink('https://script.new', 'Open Apps Script') + '</div>' +
    '<p class="g-note">The script runs in your Google account, not in Forge, and only makes this one form.</p>', { script: script });
}
function sheetImportDialog(sheet) {
  googleDialog('Open “' + shorten(sheet.title || 'Spreadsheet', 40) + '” in Google Sheets', 'Google sign-in isn\'t set up on this Forge, so it goes as a file.',
    '<ol class="g-steps"><li>Press <b>Download the Excel file</b>.</li>' +
    '<li>Press <b>Open Google Sheets</b>, then the folder icon (<b>Open a file</b>), <b>Upload</b>, and pick the file.</li>' +
    '<li>In Google Sheets, <b>File → Save as Google Sheets</b> makes it a real Google Sheet.</li></ol>' +
    '<div class="g-act"><button class="btn primary" data-act="g-dl-xlsx">' + ic('download') + ' Download the Excel file</button>' + gLink('https://docs.google.com/spreadsheets/', 'Open Google Sheets') + '</div>', { sheet: sheet });
}
function outputOf(chat, m) {
  const ws = chat.ws, o = m.output;
  if (ws.outFrom === m.id) return { slides: ws.slides, title: ws.slidesTitle, sheet: ws.sheet, doc: ws.doc };   // keeps edits
  if (o.kind === 'slides') { const sl = parseSlides(m.text, o.footer); return { slides: sl, title: sl ? sl[0].title : o.title, doc: m.text }; }
  if (o.kind === 'sheet') return { sheet: sheetFrom(m.text) || parseTable(m.text), doc: m.text };
  return { doc: m.text };
}
function openOutput(chat, m) {
  const ws = chat.ws, o = outputOf(chat, m), k = OUTPUT_KINDS[m.output.kind];
  if (ws.outFrom !== m.id) {
    if (o.slides) { ws.slides = o.slides; ws.slideIdx = 0; ws.slidesTitle = o.title; }
    if (o.sheet) ws.sheet = o.sheet;
    if (m.output.kind === 'document') { ws.doc = o.doc; ws.docOther = m.kind === 'paper-check' || m.kind === 'paper-extra' ? m.id : null; }
    ws.outFrom = m.id;
  }
  openPane(); setTab(chat, k[3]); scheduleSave();
}
function downloadOutput(chat, m, fmt) {
  if (fmt === 'latex' && m.paper && m.paper.outline) { downloadLatex(m.paper); return; }
  const o = outputOf(chat, m), kind = m.output.kind;
  if (kind === 'slides' && o.slides) {
    const title = o.title || 'Slides';
    if (fmt === 'pdf') printPdf(slidesDocument(o.slides, title));
    else exportFile(() => exportPptx(o.slides, title), safeName(title, 'slides') + '.pptx');
  } else if (kind === 'sheet' && o.sheet) {
    if (fmt === 'csv') download(safeName(o.sheet.title, 'spreadsheet') + '.csv', sheetCSV(o.sheet), 'text/csv;charset=utf-8');
    else exportFile(() => exportXlsx(sheetForExport(o.sheet)), safeName(o.sheet.title, 'spreadsheet') + '.xlsx');
  } else if (o.doc) {
    if (fmt === 'pdf') printPdf(docDocument(o.doc));
    else exportFile(() => exportDocx(o.doc, docTitle(o.doc)), safeName(docTitle(o.doc), 'document') + '.docx');
  } else toast('Couldn\'t rebuild this from the answer');
}
// PDF: the browser's own print window, where "Save as PDF" is one of the printers.
function printPdf(html) {
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;left:-10000px;top:0;width:1100px;height:800px;border:0';
  f.onload = () => setTimeout(() => {
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('Couldn\'t open the print window'); }
    setTimeout(() => f.remove(), 60000);
  }, 300);
  f.srcdoc = html;
  document.body.appendChild(f);
  toast('In the print window, choose \u201cSave as PDF\u201d');
}
// A document page, the same in the Document tab, the PDF and the Word file (exportDocx):
// a dated ember line, a serif title over an ember rule, serif headings, dark table headers.
const DOC_CSS = `
.docpage figure.md-fig{margin:18px 0;break-inside:avoid}
.docpage figure.md-fig img{display:block;max-width:100%;height:auto;margin:0 auto}
.docpage figure.md-fig figcaption{font-size:13px;line-height:1.5;color:#57534E;margin-top:8px}
.docpage{background:#fff;color:#44403C;font:15px/1.65 Calibri,"Segoe UI",system-ui,sans-serif;text-align:left}
.docpage .dp-kick{font-size:10.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#E8552A;margin:0 0 10px}
.docpage h1{font:400 34px/1.15 Georgia,"Times New Roman",serif;color:#1C1917;margin:0 0 22px;padding-bottom:16px;border-bottom:2.5px solid #E8552A;letter-spacing:-.01em}
.docpage h2{font:400 23px/1.25 Georgia,"Times New Roman",serif;color:#1C1917;margin:30px 0 10px}
.docpage h3{font-size:16.5px;font-weight:700;color:#1C1917;margin:22px 0 6px}
.docpage h4{font-size:14.5px;font-weight:700;color:#E8552A;margin:18px 0 6px}
.docpage p{margin:0 0 12px}
.docpage strong{color:#1C1917;font-weight:700}
.docpage a{color:#C2410C;text-decoration:underline;text-decoration-color:#F2B8A2;text-underline-offset:2px}
.docpage ul,.docpage ol{margin:0 0 14px;padding-left:24px}
.docpage li{margin:0 0 5px;padding-left:4px}
.docpage ul>li::marker{content:"■  ";color:#E8552A;font-size:.7em}
.docpage ul ul>li::marker{content:"–  ";font-size:1em}
.docpage ol>li::marker{color:#E8552A;font-weight:700}
.docpage table{width:100%;border-collapse:collapse;margin:8px 0 18px;font-size:13.5px}
.docpage th{background:#1C1917;color:#fff;font-weight:700;text-align:left;padding:8px 10px}
.docpage td{padding:7px 10px;border-bottom:1px solid #E7E2DA}
.docpage tr:nth-child(even) td{background:#FAF7F2}
.docpage blockquote{margin:12px 0 16px;padding:2px 0 2px 16px;border-left:3px solid #E8552A;color:#78716C;font-style:italic}
.docpage code{font:13px Consolas,ui-monospace,monospace;background:#FAF7F2;padding:1px 5px;border-radius:4px;color:#1C1917}
.docpage pre{background:#FAF7F2;padding:12px 14px;border-radius:6px;white-space:pre-wrap;font:13px/1.5 Consolas,ui-monospace,monospace}
.docpage pre code{background:none;padding:0}
.docpage hr{border:0;border-top:1px solid #E7E2DA;margin:22px 0}
.docpage button,.docpage .code-head{display:none}
`;
function docPageHTML(doc, extra) {
  return '<div class="dp-kick">Made with Forge · ' + esc(longDate()) + '</div>' + md(doc) + (extra || '');
}
function docDocument(doc) {
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>' + esc(docTitle(doc)) + '</title><style>' + DOC_CSS +
    'body{margin:0;background:#fff}.docpage{max-width:700px;margin:40px auto;padding:0 28px}' +
    '@page{size:A4;margin:20mm 20mm 22mm;@bottom-center{content:counter(page) " / " counter(pages);font:10px Calibri,sans-serif;color:#78716C}}' +
    '@media print{html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}.docpage{margin:0;max-width:none;padding:0}h2,h3{break-after:avoid}tr,blockquote,pre{break-inside:avoid}}' +
    '</style></head><body><article class="docpage">' + docPageHTML(doc) + '</article></body></html>';
}

// ---------------------------------------------------------------- Code mode agent (plan section 8)
// A new project: the model writes a plan, the user approves it, then each step is its own request
// with the handoff context (goal, plan, FORGE.md, files, last error), so any model can continue
// where another stopped. An existing project: one request makes the change.
// FILE drafts show live in the editor and are saved when their block closes.
const TEMPLATE_NAMES = { static: 'HTML, CSS and JavaScript', 'react-express-sqlite': 'React + Express + SQLite', 'html-fastapi-sqlite': 'HTML + FastAPI + SQLite', 'react-express-postgres': 'React + Express + Postgres' };
const MAX_FIX = 3;   // automatic fix rounds per step (section 8.3)
const PV = { ready: false, building: false, bundled: false, started: false, testing: false };
let templatesP = null;
let interruptedRuns = [];
const loadTemplates = () => templatesP || (templatesP = import('./engine/templates.gen.js').then(m => m.default));
const lineCount = t => (t ? String(t).replace(/\n$/, '').split('\n').length : 0);
const fileText = (ws, p) => (ws.drafts && ws.drafts[p] != null ? ws.drafts[p] : ws.files[p] != null ? ws.files[p] : '');
const allPaths = ws => ws.order.filter(p => ws.files[p] != null).concat(Object.keys(ws.drafts || {}).filter(p => ws.files[p] == null));
const planFor = r => r.steps.map(x => ({ title: x.title, status: x.status, summary: x.summary }));
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));

// Run and step updates go to the server in the background, one after another, so the build
// never waits for them and a step's "done" can't overtake its "running".
const runQueues = new Map();
function serverRun(r, fn) {
  if (!r || !r.server) return;
  const next = (runQueues.get(r.id) || Promise.resolve()).then(fn)
    .catch(e => { if (typeof console !== 'undefined') console.warn('Run not saved to the server:', e && e.message); });
  runQueues.set(r.id, next);
}
// Checkpoints copy the files at once and upload in the background (sync.js keeps them in order).
function checkpointLater(chat, r) {
  Promise.resolve(hooks.checkpoint(chat, r && r.server ? r.id : null)).catch(() => {});
}
/** What a step or a change left undone, in words: files said to change but not written, and blocks that failed. */
function failureNote(failures) {
  const said = failures.filter(f => f.reason === 'claimed').map(f => f.path), other = failures.filter(f => f.reason !== 'claimed').map(f => f.path);
  const out = [];
  if (said.length) out.push('The answer says it changed ' + said.join(', ') + ', but the model wrote no change to ' + (said.length === 1 ? 'it' : 'them') + ', even after being asked again.');
  if (other.length) out.push(plural(other.length, 'change') + ' could not be applied: ' + other.join(', ') + '.');
  return out.join(' ');
}
function shortSummary(prose) {
  const t = String(prose || '').replace(/^(TEMPLATE|NAME):.*$/gim, '').replace(/\s+/g, ' ').trim();
  return t.length > 220 ? t.slice(0, 217).replace(/\s+\S*$/, '') + '…' : t;
}

// One request to the selected model. Returns {text, usage}.
async function streamModel(ctx, o) {
  const model = ctx.model, chat = ctx.chat, msg = ctx.msg;
  const apiId = model.mode === 'local' && model.provider !== 'openai' ? settings.ollamaModel : (model.model || model.mode);
  let text = '', usage = null;
  ctx.stopReason = null;
  const gen = (model.mode === 'local' || model.onPc ? localStream : gatewayStream)({
    model: model, apiId: apiId, system: o.system, purpose: 'code', runId: o.runId, step: o.step, docId: ctx.groupId,
    request: ctx.guardRequest, guardMsg: msg, chat: chat,
    messages: [{ role: 'user', content: o.prompt }], signal: ctx.ac.signal,
    onStop: r => { ctx.stopReason = r; },
    onUsage: u => { usage = u; },
    onOpen: () => { if (o.onOpen) o.onOpen(); },
    onInfo: (label, detail) => { if (o.onInfo) o.onInfo(label, detail); },
    onModel: label => { msg.modelLabel = label; ctx.modelLabel = label; (ctx.usedModels || (ctx.usedModels = new Set())).add(label); if (o.onModel) o.onModel(label); renderMsg(chat, msg); },
    onNotice: t => endStep(ctx, addStep(ctx, { label: 'Switched model', detail: t }))
  });
  for await (const d of gen) { ctx.check(); text += d; if (o.onDelta) o.onDelta(text); }
  return { text: text, usage: usage };
}

// One model answer. FILE and EDIT blocks are applied as soon as each one closes.
async function agentTurn(ctx, o) {
  const chat = ctx.chat, ws = chat.ws, msg = ctx.msg;
  const done = new Set(), segSteps = {}, failures = [], changed = [];
  const wait = addStep(ctx, { label: o.label, detail: 'Waiting for ' + sourceName(ctx.model) });
  let parsed = null, timer = null, latest = '';
  const touch = p => { if (!changed.includes(p)) changed.push(p); if (!ws.changed.includes(p)) ws.changed.push(p); };
  function apply(text, final) {
    const b = parseBlocks(text);
    b.segments.forEach((seg, i) => {
      if (seg.type !== 'file' && seg.type !== 'edit') return;
      const key = i + seg.type, name = seg.path || seg.rawPath || 'a file';
      let st = segSteps[key];
      if (!st) {
        if (wait.status === 'running') { wait.detail = ctx.modelLabel || ctx.model.name; endStep(ctx, wait); }
        st = segSteps[key] = addStep(ctx, { label: (seg.type === 'file' ? 'Writing ' : 'Editing ') + name, detail: '' });
        if (seg.type === 'file' && seg.path && !ctx.shownEditor && isCur(chat)) { ctx.shownEditor = true; if (ws.tab !== 'editor') setTab(chat, 'editor'); }
      }
      if (done.has(key)) return;
      if (!seg.closed && !final) {
        if (seg.type === 'file' && seg.path) { ws.drafts[seg.path] = seg.content; ws.active = seg.path; st.detail = lineCount(seg.content) + ' lines so far'; }
        return;
      }
      done.add(key);
      const fail = (reason, text) => { failures.push({ path: name, reason: reason, seg: i }); st.detail = text; st.status = 'error'; };
      if (!seg.path) { fail('bad_path', 'Skipped: not a safe file path'); return; }
      // Forge UI is the design kit every screen stands on: a model never rewrites or edits it.
      const kit = kitPaths(ws.files);
      if (kit && seg.path === kit.kit) { delete ws.drafts[seg.path]; st.detail = 'Kept as it is: the design kit is never changed (colours and fonts go in theme.css)'; st.status = 'done'; return; }
      if (seg.type === 'file') {
        delete ws.drafts[seg.path];
        if (!seg.closed) { fail('cut_off', 'The answer stopped before this file was finished. Not saved.'); return; }
        // A polish changes how things look; a rewrite that drops most of a long file throws features away.
        const was = ws.files[seg.path] != null ? lineCount(ws.files[seg.path]) : 0, now = lineCount(seg.content);
        if (o.polish && was >= 80 && now < was * 0.6) { fail('shrunk', 'Not saved: it would cut this file from ' + was + ' to ' + now + ' lines. Asking for edits instead.'); return; }
        ws.files[seg.path] = seg.content;
        if (!ws.order.includes(seg.path)) ws.order.push(seg.path);
        st.detail = lineCount(seg.content) + ' lines';
      } else {
        if (!seg.closed) { fail('cut_off', 'The answer stopped in the middle of this edit. Not applied.'); return; }
        if (ws.files[seg.path] == null) { fail('missing', 'This file does not exist'); return; }
        if (!seg.pairs.length) { fail('format', 'No changes in a form Forge can read. Asking again.'); return; }
        const r = applyEditBlock(ws.files[seg.path], seg.pairs);
        if (!r.ok) { fail(r.reason, r.reason === 'ambiguous' ? 'The text to replace matches more than one place' : 'The text to replace was not found'); return; }
        ws.files[seg.path] = r.content;
        st.detail = plural(seg.pairs.length, 'change');
      }
      touch(seg.path); ws.active = seg.path; st.status = 'done';
      scheduleSave();
    });
    parsed = b;
    liveEditor(chat);
    renderMsg(chat, msg);
  }
  let res;
  try {
    res = await streamModel(ctx, {
      system: o.system, prompt: o.prompt, runId: o.runId, step: o.step,
      onOpen: () => { wait.detail = 'Thinking · ' + (ctx.modelLabel || ctx.model.name); renderMsg(chat, msg); },
      onModel: label => { if (/^Thinking · /.test(wait.detail || '')) wait.detail = 'Thinking · ' + label; },
      onInfo: (label, detail) => { wait.detail = label + (detail ? ' · ' + detail : ''); renderMsg(chat, msg); },
      onDelta: text => {
        latest = text;
        if (o.onText) o.onText(text);
        if (!timer) timer = setTimeout(() => { timer = null; apply(latest, false); }, 70);
      }
    });
  } finally {
    clearTimeout(timer);
  }
  apply(res.text, true);
  // Text that still looks like a file block was written in a shape Forge can't read: ask again.
  if (parsed && UNREAD_BLOCK.test(parsed.prose)) {
    const names = Array.from(new Set((parsed.prose.match(/<<<\s*(?:FILE|EDIT)\s+path\s*=\s*["']?([^"'\s>]+)/g) || []).map(x => x.replace(/^.*=\s*["']?/, '')))).slice(0, 6);
    (names.length ? names : ['the files in your answer']).forEach(n => failures.push({ path: n, reason: 'format' }));
    const u = addStep(ctx, { label: 'Some files were not in a format Forge can read', detail: names.join(', ') || 'asking again' });
    endStep(ctx, u, 'error');
  } else if (bareCode(parsed)) {
    const p = fragmentFile(ws.files, parsed.segments.filter(s => s.type === 'text').map(s => s.text).join('\n'));
    failures.push({ path: p || 'the files you meant to change', reason: 'no_blocks' });
    endStep(ctx, addStep(ctx, { label: 'The answer was code with no file around it', detail: 'Nothing saved' + (p ? ' · it belongs in ' + p : '') + ' · asking again' }), 'error');
  }
  if (wait.status === 'running') { wait.detail = Object.keys(segSteps).length || o.expectChange === false ? '' : 'No file changes in this answer'; endStep(ctx, wait); }
  ws.drafts = {};
  return { text: res.text, prose: parsed ? parsed.prose : '', changed: changed, failures: failures, usage: res.usage, waitStep: wait };
}
// In the desktop app a project in a folder gets the code map and FIND / READ / LIST lookups
// (desktop-agent.js): an answer that asks for lookups gets the results and continues.
async function deskTurn(ctx, o) {
  const res = await agentTurn(ctx, o);
  if (!DK.enabled) return res;
  const out = await DK.agent.lookupRounds(ctx.chat, o, res, deskHelpers(ctx));
  ctx.dkText = (ctx.dkText || '') + '\n' + out.text;
  return out;
}
function deskHelpers(ctx, extra) {
  return Object.assign({
    turn: o => agentTurn(ctx, o),
    step: (label, detail) => addStep(ctx, { label: label, detail: detail || '' }),
    end: (st, status, detail) => { if (detail != null) st.detail = detail; endStep(ctx, st, status); },
    render: () => renderMsg(ctx.chat, ctx.msg),
    check: () => ctx.check(),
    signal: ctx.ac.signal
  }, extra || {});
}

// An answer plus up to MAX_FIX rounds that ask again for files whose blocks did not apply.
async function turnWithRetries(ctx, o) {
  if (DK.enabled) o = await DK.agent.prepare(ctx.chat, o);
  let res = await deskTurn(ctx, o);
  const out = { text: res.text, prose: res.prose, changed: res.changed.slice(), failures: [], firstFailures: [], tokensIn: 0, tokensOut: 0 };
  // A build step or a fix has to write something: an answer that changed no file at all is asked for again.
  // A change the person asked for, or one the answer says it made, too, unless the answer says nothing
  // needs to change (o.expectChange: true, false for a question, null when the request doesn't say).
  const NONE = 'the files for this request';
  const mustWrite = r => {
    if (out.changed.length || r.failures.length) return;
    if (o.mustChange) r.failures = [{ path: NONE, reason: 'no_change' }];
    else if (o.expectChange !== false && o.expectChange !== undefined && !saysNoChange(r.prose) && (o.expectChange === true || claimsChange(r.prose)))
      r.failures = [{ path: NONE, reason: claimsChange(r.prose) ? 'said_done' : 'not_done' }];
  };
  // Files the answer names as changed but wrote nothing for: asked for again by name.
  const missed = r => {
    if (!r.changed.length || r.failures.some(f => f.path === NONE)) return;
    missedFiles(r.prose, ctx.chat.ws.files, out.changed).forEach(x => { if (!r.failures.some(f => f.path === x.path)) r.failures.push({ path: x.path, reason: 'claimed' }); });
  };
  mustWrite(res); missed(res);
  out.failures = out.firstFailures = res.failures;
  const count = u => { if (u) { out.tokensIn += u.in || 0; out.tokensOut += u.out || 0; } };
  count(res.usage);
  for (let round = 1; res.failures.length && round <= MAX_FIX; round++) {
    const paths = Array.from(new Set(res.failures.map(f => f.path))), asked = res.failures.filter(f => f.reason === 'claimed').map(f => f.path);
    res = await deskTurn(ctx, { system: o.system, prompt: o.retry(editRetryPrompt(res.failures, o.request), paths.filter(p => p !== NONE)), runId: o.runId, step: o.step, polish: o.polish,
      label: (paths.length === 1 && paths[0] === NONE ? (res.failures[0].reason === 'said_done' ? 'Asking again: the answer said it made the change but wrote no files' : 'Asking again: the answer wrote no files')
        : res.failures.every(f => f.reason === 'claimed') ? 'Asking again for ' + plural(paths.length, 'file') + ' the answer said it changed but didn\'t'
        : 'Asking again for ' + plural(paths.length, 'file') + ' that did not apply') + ' · round ' + round + ' of ' + MAX_FIX });
    count(res.usage);
    res.changed.forEach(p => { if (!out.changed.includes(p)) out.changed.push(p); });
    mustWrite(res); missed(res);
    // Asked for by name and still not written: still missing, unless the answer says no change is needed.
    if (asked.length && !saysNoChange(res.prose)) asked.forEach(p => { if (!out.changed.includes(p) && !res.failures.some(f => f.path === p)) res.failures.push({ path: p, reason: 'claimed' }); });
    out.failures = res.failures;
  }
  return out;
}

// Planning answer: an intro, TEMPLATE: <id> and a checklist. Shown as a plan card to approve.
async function runPlan(ctx) {
  const chat = ctx.chat, m = ctx.msg, ws = chat.ws;
  m.kind = 'run'; m.run = null; m.text = '';
  // The plan and the whole build share one id, so on Forge Cloud the build counts as one prompt.
  const runId = ctx.groupId = uid();
  ctx.guardRequest = m.request;
  const s1 = addStep(ctx, { label: 'Making a plan', detail: 'Waiting for ' + sourceName(ctx.model) });
  m.streaming = true;
  const res = await streamModel(ctx, {
    system: planSystem({ tier: tierOf(ctx) }), prompt: planPrompt(m.request),
    onOpen: () => { s1.detail = 'Thinking · ' + (ctx.modelLabel || ctx.model.name); renderMsg(chat, m); },
    onModel: label => { if (/^Thinking · /.test(s1.detail || '')) s1.detail = 'Thinking · ' + label; },
    onInfo: (label, detail) => { s1.detail = label + (detail ? ' · ' + detail : ''); renderMsg(chat, m); },
    onDelta: t => { m.text = t; renderMsg(chat, m); }
  });
  m.streaming = false; m.text = res.text;
  const b = parseBlocks(res.text);
  if (!b.plan.length && b.files.some(f => f.closed && f.path)) {
    // The model skipped the plan and wrote the code: keep what it wrote.
    m.kind = 'edit';
    b.files.forEach(f => { if (f.closed && f.path) { ws.files[f.path] = f.content; if (!ws.order.includes(f.path)) ws.order.push(f.path); } });
    s1.detail = 'The model wrote the code straight away'; endStep(ctx, s1);
    setTab(chat, findEntry(ws.files) ? 'preview' : 'editor');
    scheduleSave();
    return;
  }
  if (b.name && chat.autoTitle === 'first') { chat.title = shorten(b.name, 48); chat.autoTitle = 'done'; renderHistory(); }
  let steps = b.plan.slice(0, 12).map(p => ({ title: p.title.slice(0, 300), status: 'todo' }));
  if (!steps.length) steps = [{ title: m.request.replace(/\s+/g, ' ').slice(0, 200), status: 'todo' }];
  const template = TEMPLATE_IDS.includes(b.template) ? b.template : 'react-express-sqlite';
  // A single-page site is written in one answer, so its HTML, CSS and JavaScript match each other.
  if (template === 'static' && steps.length > 1 && onePage(m.request, steps)) {
    const parts = steps.map(x => x.title), all = 'Build the whole page: ' + parts.join('; ');
    steps = [{ title: all.length > 300 ? all.slice(0, 299) + '…' : all, status: 'todo', parts: parts }];
  }
  s1.detail = plural(steps.length, 'step') + ' · ' + TEMPLATE_NAMES[template]; endStep(ctx, s1);
  const r = m.run = { id: runId, goal: m.request, template: template, status: 'planning', steps: steps, current: 0, server: false };
  renderMsg(chat, m); scheduleSave();
  createServerRun(chat, r);   // in the background, so Approve shows at once
}
/** True when the request and plan are about one page (one .html file, no "pages"). */
function onePage(request, steps) {
  const text = request + '\n' + steps.map(x => x.title).join('\n');
  const html = new Set((text.match(/\b[\w-]+\.html?\b/gi) || []).map(x => x.toLowerCase()));
  return html.size <= 1 && !/\b(pages|multi-?page|several screens)\b/i.test(text);
}
const runCreates = new Map();
function createServerRun(chat, r) {
  if (r.server) return Promise.resolve();
  if (!runCreates.has(r.id)) runCreates.set(r.id, doCreateServerRun(chat, r).finally(() => runCreates.delete(r.id)));
  return runCreates.get(r.id);
}
async function doCreateServerRun(chat, r) {
  const projectId = await hooks.ensureChat(chat);
  if (!projectId) return;   // offline: the run still works, only the server copy is missing
  try {
    await hooks.api.createRun({ id: r.id, chat_id: chat.id, project_id: projectId, goal: r.goal.slice(0, 20000), plan: r.steps.map(x => x.title) });
    r.server = true;
    scheduleSave();
  } catch (e) { /* keep going without the server copy */ }
}

// Build an approved plan, or continue a paused one at its current step.
async function runBuild(ctx) {
  const chat = ctx.chat, ws = chat.ws, m = ctx.msg, r = m.run;
  ctx.groupId = r.id;   // every answer of the build: one Forge Cloud prompt
  ctx.guardRequest = r.goal;
  const resumedAt = r.status === 'planning' ? -1 : r.current;
  r.status = 'running'; r.paused = null; r.editing = false; m.error = null; m.paused = null; m.summary = ''; m.note = null;
  ws.changed = []; ctx.recent = [];
  if (isCur(chat)) updateComposer();
  if (resumedAt >= 0) endStep(ctx, addStep(ctx, { label: 'Continuing at step ' + (Math.min(resumedAt, r.steps.length - 1) + 1) + ' of ' + r.steps.length, detail: ctx.model.name }));
  renderMsg(chat, m);
  await createServerRun(chat, r);
  try {
    if (!r.applied) await applyTemplate(ctx, r);
    if (!r.designed && hasKit(ws.files)) await designLook(ctx, r);
  } catch (e) { failStep(ctx, r, 0, e); throw e; }
  for (let i = 0; i < r.steps.length; i++) {
    if (r.steps[i].status === 'done' || r.steps[i].status === 'skipped') continue;
    try { await runStepAt(ctx, r, i, i === resumedAt); } catch (e) { failStep(ctx, r, i, e); throw e; }
  }
  r.current = r.steps.length;
  renderMsg(chat, m);
  const make = (req, recent) => handoff({ goal: r.goal, brief: true, template: r.template, files: ws.files, plan: planFor(r), request: req, recent: recent });
  keepKit(ws, r.design);
  const fin = await finalChecks(ctx, { system: fixSystem(kitOpts(ctx)), make: make, runId: r.server ? r.id : undefined });
  if (fin.previewErrors && !fin.previewErrors.length) {
    const tried = await testInPreview(ctx, { system: fixSystem(kitOpts(ctx)), make: make, runId: r.server ? r.id : undefined, goal: r.goal });
    if (tried) fin.tested = tried.text;
  }
  const tests = await deskTests(ctx, { system: fixSystem(kitOpts(ctx)), make: make, runId: r.server ? r.id : undefined });
  if (tests) fin.note = tests.text + (fin.note ? ' ' + fin.note : '');
  const ran = await deskApp(ctx, { system: fixSystem(kitOpts(ctx)), make: make, runId: r.server ? r.id : undefined });
  if (ran) fin.note = ran.text + (fin.note ? ' ' + fin.note : '');
  fin.look = await reviewLook(ctx, { make: make, runId: r.server ? r.id : undefined });
  if (fin.look && fin.look.note) fin.note = (fin.note ? fin.note + ' ' : '') + fin.look.note;
  if (fin.previewErrors && !fin.previewErrors.length && !(fin.look && fin.look.reverted)) await keepResultShot(ctx);
  r.status = 'done';
  serverRun(r, () => hooks.api.patchRun(r.id, { status: 'done', current_step: r.steps.length }));
  m.summary = runSummary(r, fin, hasKit(ws.files), ctx);
  scheduleSave();
  checkpointLater(chat, r);
}
async function applyTemplate(ctx, r) {
  const chat = ctx.chat, ws = chat.ws;
  const st = addStep(ctx, { label: 'Starting from ' + (TEMPLATE_NAMES[r.template] || r.template), detail: r.template === 'static' ? 'FORGE.md and README.md' : 'Loading the template' });
  const add = (p, c) => { if (ws.files[p] == null) { ws.files[p] = c; ws.order.push(p); } };
  if (r.template === 'static') {
    add('FORGE.md', staticForgeMd(r.goal));
    add('README.md', staticReadme(chat.title));
  } else {
    const all = await loadTemplates();
    ctx.check();
    const t = all[r.template] || all['react-express-sqlite'];
    Object.keys(t.files).forEach(p => add(p, t.files[p]));
    st.detail = plural(Object.keys(t.files).length, 'file') + ' · needs ' + t.needs;
    prefetchPreview(ws);   // React for the first preview downloads while the steps are written
    ws.active = ['frontend/src/App.jsx', 'frontend/index.html', 'backend/main.py', 'backend/app.js'].find(p => ws.files[p] != null) || ws.active;
  }
  // Forge UI: the design kit and a first theme, so the app looks finished whatever the model writes.
  const design = r.design || defaultDesign(r.goal), kf = kitFiles(r.template, design);
  Object.keys(kf).forEach(p => add(p, kf[p]));
  add('DESIGN.md', designMd(design, r.goal));
  keepKit(ws, design);
  ws.template = r.template; r.applied = true;
  endStep(ctx, st);
  if (isCur(chat)) setTab(chat, 'editor');
  scheduleSave();
  checkpointLater(chat, r);
}
async function runStepAt(ctx, r, i, resumed) {
  const chat = ctx.chat, ws = chat.ws, m = ctx.msg, st = r.steps[i], n = r.steps.length;
  if (DK.enabled) { await DK.beforeChange(chat, st.title); ctx.check(); }
  ctx.snapshot = { files: Object.assign({}, ws.files), order: ws.order.slice() };
  r.current = i; st.status = 'running'; st.error = null; st.note = null; ws.drafts = {};
  renderMsg(chat, m); scheduleSave();
  serverRun(r, () => hooks.api.patchRun(r.id, { status: 'running', current_step: i }).then(() => hooks.api.patchStep(r.id, i, { status: 'running' })));
  if (st.comment && !st.noteSent) { st.noteUsed = true; st.noteLater = false; }   // later notes on it are changes for after the build
  const extra = [resumed ? 'Resumed after a pause. Unfinished work on this step was thrown away, so do the whole step.' : '',
    st.comment && !st.noteSent ? 'The person added a note to this step. Follow it: ' + st.comment : '',
    st.parts ? 'This is the whole site in one answer: write every file complete (index.html, style.css and app.js), so every class, id and script matches. It covers:\n' + st.parts.map(x => '- ' + x).join('\n') : ''].filter(Boolean).join('\n');
  const res = await turnWithRetries(ctx, {
    system: stepSystem(Object.assign({ preview: r.template !== 'static' }, kitOpts(ctx))),
    label: 'Step ' + (i + 1) + ' of ' + n + ': ' + st.title, request: 'Do step ' + (i + 1) + ' of the plan: ' + st.title, mustChange: true,
    prompt: handoff({ goal: r.goal, brief: true, template: r.template, files: ws.files, plan: planFor(r), stepIndex: i, stepTitle: st.title, recent: ctx.recent, extra: extra }),
    retry: (req, paths) => handoff({ goal: r.goal, brief: true, template: r.template, files: ws.files, plan: planFor(r), request: req, recent: paths }),
    runId: r.server ? r.id : undefined, step: i
  });
  keepKit(ws, r.design);
  st.status = 'done'; st.summary = shortSummary(res.prose); st.files = res.changed;
  if (!res.changed.length) st.note = 'The model wrote no files for this step, even after being asked again.';
  else if (res.failures.length) st.note = failureNote(res.failures);
  ctx.recent = res.changed.concat(ctx.recent.filter(p => !res.changed.includes(p))).slice(0, 8);
  ctx.snapshot = null;
  renderMsg(chat, m); scheduleSave();
  serverRun(r, () => hooks.api.patchStep(r.id, i, { status: 'done', provider: String(ctx.model.provider || ctx.model.mode).slice(0, 64), model: String(ctx.modelLabel || ctx.model.name).slice(0, 128),
    files_changed: res.changed.slice(0, 500), tokens_in: res.tokensIn, tokens_out: res.tokensOut, error: st.note ? st.note.slice(0, 4000) : null }));
  checkpointLater(chat, r);
}
// ---------------------------------------------------------------- the design agents
const tierOf = ctx => modelTier(ctx.model, ctx.modelLabel);
const kitOpts = ctx => ({ kit: hasKit(ctx.chat.ws.files), tier: tierOf(ctx) });
/** Keep Forge UI, the theme and the fonts linked, whatever the model rewrote. */
function keepKit(ws, design) {
  const changed = ensureKit(ws.files, design);
  changed.forEach(p => { if (!ws.order.includes(p)) ws.order.push(p); });
  return changed;
}
// Designer: picks the theme, fonts and layout before any code, and writes DESIGN.md. If the
// model's answer is unusable, Forge picks a theme from the request, so the build always goes on.
async function designLook(ctx, r) {
  const chat = ctx.chat, ws = chat.ws, tier = tierOf(ctx);
  const st = addStep(ctx, { label: 'Designer · Picking the look', detail: 'Theme, fonts and layout' });
  // Design research (UI UX Pro Max data): what fits this kind of app, for the designer to use.
  const brief = await designBrief(r.goal);
  if (brief) { st.detail = 'Theme, fonts and layout · researched as ' + brief.product; renderMsg(chat, ctx.msg); }
  let design = defaultDesign(r.goal);
  try {
    const res = await streamModel(ctx, { system: designSystem({ tier: tier, fonts: briefFonts(brief) }), prompt: designPrompt(r.goal, r.steps, researchPrompt(brief, tier)), runId: r.server ? r.id : undefined,
      onInfo: (label, detail) => { st.detail = label + (detail ? ' · ' + detail : ''); renderMsg(chat, ctx.msg); }, onDelta: () => {} });
    design = parseDesign(res.text, r.goal);
  } catch (e) {
    if (e === CANCEL || ctx.cancelled) throw e;
    // A failed designer answer is not worth stopping for: the steps meet the same error if it lasts.
  }
  design = withResearch(design, brief, !design.fromModel);
  ctx.check();
  const k = kitPaths(ws.files);
  if (k) ws.files[k.theme] = themeCss(design);
  ws.files['DESIGN.md'] = designMd(design, r.goal);
  if (!ws.order.includes('DESIGN.md')) ws.order.push('DESIGN.md');
  keepKit(ws, design);
  r.design = design; r.designed = true;
  const t = THEMES[design.theme];
  st.detail = t.name + ' theme · ' + design.heading + (design.body !== design.heading ? ' and ' + design.body : '') + (design.fromModel ? '' : ' · picked by Forge') + (brief ? ' · researched as ' + brief.product : '');
  endStep(ctx, st);
  scheduleSave();
}
/** The files the reviewer most likely changes: the app's CSS and its main screens. */
function lookFiles(files) {
  return Object.keys(files).filter(p => /(^|\/)(App|app|style|styles|index|main)\.css$|(^|\/)(App\.[jt]sx|index\.html|app\.js)$|\/components\/[^/]+\.[jt]sx$/.test(p) && !/node_modules|dist\//.test(p)).slice(0, 8);
}
async function collectAudit(ctx) {
  const chat = ctx.chat, ws = chat.ws;
  if (!isCur(chat)) { const b = await bgOpen(ctx, true); return b ? b.audit : null; }
  ctx.pvBg = false;
  ws.pvAudit = null;
  ws.previewKey++;
  setTab(chat, 'preview');
  const t0 = Date.now();
  let readyAt = 0;
  for (;;) {
    await ctx.wait(200);
    if (!isCur(chat) || ws.tab !== 'preview') return null;
    if (ws.pvAudit) return ws.pvAudit;
    if (PV.building) { if (Date.now() - t0 > 60000) return null; continue; }
    if (PV.ready && !readyAt) readyAt = Date.now();
    if (readyAt && Date.now() - readyAt > (PV.bundled && !PV.started ? 48000 : 12000)) return null;
    if (!readyAt && Date.now() - t0 > 30000) return null;
  }
}
// The art director: a screenshot of the preview, looked at by a model that can see pictures, the way
// Antigravity checks its own work. Forge Cloud picks such a model itself; My key needs one by name.
function canLook(ctx) {
  const m = ctx.model || {};
  if (m.mode === 'mock') return true;
  if (m.mode === 'platform') return (catalog.platform.models || []).some(x => x.vision);
  if (m.mode === 'byok') return canSee(m.model);
  return false;
}
/** A screenshot of the preview as a JPEG data URL ({ url, width, height }), or null. */
function takeShot(ctx) {
  const f = checkFrame(ctx);
  if (!f) return Promise.resolve(null);
  const id = 'shot-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return new Promise(resolve => {
    let timer = null;
    const on = e => {
      const d = e.data;
      if (!d || d.forgePreview !== 1 || d.type !== 'shot' || d.id !== id || e.source !== f.contentWindow) return;
      const ok = typeof d.url === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(d.url) && d.url.length < 2700000;
      done(ok ? { url: d.url, width: +d.width || 0, height: +d.height || 0, map: Array.isArray(d.map) ? d.map.slice(0, 700) : [] } : null);
    };
    const done = v => { window.removeEventListener('message', on); clearTimeout(timer); resolve(v); };
    window.addEventListener('message', on);
    timer = setTimeout(() => done(null), 25000);
    f.contentWindow.postMessage({ forgeShot: id }, '*');
  });
}
/** The art director's findings: a list (empty when it looks good), or null when it could not look. */
async function lookAtPreview(ctx, o) {
  const chat = ctx.chat, msg = ctx.msg;
  const st = addStep(ctx, { label: 'Art director · Looking at the screenshot', detail: 'Taking a screenshot of the preview' });
  try {
    const shot = await takeShot(ctx);
    ctx.check();
    if (!shot) { st.detail = 'No screenshot this time, so only the checks count'; endStep(ctx, st); return null; }
    st.detail = 'Looking at it'; renderMsg(chat, msg);
    let text = '';
    const gen = gatewayStream({ model: ctx.model, system: lookSystem({ width: shot.width }), purpose: 'look', runId: o.runId, docId: ctx.groupId,
      chat: chat, guardMsg: msg, signal: ctx.ac.signal, messages: [{ role: 'user', content: lookPrompt(o.goal), images: [shot.url] }],
      onStop: () => {}, onOpen: () => {}, onNotice: () => {},
      onInfo: label => { st.detail = label; renderMsg(chat, msg); },
      onModel: label => { st.detail = 'Looking with ' + label; renderMsg(chat, msg); } });
    for await (const d of gen) { ctx.check(); text += d; }
    const items = parseLook(text);
    st.detail = items.length ? plural(items.length, 'thing') + ' to fix' : 'Looks good';
    endStep(ctx, st);
    return items;
  } catch (e) {
    if (e === CANCEL || ctx.cancelled) { if (st.status === 'running') endStep(ctx, st, 'stopped'); throw e; }
    st.detail = 'Skipped: ' + String((e && e.message) || 'the model could not look at it').slice(0, 160);   // the checks still count
    endStep(ctx, st);
    return null;
  }
}

// Reviewer: looks at the finished app (the code, the live preview and, with a model that can see, a
// screenshot) and polishes it. Small and standard models only fix what was found; large models always
// get a polish pass after a build (after a change, only what was found). A polish that breaks the checks
// or the preview is undone.
async function reviewLook(ctx, o) {
  const chat = ctx.chat, ws = chat.ws, tier = tierOf(ctx);
  if (!hasKit(ws.files) || ctx.cancelled || !findEntry(ws.files)) return null;
  const st = addStep(ctx, { label: 'Reviewer · Checking the look', detail: 'Opening the preview' });
  try {
    const audit = await collectAudit(ctx);
    const goal = (ctx.msg.run && ctx.msg.run.goal) || o.goal || '';
    const findings = styleFindings(ws.files, { goal: goal });
    (audit || []).forEach(x => {
      if (/no CSS uses them/.test(x) && findings.some(f => /no CSS defines them/.test(f))) return;
      if (!findings.some(f => sameTopic(f, x))) findings.push(x);
    });
    st.detail = (findings.length ? plural(findings.length, 'thing') + ' to polish' : 'Looks finished') + (audit ? '' : ' · the preview was not on screen');
    endStep(ctx, st);
    const seen = audit && canLook(ctx) ? await lookAtPreview(ctx, { runId: o.runId, goal: goal }) : null;
    (seen || []).forEach(x => findings.push('Seen in a screenshot of the preview: ' + x));
    if (!findings.length && (tier !== 'large' || o.change)) return { findings: [], looked: !!seen };
    const before = { files: Object.assign({}, ws.files), order: ws.order.slice() };
    const checksBefore = runChecks(ws.files).length, errsBefore = previewErrorTexts(ws).length;
    const res = await turnWithRetries(ctx, { system: reviewSystem({ tier: tier }), label: 'Reviewer · Polishing the look', runId: o.runId, polish: true,
      // It has findings to fix: an answer that only says it polished is asked for the files again.
      prompt: o.make(reviewPrompt(findings, { tier: tier }), lookFiles(ws.files)), retry: o.make, request: reviewPrompt(findings, { tier: tier }), expectChange: true });
    keepKit(ws, ctx.msg.run && ctx.msg.run.design);
    if (!res.changed.length) return { findings: findings, looked: !!seen };
    const errs = await collectPreviewErrors(ctx);
    if (runChecks(ws.files).length > checksBefore || (errs && errs.length > errsBefore)) {
      ws.files = before.files; ws.order = before.order; ws.drafts = {};
      if (isCur(chat)) renderWorkspace();
      endStep(ctx, addStep(ctx, { label: 'Reviewer · Undid the polish', detail: 'It broke something, so the app is kept as it was' }), 'error');
      return { findings: findings, reverted: true, looked: !!seen };
    }
    return { findings: findings, polished: true, looked: !!seen };
  } catch (e) {
    ws.drafts = {};
    ctx.msg.steps.forEach(x => { if (x.status === 'running') x.status = 'stopped'; });   // its fix steps too
    renderMsg(ctx.chat, ctx.msg);
    if (e === CANCEL || ctx.cancelled) return { note: 'You stopped the look review.' };
    const p = pauseFrom(e, { text: '' });
    if (!p) throw e;
    return { note: 'The look review stopped early: ' + p.message };
  }
}

// Pause (section 8.4): drop the step's unfinished work, put the step back to todo, keep the reason.
function failStep(ctx, r, i, e) {
  const chat = ctx.chat, ws = chat.ws, st = r.steps[i];
  if (ctx.snapshot) { ws.files = ctx.snapshot.files; ws.order = ctx.snapshot.order.filter(p => ws.files[p] != null); ctx.snapshot = null; }
  ws.drafts = {};
  if (st) st.status = 'todo';
  r.current = i;
  const cancelled = e === CANCEL || ctx.cancelled;
  const p = cancelled ? null : pauseFrom(e, { text: '' });
  if (cancelled) { r.status = 'stopped'; r.paused = null; }
  else if (p) { r.status = 'paused'; r.paused = { code: p.code, message: p.message, resets_at: p.resets_at }; }
  else { r.status = 'failed'; r.paused = { code: 'error', message: (e && e.message) || String(e) }; if (typeof console !== 'undefined') console.error(e); }
  const serverStatus = r.status === 'stopped' ? 'cancelled' : r.status;
  serverRun(r, () => hooks.api.patchRun(r.id, { status: serverStatus, paused_reason: p ? String(p.code).slice(0, 64) : cancelled ? 'stopped' : 'error', resets_at: (p && p.resets_at) || null, current_step: Math.min(i, 30) })
    .then(() => (st ? hooks.api.patchStep(r.id, i, { status: 'todo', error: r.paused ? String(r.paused.message).slice(0, 4000) : null }) : null)));
  scheduleSave();
  if (isCur(chat)) renderWorkspace();
}
// Checks before handover, then the browser preview. Each gets up to MAX_FIX fix rounds.
async function finalChecks(ctx, o) {
  const ws = ctx.chat.ws, out = { problems: [], previewErrors: null, note: '', stopped: false, checked: false };
  // A stop ends the checks. A model that stops answering in a fix round doesn't: the preview check still runs, so the
  // summary says what is wrong instead of skipping it. Nothing is left spinning either way.
  const early = e => {
    ws.drafts = {};
    ctx.msg.steps.forEach(s => { if (s.status === 'running') s.status = 'stopped'; });
    renderMsg(ctx.chat, ctx.msg);
    out.stopped = true;
    if (e === CANCEL || ctx.cancelled) { out.note = 'You stopped the final checks.'; return true; }
    const p = pauseFrom(e, { text: '' });
    if (!p) throw e;
    if (!out.note) out.note = 'The final checks stopped early: ' + p.message;
    return false;
  };
  try { out.problems = await checkAndFix(ctx, o); out.checked = true; } catch (e) {
    if (ws.checks) { out.problems = ws.checks.problems; out.checked = true; }   // checkAndFix ran the checks again before stopping
    if (early(e)) return out;
  }
  try { out.previewErrors = await previewAndFix(ctx, o); } catch (e) { if (early(e)) return out; }
  return out;
}
// Desktop app (plan 9.4): run the project's tests with the user's OK, fix what fails and run
// again, at most 3 rounds. Returns { ok, text } or null when there was nothing to run.
async function deskTests(ctx, o) {
  if (!DK.enabled || ctx.cancelled) return null;
  try {
    return await DK.agent.testLoop(ctx.chat, deskHelpers(ctx, {
      text: ctx.dkText || '',
      fix: (req, label) => turnWithRetries(ctx, { system: o.system, label: label, runId: o.runId, prompt: o.make(req, []), retry: o.make, request: req })
    }));
  } catch (e) {
    ctx.chat.ws.drafts = {};
    ctx.msg.steps.forEach(s => { if (s.status === 'running') s.status = 'stopped'; });
    if (e === CANCEL || ctx.cancelled) return { ok: false, text: 'You stopped the tests.' };
    const p = pauseFrom(e, { text: '' });
    if (!p) throw e;
    return { ok: false, text: 'The tests stopped early: ' + p.message };
  }
}
// Desktop app: install what the app needs, start it, check its page and API routes and its output,
// fix what fails and run it again (3 rounds). Returns { ok, text } or null when there is no app to run.
async function deskApp(ctx, o) {
  if (!DK.enabled || ctx.cancelled || !DK.agent.appLoop) return null;
  try {
    return await DK.agent.appLoop(ctx.chat, deskHelpers(ctx, {
      fix: (req, label) => turnWithRetries(ctx, { system: o.system, label: label, runId: o.runId, prompt: o.make(req, []), retry: o.make, request: req, mustChange: true })
    }));
  } catch (e) {
    ctx.chat.ws.drafts = {};
    ctx.msg.steps.forEach(s => { if (s.status === 'running') s.status = 'stopped'; });
    if (e === CANCEL || ctx.cancelled) return { ok: false, text: 'You stopped the app check.' };
    const p = pauseFrom(e, { text: '' });
    if (!p) throw e;
    return { ok: false, text: 'The app check stopped early: ' + p.message };
  }
}
// Did this change touch code the app runs (not only docs)?
const RUNS_CODE = p => !/\.(?:md|txt)$/i.test(p) && !/^(?:FORGE|DESIGN)\.md$/.test(p) && !/(^|\/)\.env\.example$/.test(p);
async function checkAndFix(ctx, o) {
  const ws = ctx.chat.ws;
  const st = addStep(ctx, { label: 'Checking the project', detail: 'imports, packages, ports, .env.example and README' });
  let problems = runChecks(ws.files);
  const found = problems.length;
  try {
    for (let round = 1; problems.length && round <= MAX_FIX; round++) {
      st.detail = plural(problems.length, 'problem') + ' found · fix round ' + round + ' of ' + MAX_FIX;
      renderMsg(ctx.chat, ctx.msg);
      await turnWithRetries(ctx, { system: o.system, label: 'Fixing what the checks found', runId: o.runId,
        prompt: o.make(checksPrompt(problems), problems.map(p => p.file).filter(Boolean)), retry: o.make, request: checksPrompt(problems), mustChange: true });
      problems = runChecks(ws.files);
    }
  } catch (e) {
    // The fix stopped (a stop, or the model stopped answering): say how things stand, then let the caller decide.
    problems = runChecks(ws.files);
    ws.checks = { at: Date.now(), problems: problems };
    st.detail = (problems.length ? plural(problems.length, 'problem') + ' left' : 'All checks pass') + ' · the fixing stopped early';
    endStep(ctx, st, problems.length ? 'error' : 'stopped');
    throw e;
  }
  ws.checks = { at: Date.now(), problems: problems };
  // The fixes show as steps under this one, so say what happened, not just "passed".
  st.detail = problems.length ? plural(problems.length, 'problem') + ' left · see the Run tab' : found ? plural(found, 'problem') + ' found and fixed · all checks pass now' : 'All checks passed';
  endStep(ctx, st, problems.length ? 'error' : 'done');
  return problems;
}
// ---------------------------------------------------------------- Tester: tries the app in the preview
/** Ask the preview's test runner (engine/runner.js) something: its answer, or null after `ms` or a stop. */
function askPreview(ctx, ask, type, ms) {
  const f = checkFrame(ctx);
  if (!f) return Promise.resolve(null);
  const id = type + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return new Promise(resolve => {
    let timer = null;
    const on = e => {
      const d = e.data;
      if (!d || d.forgePreview !== 1 || d.type !== type || d.id !== id || e.source !== f.contentWindow) return;
      done(d);
    };
    const done = v => { window.removeEventListener('message', on); ctx.ac.signal.removeEventListener('abort', stop); clearTimeout(timer); resolve(v); };
    const stop = () => done(null);
    window.addEventListener('message', on);
    ctx.ac.signal.addEventListener('abort', stop);
    timer = setTimeout(stop, ms);
    f.contentWindow.postMessage(Object.assign({ [type === 'outline' ? 'forgeOutline' : 'forgeTest']: id }, ask), '*');
  });
}
/** Run the checks in a fresh preview: the results, or null when the preview did not answer. */
async function runChecksInPreview(ctx, tests) {
  const errors = await collectPreviewErrors(ctx);   // a reload: every round starts from the same data
  ctx.check();
  if (errors == null) return { skip: 'the preview was not on screen' };
  if (errors.length) return { skip: 'the preview shows ' + plural(errors.length, 'error') };
  const steps = tests.reduce((n, t) => n + t.steps.length, 0);
  const ans = await askPreview(ctx, { tests: tests }, 'test', 15000 + steps * 5000);
  ctx.check();
  if (!ans || !Array.isArray(ans.results) || ans.results.length !== tests.length) return { skip: 'the preview did not answer' + (ans && ans.error ? ': ' + ans.error : '') };
  return { results: ans.results.map(r => ({ ok: !!(r && r.ok), steps: Array.isArray(r && r.steps) ? r.steps.map(x => ({ ok: !!(x && x.ok), why: String((x && x.why) || '').slice(0, 400) })) : [],
    errors: Array.isArray(r && r.errors) ? r.errors.map(x => String(x).slice(0, 300)) : [], page: String((r && r.page) || '').slice(0, 700) })) };
}
// The tester (like Antigravity's browser agent): a model writes a few checks of the main features as a person
// would do them, Forge does them in the preview, and what fails is fixed and tried again (2 rounds). What the
// checks add to the app is never kept. Returns { ok, text } or null when there was nothing to try.
async function testInPreview(ctx, o) {
  const chat = ctx.chat, ws = chat.ws, msg = ctx.msg;
  if (ctx.cancelled || !findEntry(ws.files)) return null;
  const st = addStep(ctx, { label: 'Tester · Trying the app in the preview', detail: 'Reading the page' });
  const skip = why => { st.detail = 'Skipped: ' + why; endStep(ctx, st); return null; };
  PV.testing = true;
  try {
    const errors = await collectPreviewErrors(ctx);
    ctx.check();
    if (errors == null) return skip('the preview was not on screen');
    if (errors.length) return skip('the preview shows errors');
    const ans = await askPreview(ctx, {}, 'outline', 6000);
    ctx.check();
    const outline = ans && ans.outline;
    if (!canTest(outline)) return skip(outline ? 'nothing on the page to try' : 'the preview did not answer');
    st.detail = 'Writing the checks'; renderMsg(chat, msg);
    let text = '';
    try {
      const res = await streamModel(ctx, { system: testerSystem(), runId: o.runId,
        prompt: testerPrompt({ goal: o.goal, focus: o.focus, outline: outline, code: screenCode(ws.files, tierOf(ctx) === 'small' ? 5000 : 9000) }),
        onInfo: (label, detail) => { st.detail = label + (detail ? ' · ' + detail : ''); renderMsg(chat, msg); }, onDelta: () => {} });
      text = res.text;
    } catch (e) {
      if (e === CANCEL || ctx.cancelled) throw e;
      return skip('the model could not write checks (' + String((e && e.message) || e).slice(0, 120) + ')');
    }
    const tests = parseTests(text);
    if (!tests.length) return skip('the tester wrote no checks Forge could run');
    let fixes = 0, step = st, results = null, note = '';
    for (let round = 0; ; round++) {
      step.detail = 'Running ' + plural(tests.length, 'check') + ': ' + tests.map(t => t.name).join('; ');
      renderMsg(chat, msg);
      const ran = await runChecksInPreview(ctx, tests);
      if (ran.skip) { if (!results) return skip(ran.skip); note = ' The last run stopped: ' + ran.skip + '.'; endStep(ctx, step, 'error'); break; }
      results = ran.results;
      const passed = results.filter(r => r.ok).length;
      step.detail = passed + ' of ' + plural(tests.length, 'check') + ' passed' + (passed < tests.length ? ': ' + tests.filter((t, i) => !results[i].ok).map(t => t.name).join('; ') + ' failed' : '');
      endStep(ctx, step, passed < tests.length ? 'error' : undefined);
      if (passed === tests.length || round >= TEST_FIX_ROUNDS) break;
      const req = testFixPrompt(tests, results);
      const fx = await turnWithRetries(ctx, { system: o.system, label: 'Fixing what the tester found · round ' + (round + 1) + ' of ' + TEST_FIX_ROUNDS, runId: o.runId,
        prompt: o.make(req, lookFiles(ws.files)), retry: o.make, request: req, expectChange: null });
      ctx.check();
      if (!fx.changed.length) { note = ' The builder found nothing to fix: it says the failing check expected something the app does differently.'; break; }
      fixes++;
      // The fix can break the page: its errors are fixed first, like after any change.
      const errs = await previewAndFix(ctx, o);
      if (errs == null) { note = ' The checks were not run again: the preview was not on screen.'; break; }
      if (errs.length) { note = ' The fix left ' + plural(errs.length, 'error') + ' in the preview, so the checks were not run again.'; break; }
      step = addStep(ctx, { label: 'Tester · Trying the app again', detail: 'Reloading the preview' });
    }
    const ok = results.every(r => r.ok);
    return { ok: ok, text: testSummary(tests, results, { fixes: fixes }) + note };
  } catch (e) {
    ws.drafts = {};
    msg.steps.forEach(x => { if (x.status === 'running') x.status = 'stopped'; });
    if (e === CANCEL || ctx.cancelled) return { ok: false, text: 'You stopped the tester.' };
    const p = pauseFrom(e, { text: '' });
    if (!p) throw e;
    return { ok: false, text: 'The tester stopped early: ' + p.message };
  } finally {
    PV.testing = false;
    // Show the app again with the person's own data, not what the checks added.
    if (isCur(chat) && ws.tab === 'preview') { ws.previewKey++; renderWorkspace(); }
  }
}
async function previewAndFix(ctx, o) {
  const chat = ctx.chat, ws = chat.ws;
  if (!findEntry(ws.files)) return null;
  for (let round = 0; ; round++) {
    const st = addStep(ctx, { label: round ? 'Checking the preview again' : 'Opening the preview', detail: 'Looking for errors' });
    const errors = await collectPreviewErrors(ctx);
    if (errors == null) { st.detail = 'Skipped: the preview was not on screen'; endStep(ctx, st); return null; }
    if (!errors.length) { st.detail = 'No errors'; endStep(ctx, st); return []; }
    st.detail = plural(errors.length, 'error') + (round < MAX_FIX ? ' · fixing' : ' · stopped after ' + MAX_FIX + ' fix rounds');
    endStep(ctx, st, 'error');
    if (round >= MAX_FIX) return errors;
    const text = errors.join('\n');
    await turnWithRetries(ctx, { system: o.system, label: 'Fixing the preview errors · round ' + (round + 1) + ' of ' + MAX_FIX, runId: o.runId,
      prompt: o.make(previewPrompt(errors), ws.order.filter(p => text.includes(p.split('/').pop())).slice(0, 6)), retry: o.make, request: previewPrompt(errors), mustChange: true });
  }
}
async function collectPreviewErrors(ctx) {
  const chat = ctx.chat, ws = chat.ws;
  if (!isCur(chat)) return bgErrors(ctx);
  ctx.pvBg = false;
  ws.previewKey++;
  setTab(chat, 'preview');
  const t0 = Date.now();
  let readyAt = 0;
  // The page reports "watched" once it has looked for blank pages and errors shown on it (forgeWatch). The first
  // React preview can take a while: Forge downloads React (up to 20 s), then the app starts (the watcher waits 40 s).
  for (;;) {
    await ctx.wait(150);
    if (!isCur(chat) || ws.tab !== 'preview') return bgErrors(ctx);   // the person looked elsewhere: check out of sight
    if (ws.pvWatched) { await ctx.wait(150); break; }
    const el = Date.now() - t0;
    if (PV.building) { if (el > 60000) break; continue; }
    if (PV.ready && !readyAt) readyAt = Date.now();
    if (readyAt && Date.now() - readyAt > (PV.bundled && !PV.started ? 46000 : 9000)) break;
    if (!readyAt && el > 30000) break;
  }
  return previewErrorTexts(ws);
}
function previewErrorTexts(ws) {
  return Array.from(new Set((ws.pvErrors || []).filter(e => e.kind === 'error').map(e => e.text))).slice(0, 8);
}
function runSummary(r, fin, kit, ctx) {
  const files = new Set();
  r.steps.forEach(x => (x.files || []).forEach(p => files.add(p)));
  const out = ['**Built** in ' + plural(r.steps.length, 'step') + ' · ' + plural(files.size, 'file') + ' changed · ' + TEMPLATE_NAMES[r.template] + '.'];
  if (!files.size) return out.concat('', 'The model didn\'t write any project files that Forge could read, so there is nothing new to preview. ' +
    'Try again, or pick a stronger coding model in the model menu (for example a larger Qwen Coder, DeepSeek or Llama model).').join('\n');
  if (fin.problems && fin.problems.length) out.push('', plural(fin.problems.length, 'check') + ' still ' + (fin.problems.length === 1 ? 'fails' : 'fail') + ': ' + fin.problems.slice(0, 3).map(p => (p.file ? '`' + p.file + '` ' : '') + p.message).join(' · ') + ' See the **Run** tab.');
  else if (fin.checked === false) out.push('', 'The checks did not finish, so nothing is confirmed yet. Press **Run checks** in the **Run** tab to run them again.');
  else out.push('', 'All checks passed: imports, packages, ports, `.env.example`, README commands, element IDs' + (kit ? ' and CSS class names.' : '.'));
  if (fin.previewErrors && fin.previewErrors.length) out.push('', 'The preview still shows ' + plural(fin.previewErrors.length, 'error') + '. Open the **Preview** tab to see ' + (fin.previewErrors.length === 1 ? 'it' : 'them') + '.');
  if (fin.tested) out.push('', fin.tested);
  if (r.design && THEMES[r.design.theme]) {
    const lk = fin.look || {};
    out.push('', 'Look: the **' + THEMES[r.design.theme].name + '** theme with ' + r.design.heading + '. ' +
      (lk.looked ? 'The art director checked a screenshot of it. ' : '') +
      (lk.polished ? 'The reviewer polished ' + (lk.findings.length ? plural(lk.findings.length, 'detail') : 'the finish') + '. ' : lk.reverted ? "The reviewer's polish broke something, so it was undone. " : '') +
      'Change colours and fonts in `theme.css`, or ask for a different look.');
  }
  if (fin.note) out.push('', fin.note);
  // Forge Cloud fell back to a small model for some of it: the app may look plainer than it should.
  const small = ctx && ctx.model && ctx.model.mode === 'platform' ? [...(ctx.usedModels || [])].filter(l => modelTier({}, l) === 'small') : [];
  if (small.length && !isSmallForCode(ctx.model)) out.push('', 'Some of it was written by ' + small.join(' and ') + ', a small model, because the bigger Forge Cloud models were busy. ' +
    'If it looks plain, ask for a polish later, or pick a bigger model in the menu.');
  // My key: the chosen model was busy or out of quota for part of it, so the person's next models took over.
  const mine = ctx && ctx.model && ctx.model.mode === 'byok' ? [...(ctx.usedModels || [])] : [];
  if (mine.length > 1) out.push('', 'Your first model was busy or out of quota for part of it, so your ' + (mine.length > 2 ? 'fallbacks ' : 'fallback ') + mine.slice(1).join(' and ') + ' wrote some of it.');
  out.push('', r.template === 'static' ? 'Try it in the **Preview** tab. **Download ZIP** gives you the files.'
    : 'The **Preview** tab shows the frontend only. To run the whole app, open the **Run** tab: download the ZIP and run the commands shown there.');
  return out.join('\n');
}

// A change to an existing project: one request, then the same checks.
async function runEdit(ctx) {
  const chat = ctx.chat, ws = chat.ws, m = ctx.msg;
  ctx.groupId = uid();   // a change, with its retries and fixes, is one Forge Cloud prompt
  ctx.guardRequest = m.request;
  m.kind = 'edit'; m.text = ''; m.checked = null; ws.drafts = {}; ws.changed = [];
  if (DK.enabled) { await DK.beforeChange(chat, (m.fix ? 'Fix: ' : 'Change: ') + String(m.request || '').split(/\r?\n/)[0].slice(0, 80)); ctx.check(); }
  const snapshot = { files: Object.assign({}, ws.files), order: ws.order.slice() };
  const goal = (chat.messages.find(x => x.role === 'user') || {}).text || m.request;
  const refs = m.refs || [], refPaths = refs.map(r => r.path).filter(p => ws.files[p] != null);
  const question = !m.fix && asksForChange(m.request) === false;   // "what does this do?": an answer, no files
  const make = (req, recent) => handoff({ goal: goal, files: ws.files, request: req, recent: Array.from(new Set((recent || []).concat(refPaths))), refs: refs });
  try {
    const res = await turnWithRetries(ctx, { system: m.fix ? fixSystem(kitOpts(ctx)) : editSystem(kitOpts(ctx)), label: m.fix ? 'Fixing it' : question ? 'Answering' : 'Making the change', prompt: make(m.request, ws.active ? [ws.active] : []), retry: make, request: m.request, mustChange: !!m.fix, expectChange: m.fix ? undefined : asksForChange(m.request),
      onText: t => { m.text = t; m.streaming = true; } });
    m.streaming = false; m.text = res.text;
    // Blocks in the answer that never reached the files, not even after asking again.
    m.failedSegs = res.firstFailures.filter(f => f.seg != null && !res.changed.includes(f.path)).map(f => f.seg);
    if (!res.changed.length) {
      m.note = res.failures.some(f => f.reason === 'said_done') ? 'Nothing was changed: the answer says the change is made, but the model wrote no files, even after being asked again. Try again, or pick another model.'
        : res.failures.some(f => f.reason === 'no_change' || f.reason === 'not_done') ? 'The model wrote no files, even after being asked again. Try again, or pick another model.'
        : res.failures.length ? 'The change could not be applied to the files.' : question ? null : 'No files were changed.';
      renderMsg(chat, m); return;
    }
    if (res.failures.length) m.note = failureNote(res.failures);
    keepKit(ws);
    const fin = await finalChecks(ctx, { system: fixSystem(kitOpts(ctx)), make: make });
    if (fin.problems.length) m.note = plural(fin.problems.length, 'check') + ' still ' + (fin.problems.length === 1 ? 'fails' : 'fail') + '. See the Run tab.';
    if (fin.note) m.note = (m.note ? m.note + ' ' : '') + fin.note;
    // A change to what the app shows or does: the tester tries it in the preview, the change first.
    if (fin.previewErrors && !fin.previewErrors.length && res.changed.some(p => !/^backend\//.test(p) && /\.(html|jsx?|tsx?|vue|svelte)$/.test(p))) {
      const tried = await testInPreview(ctx, { system: fixSystem(kitOpts(ctx)), make: make, goal: goal, focus: m.request });
      if (tried && tried.ok) m.checked = tried.text;
      else if (tried) m.note = (m.note ? m.note + ' ' : '') + tried.text;
    }
    const tests = await deskTests(ctx, { system: fixSystem(kitOpts(ctx)), make: make });
    if (tests && tests.ok) m.checked = tests.text;
    else if (tests) m.note = (m.note ? m.note + ' ' : '') + tests.text.replace(/`/g, '');
    const ran = res.changed.some(RUNS_CODE) ? await deskApp(ctx, { system: fixSystem(kitOpts(ctx)), make: make }) : null;
    if (ran && ran.ok) m.checked = (m.checked ? m.checked + ' ' : '') + ran.text;
    else if (ran) m.note = (m.note ? m.note + ' ' : '') + ran.text.replace(/`/g, '');
    // A change to what the app shows gets the same look check as a build: the preview's audit, the code's
    // style checks and, with a model that can see, the art director. Only what they find is fixed.
    if (!m.fix && res.changed.some(p => !/^backend\//.test(p) && /\.(html|css|jsx?|tsx?|vue|svelte)$/.test(p))) {
      const look = await reviewLook(ctx, { make: make, goal: goal + '\n\nThe latest change: ' + m.request, change: true });
      if (look && look.polished) m.note = (m.note ? m.note + ' ' : '') + 'The reviewer fixed ' + plural(look.findings.length, 'thing') + ' it found in the look.';
      else if (look && look.reverted) m.note = (m.note ? m.note + ' ' : '') + 'The reviewer\'s fix broke something, so it was undone.';
      else if (look && look.note) m.note = (m.note ? m.note + ' ' : '') + look.note;
    }
    if (fin.previewErrors && !fin.previewErrors.length && res.changed.some(p => !/^backend\//.test(p) && /\.(html|css|jsx?|tsx?|vue|svelte)$/.test(p))) await keepResultShot(ctx);
  } catch (e) {
    m.streaming = false;
    ws.files = snapshot.files; ws.order = snapshot.order; ws.drafts = {};
    if (isCur(chat)) renderWorkspace();
    throw e;
  }
  scheduleSave();
  checkpointLater(chat, null);
}

// ---------------------------------------------------------------- Paper mode
// A research paper from an idea and the author's notes, written by a team of agents (engine/paper.js),
// after PaperOrchestra (Song et al., 2026, arXiv:2604.05018; github.com/Ar9av/PaperOrchestra, MIT):
//   1. the outline agent plans it for the venue (engine/venues.js: IEEE, Springer, ACM, Elsevier, NeurIPS...);
//   2. side by side, the plotting agent plans figures from the notes (engine/figures.js: every value is
//      checked against the notes, and Forge draws them) and the literature search finds references on
//      Semantic Scholar or OpenAlex, never from the model, with the outline's key papers checked by title;
//   3. a writer drafts each section citing only those references, to the venue's guidelines and length;
//   4. the integrity gate (engine/integrity.js) checks every claim against the notes and the cited
//      abstracts, fixes what it can once, and stops the paper on what is still unsupported;
//   5. a reviewer scores the draft on six axes, also as a devil's advocate; the weakest sections are
//      revised (never adding results or limitations) and a revision is kept only if the score doesn't drop.
// The whole paper is one request (one Forge Cloud prompt). Its state is saved on the message, so a paused,
// stopped or interrupted paper continues where it stopped. A later message in the chat changes the paper.
const PAPER_NOTES = 16000;
const PAPER_KINDS = { empirical: 'with your results', survey: 'survey', position: 'position paper' };
const REF_SOURCES = { semanticscholar: 'Semantic Scholar', openalex: 'OpenAlex', test: 'test papers' };
const FIG_KINDS = { bar: 'bar chart', line: 'line chart', flow: 'diagram' };

async function runPaper(ctx) {
  const chat = ctx.chat, msg = ctx.msg, at = chat.messages.indexOf(msg);
  msg.paused = null; msg.error = null; msg.note = null;
  if (!msg.paper) {
    const u = chat.messages.slice(0, at).reverse().find(x => x.role === 'user');
    const words = (u ? u.text : '').trim().slice(0, PAPER_NOTES);
    const prev = chat.messages.slice(0, at).reverse().find(m => m.kind === 'paper' && m.paper && m.paper.stage === 'done');
    const picked = chat.ws.paperVenue && chat.ws.paperVenue !== 'auto' ? chat.ws.paperVenue : null;
    if (prev) {
      // A change to the paper: this message gets its own copy, so the earlier one keeps its version.
      const P = JSON.parse(JSON.stringify(prev.paper));
      const keep = Math.max(0, PAPER_NOTES - words.length - 40);
      Object.assign(P, { id: uid(), stage: 'edit', ask: words, notes: P.notes.slice(0, keep) + '\n\nAdded by the author later:\n' + words,
        editPlan: null, editNext: 0, abstractDone: false, review: null, rounds: null, dropped: 0, gateHeld: null, gateDecision: null });
      // "Make it an IEEE paper", or a different template picked: the paper moves to that venue.
      const want = VN.detectVenue(words) || picked || P.venue || 'article';
      if (want !== (P.venue || 'article')) {
        // The sections only the old venue required go; the new venue's are added and written.
        const need = (VN.venueOf(want).extraSections || []).map(e => e.name);
        const kept = Object.assign({}, P.outline, { sections: P.outline.sections.filter(s => !s.extra || need.includes(s.name)) });
        P.venue = want; P.venueChanged = true; P.outline = PA.withVenueSections(kept, VN.venueOf(want));
      }
      if (picked || VN.detectVenue(words)) chat.ws.paperVenue = want;   // the picker shows the paper's venue, so the next change keeps it
      const used = new Set(P.refs.map(r => r.key)), have = new Set(P.refs.map(r => PA.normTitle(r.title)));
      ((chat.ws.paperSources || {}).refs || []).filter(r => !have.has(PA.normTitle(r.title))).slice(0, 16)
        .forEach(r => P.refs.push(Object.assign({}, r, { key: PA.refKey(r, used) })));
      if (VN.pagesFrom(words)) P.pages = VN.pagesFrom(words);
      const style = paperStyleFor(chat, words, P.venue);
      if (style && style !== P.style) { P.style = style; P.styleChanged = true; }
      msg.paper = P;
    } else {
      const src = chat.ws.paperSources || {};
      const venue = VN.pickVenue(picked, words);
      msg.paper = { id: uid(), stage: 'write', ask: words, notes: paperNotes(words, src), venue: venue, style: paperStyleFor(chat, words, venue), pages: VN.pagesFrom(words), yearMax: PA.cutoffYear(words),
        mine: (src.refs || []).slice(0, 30), onlyMine: !!(src.only && (src.refs || []).length),
        outline: null, refs: null, figures: null, sections: {}, next: 0, abstract: '', keywords: [], highlights: [], review: null, round: 0, dropped: 0, gate: null };
    }
  }
  const P = msg.paper;
  wakeTex();
  ctx.guardRequest = P.ask;   // the guardrails check the person's own words, not Forge's prompts
  chat.ws.docWriting = true;
  if (isCur(chat)) { setTab(chat, 'document'); if (window.innerWidth > 1000) $('#content').classList.remove('nows'); }
  try {
    if (P.stage === 'edit') await paperEdit(ctx);
    else await paperWrite(ctx);
  } catch (e) {
    if (e === CANCEL || ctx.cancelled) msg.paused = { code: 'stopped', message: 'You stopped the paper. What was written is kept: Continue carries on from there.' };
    throw e;
  }
  finishPaper(ctx);
}
// One answer from the model for the paper (purpose "paper": the same request id, so one prompt).
async function paperCall(ctx, system, prompt, o) {
  const model = ctx.model, chat = ctx.chat, msg = ctx.msg, st = o && o.step;
  const apiId = model.mode === 'local' && model.provider !== 'openai' ? settings.ollamaModel : (model.model || model.mode);
  const what = (o && o.detail) || '';
  let text = '', last = 0;
  ctx.stopReason = null;
  const gen = (model.mode === 'local' || model.onPc ? localStream : gatewayStream)({
    model: model, apiId: apiId, system: system, purpose: 'paper', docId: (msg.paper || msg.check || msg.extra).id, request: ctx.guardRequest, guardMsg: msg, chat: chat,
    messages: [{ role: 'user', content: prompt }], signal: ctx.ac.signal,
    onStop: r => { ctx.stopReason = r; },
    onOpen: () => {},
    onInfo: (label, detail) => { if (st) { st.detail = label + (detail ? ' · ' + detail : ''); renderMsg(chat, msg); } },
    onModel: label => { msg.modelLabel = label; ctx.modelLabel = label; (ctx.usedModels || (ctx.usedModels = new Set())).add(label); renderMsg(chat, msg); },
    onNotice: t => endStep(ctx, addStep(ctx, { label: 'Switched model', detail: t }))
  });
  for await (const d of gen) {
    ctx.check();
    text += d;
    if (Date.now() - last > 200) {
      last = Date.now();
      if (st) st.detail = (what ? what + ' · ' : '') + '~' + Math.round(text.length / 4) + ' tokens';
      if (o && o.onText) o.onText(text);
      renderMsg(chat, msg);
    }
  }
  if (o && o.onText) o.onText(text);
  return text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '');   // also reasoning cut off before its end
}
// What the writer, the reviser and the checks need to know about the venue and the paper.
const paperOpts = P => ({ kind: P.outline.kind, venue: VN.venueFor(P) });
const gateInput = (P, sections) => ({ notes: P.notes, refs: P.refs || [], sections: sections || P.sections, abstract: P.abstract, figures: P.figures || [], venue: VN.venueFor(P) });
// The paper so far in the Paper tab, with the section being written (or revised) as it streams in.
function paperDraft(ctx, name, partial, base) {
  const chat = ctx.chat, P = ctx.msg.paper;
  if (!P.outline) return;
  const sections = Object.assign({}, base || P.sections);
  if (name) sections[name] = partial;
  const done = P.outline.sections.filter(s => sections[s.name]);
  chat.ws.doc = PA.assemblePaper({ outline: Object.assign({}, P.outline, { sections: done }), sections: sections, abstract: P.abstract, refs: P.refs || [],
    figures: (P.figures || []).filter(f => sections[f.section]), keywords: P.keywords, highlights: P.highlights, venue: VN.venueFor(P) });
  chat.ws.outFrom = null; chat.ws.docOther = null;
  refresh(chat, 'document');
}
const refSource = (r, cited) => ({ t: r.title, d: [r.venue, r.year].filter(Boolean).join(' · ') + (r.mine ? ' · your source' : '') + (cited ? '' : ' · not cited'),
  s: r.authors.slice(0, 4).join(', ') + (r.authors.length > 4 ? ' et al.' : ''), u: r.url || (r.doi ? 'https://doi.org/' + r.doi : ''),
  p: /^https?:\/\//.test(r.pdf || '') ? r.pdf : '' });
async function paperWrite(ctx) {
  const chat = ctx.chat, msg = ctx.msg, P = msg.paper, tier = tierOf(ctx), V = VN.venueFor(P);
  if (!P.outline) {
    const st = addStep(ctx, { label: 'Planning the paper', detail: 'outline agent · ' + V.name });
    const text = await paperCall(ctx, PA.outlineSystem(V), PA.outlinePrompt(P.notes), { step: st, detail: 'outline agent' });
    P.outline = PA.withVenueSections(PA.parseOutline(text, P.notes), V);
    st.detail = plural(P.outline.sections.length, 'section') + ' · ' + PAPER_KINDS[P.outline.kind] + ' · ' + V.name + (P.pages ? ', ' + P.pages + ' pages' : '') +
      (P.outline.fallback ? ' · the outline agent\'s answer wasn\'t usable, so a standard outline is used' : '');
    endStep(ctx, st);
    if (chat.autoTitle === 'first') { chat.title = shorten(P.outline.title, 60); chat.autoTitle = 'done'; renderHistory(); }
    paperDraft(ctx); scheduleSave();
  }
  // The plotting agent and the literature search run side by side, as in PaperOrchestra.
  const jobs = [];
  if (!P.refs) jobs.push(paperRefs(ctx, tier));
  if (!P.figures) jobs.push(paperFigures(ctx));
  const failed = (await Promise.allSettled(jobs)).find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
  const secs = P.outline.sections, perSection = PA.venueWordsPerSection(V, P.outline, (P.figures || []).length);
  while (P.next < secs.length) {
    const i = P.next, s = secs[i], where = 'section ' + (i + 1) + ' of ' + secs.length;
    const st = addStep(ctx, { label: 'Writing ' + s.name, detail: where });
    const prevText = i > 0 ? PA.stripHeading(P.sections[secs[i - 1].name] || '') : '';
    const write = () => paperCall(ctx, PA.sectionSystem(paperOpts(P)),
      PA.sectionPrompt({ outline: P.outline, index: i, refs: P.refs, notes: P.notes, prevText: prevText, words: PA.sectionWords(s.name, tier, perSection), figures: P.figures }),
      { step: st, detail: where, onText: t => paperDraft(ctx, s.name, PA.sectionFrom(t, s.name)) });
    let c = PA.cleanCites(PA.sectionFrom(await write(), s.name), P.refs);
    // A busy free model sometimes answers with nothing (or only its reasoning): ask once more,
    // then stop so Continue can try again, rather than keep an empty section.
    if (PA.stripHeading(c.text).length < 80) {
      st.detail = where + ' · the answer was empty, asking again';
      renderMsg(ctx.chat, ctx.msg);
      c = PA.cleanCites(PA.sectionFrom(await write(), s.name), P.refs);
      if (PA.stripHeading(c.text).length < 80) {
        st.detail = 'the model answered with no text, twice';
        endStep(ctx, st, 'error');
        throw new Paused('provider_down', 'The model sent back an empty ' + s.name + ' twice. Press Continue to try again, or pick another model.');
      }
    }
    P.sections[s.name] = c.text; P.dropped += c.unknown.length;
    st.detail = sectionNote(c);
    endStep(ctx, st);
    P.next++;
    paperDraft(ctx); scheduleSave();
  }
  if (!P.abstract) await paperAbstract(ctx);
  if (P.stage === 'write' && P.gate !== 'done') await paperGate(ctx);
  if (P.stage === 'write') {
    await paperReview(ctx, tier === 'small' ? 1 : 3);
    P.stage = 'final';
  }
}
function sectionNote(c) {
  const n = PA.citedKeys(c.text).length, words = PA.wordCount(PA.stripHeading(c.text).replace(/\[\[fig\d+\]\]/g, ''));
  return words + ' words · ' + plural(n, 'reference') + ' cited' + (c.unknown.length ? ' · removed ' + plural(c.unknown.length, 'citation') + ' to papers not in the references' : '');
}
// The plotting agent: figures as data from the notes; Forge checks every value and draws them.
async function paperFigures(ctx) {
  const P = ctx.msg.paper;
  const st = addStep(ctx, { label: 'Planning figures', detail: 'plotting agent' });
  const text = await paperCall(ctx, FG.figureSystem(), FG.figurePrompt({ outline: P.outline, notes: P.notes }), { step: st, detail: 'plotting agent' });
  const r = FG.parseFigures(text, { outline: P.outline, notes: P.notes });
  P.figures = r.figures; P.figDropped = r.dropped;
  const drop = r.dropped.length ? 'left out ' + plural(r.dropped.length, 'figure') + ': ' + r.dropped[0].why : '';
  st.detail = r.figures.length ? r.figures.map(f => FIG_KINDS[f.kind] + ' in ' + f.section).join(', ') + (drop ? ' · ' + drop : '')
    : drop ? 'No figures: ' + drop : 'No figures: the notes have nothing to plot';
  endStep(ctx, st); scheduleSave();
}
async function paperRefs(ctx, tier) {
  const msg = ctx.msg, P = msg.paper, test = ctx.model.mode === 'mock';
  const st = addStep(ctx, { label: 'Finding references', detail: (test ? 'test papers' : 'Semantic Scholar') + (P.yearMax ? ' · published up to ' + P.yearMax : '') });
  if (catalog.papers === false || !hooks.api.paperSearch) {
    P.refs = [];
    st.detail = 'Reference search is turned off on this server, so the paper cites nothing.';
    endStep(ctx, st, 'error'); return;
  }
  const lists = [], failed = [], mine = P.mine || [];
  let source = '', verified = null;
  if (P.onlyMine) {
    // "Cite only these papers": no search, the author's own sources are the references.
    P.refs = PA.mergeRefs([mine], 40); P.source = 'yours';
    ctx.chat.ws.sources = P.refs.map(r => refSource(r, true));
    st.detail = plural(P.refs.length, 'reference') + ', all from your sources (no search, as you asked)';
    endStep(ctx, st); refresh(ctx.chat, 'sources'); scheduleSave(); return;
  }
  // The outline's key papers, looked up by title: kept only on a close match (PaperOrchestra's rule).
  const keys = P.outline.keyPapers || [];
  if (keys.length && hooks.api.paperVerify) {
    st.detail = 'Checking ' + plural(keys.length, 'key paper'); renderMsg(ctx.chat, msg);
    try {
      const r = await hooks.api.paperVerify(keys, test, P.yearMax);
      lists.push(r.papers || []); source = r.source; verified = (r.papers || []).length;
    } catch (e) {
      if (e === CANCEL || ctx.cancelled) throw CANCEL;
    }
  }
  for (const q of P.outline.queries) {
    ctx.check();
    st.detail = 'Searching: ' + q; renderMsg(ctx.chat, msg);
    try {
      const r = await hooks.api.paperSearch(q, 8, test, P.yearMax);
      lists.push(r.papers || []); source = source || r.source;
    } catch (e) {
      if (e === CANCEL || ctx.cancelled) throw CANCEL;
      failed.push((e && e.message) || String(e));
    }
  }
  ctx.check();
  // A paper without an abstract can't support a claim, so it isn't cited (PaperOrchestra's rule).
  let noAbstract = 0;
  const usable = lists.map(l => l.filter(p => { const ok = String(p.abstract || '').trim().length >= 40; if (!ok) noAbstract++; return ok; }));
  // The author's own sources come first and are all kept; the search fills the rest.
  const max = (tier === 'small' ? 14 : 24) + Math.min(mine.length, 16);
  P.refs = PA.mergeRefs([mine.concat(PA.mergeRefs(usable, 200))], max).map(r => Object.assign(r, { abstract: String(r.abstract || '').slice(0, 600) }));
  P.source = source;
  ctx.chat.ws.sources = P.refs.map(r => refSource(r, true));
  const bits = [plural(P.outline.queries.length, 'search', 'searches')];
  if (verified !== null) bits.push(verified + ' of ' + plural(keys.length, 'key paper') + ' found');
  if (noAbstract) bits.push(plural(noAbstract, 'result') + ' without an abstract left out');
  if (P.yearMax) bits.push('published up to ' + P.yearMax);
  if (mine.length) bits.unshift(plural(mine.length, 'of your sources', 'of your sources') + ' first');
  st.detail = P.refs.length ? plural(P.refs.length, 'reference') + ' from ' + (REF_SOURCES[source] || source) + ' · ' + bits.join(' · ')
    : failed.length ? 'The search failed (' + failed[0] + '), so the paper cites nothing.' : 'Nothing found, so the paper cites nothing.';
  endStep(ctx, st, P.refs.length ? 'done' : 'error');
  refresh(ctx.chat, 'sources'); scheduleSave();
}
async function paperAbstract(ctx) {
  const P = ctx.msg.paper, V = VN.venueFor(P), max = V.abstractMax || 220;
  const st = addStep(ctx, { label: 'Writing the abstract', detail: 'at most ' + max + ' words' + (V.keywords ? ' · ' + V.keywords.label.toLowerCase() : '') + (V.highlights ? ' · highlights' : '') });
  const text = await paperCall(ctx, PA.sectionSystem(paperOpts(P)), PA.abstractPrompt(Object.assign({}, P, { venue: V })), { step: st, detail: 'abstract' });
  const a = PA.parseAbstract(text, V);
  const raw = PA.cleanCites(a.abstract.replace(/^\**abstract\**[:.]?\s*/i, ''), []).text.trim();
  P.abstract = PA.fitAbstract(raw, max); P.keywords = a.keywords; P.highlights = a.highlights;
  const n = PA.wordCount(P.abstract);
  st.detail = n + ' words' + (PA.wordCount(raw) > n ? ' (cut to the ' + max + '-word limit)' : '') + (P.keywords.length ? ' · ' + plural(P.keywords.length, 'keyword') : '') +
    (P.highlights.length ? ' · ' + plural(P.highlights.length, 'highlight') : '');
  endStep(ctx, st, P.abstract ? 'done' : 'error');
  paperDraft(ctx); scheduleSave();
}
// The integrity gate: PaperOrchestra's failure modes, checked without a model. Confirmed problems are
// fixed once by rewriting their sections; what is still unsupported stops the paper for the author to
// decide (remove those sentences, or keep them as warnings).
async function paperGate(ctx) {
  const P = ctx.msg.paper;
  let bad = IG.confirmed(IG.gateFindings(gateInput(P)));
  if (bad.length && !P.gateFixed) {
    const st = addStep(ctx, { label: 'Checking every claim', detail: plural(bad.length, 'unsupported claim') + ' found · fixing' });
    endStep(ctx, st, 'error');
    const bySection = {};
    bad.forEach(f => { (bySection[f.section] = bySection[f.section] || []).push(f); });
    for (const name of Object.keys(bySection).filter(n => n !== 'Abstract' && P.sections[n]).slice(0, 3)) {
      const list = bySection[name];
      const fs = addStep(ctx, { label: 'Fixing ' + name, detail: plural(list.length, 'unsupported claim') });
      const text = await paperCall(ctx, PA.reviseSystem(paperOpts(P)), PA.revisePrompt({ outline: P.outline, refs: P.refs, notes: P.notes, name: name, text: P.sections[name],
        weaknesses: list.map(f => ({ problem: (f.sentence ? 'In "' + shorten(f.sentence, 200) + '": ' : '') + f.problem, fix: f.fix })) }),
        { step: fs, detail: plural(list.length, 'claim'), onText: t => paperDraft(ctx, name, PA.sectionFrom(t, name)) });
      const c = PA.cleanCites(PA.sectionFrom(text, name), P.refs);
      const count = t => IG.confirmed(IG.gateFindings(gateInput(P, { [name]: t }))).filter(f => f.section === name).length;
      const better = PA.stripHeading(c.text).length > 200 && count(c.text) < list.length;
      if (better) { P.sections[name] = c.text; P.dropped += c.unknown.length; }
      fs.detail = better ? (count(c.text) ? plural(count(c.text), 'claim') + ' still unsupported' : 'fixed') : 'the rewrite didn\'t help, so the section is unchanged';
      endStep(ctx, fs, better && !count(c.text) ? 'done' : 'error');
      paperDraft(ctx); scheduleSave();
    }
    if (bySection.Abstract) { P.abstract = ''; await paperAbstract(ctx); }
    P.gateFixed = true;
    bad = IG.confirmed(IG.gateFindings(gateInput(P)));
  }
  if (bad.length && !P.gateDecision) {
    P.gateHeld = bad; scheduleSave();
    throw new Paused('integrity', plural(bad.length, 'claim') + ' in the paper ' + (bad.length === 1 ? 'isn\'t' : 'aren\'t') + ' supported by your notes or the cited papers.');
  }
  const st = addStep(ctx, { label: 'Integrity check', detail: '' });
  if (bad.length && P.gateDecision === 'remove') {
    const r = IG.removeFlagged(P, bad);
    P.sections = r.sections; P.abstract = r.abstract;
    st.detail = 'Removed ' + plural(r.removed, 'unsupported sentence');
  } else if (bad.length) {
    P.keptClaims = bad;
    st.detail = 'You kept ' + plural(bad.length, 'unsupported claim') + ': they are marked in paper.tex';
  } else st.detail = 'Every number and citation checked against your notes and the cited abstracts';
  P.gate = 'done'; P.gateHeld = null;
  endStep(ctx, st, bad.length && P.gateDecision !== 'remove' ? 'error' : 'done');
  paperDraft(ctx); scheduleSave();
}
// What the reviewer is told Forge's checks found: the gate's findings, citation coverage and hype words.
function paperChecks(P, sections) {
  const gate = IG.gateFindings(gateInput(P, sections)).map(f => ({ section: f.section === 'Abstract' ? '' : f.section, problem: (f.sentence ? 'In "' + shorten(f.sentence, 160) + '": ' : '') + f.problem, fix: f.fix }));
  return PA.integrityFindings(sections, P).filter(f => !/numbers are not in/.test(f.problem)).concat(gate);
}
// The reviewer scores the draft; the weakest sections are revised, and a revision is kept only when the
// score rises (or ties with no loss across the axes). PaperOrchestra's halt rules: stop at 80 (accept),
// when the score drops (going back to the previous draft), when it stops rising, or after `rounds` revisions.
async function paperReview(ctx, rounds) {
  const P = ctx.msg.paper, names = P.outline.sections.map(s => s.name);
  const review = async (sections, n) => {
    const findings = paperChecks(P, sections);
    const st = addStep(ctx, { label: 'Reviewer check · round ' + n, detail: 'marking six parts out of 100' + (findings.length ? ' · Forge\'s checks flagged ' + plural(findings.length, 'thing') : '') });
    const text = await paperCall(ctx, PA.reviewSystem(), PA.reviewPrompt(Object.assign({}, P, { sections: sections, round: n, findings: findings })), { step: st, detail: 'round ' + n });
    const rv = PA.parseReview(text, names);
    if (!rv) { st.detail = 'The reviewer\'s answer couldn\'t be read, so the review stops here.'; endStep(ctx, st, 'error'); return null; }
    rv.findings = findings;
    return { rv: rv, st: st };
  };
  if (!P.review) {
    const r = await review(P.sections, 1);
    if (!r) return;
    P.review = r.rv; P.rounds = [{ score: r.rv.score, kept: true }];
    r.st.detail = 'Score ' + Math.round(r.rv.score) + ' of 100 · ' + PK.bandPlain(r.rv.score).label.toLowerCase() + ' · ' + plural(r.rv.weaknesses.length + r.rv.findings.length, 'point') + ' to fix';
    endStep(ctx, r.st); scheduleSave();
  }
  while (P.round < rounds && P.review.score < 80 && !PA.plateau(P.rounds)) {
    const points = P.review.weaknesses.concat(P.review.findings || []);
    const pick = PA.sectionsToRevise(points, names, 2);
    if (!pick.length) break;
    const draft = Object.assign({}, P.sections);
    for (const name of pick) {
      const mine = points.filter(w => w.section === name || (!w.section && name === pick[0]));
      const st = addStep(ctx, { label: 'Revising ' + name, detail: plural(mine.length, 'point') + ' from the review' });
      const text = await paperCall(ctx, PA.reviseSystem(paperOpts(P)), PA.revisePrompt({ outline: P.outline, refs: P.refs, notes: P.notes, name: name, text: draft[name], weaknesses: mine }),
        { step: st, detail: plural(mine.length, 'point'), onText: t => paperDraft(ctx, name, PA.sectionFrom(t, name), draft) });
      const c = PA.cleanCites(PA.sectionFrom(text, name), P.refs);
      // Safe revision: a rewrite that adds unsupported claims or new limitations is not kept.
      const why = IG.revisionProblem(gateInput(P), name, draft[name], c.text);
      const empty = !why && PA.stripHeading(c.text).length <= 200;
      if (why) st.detail = 'Kept the earlier version: ' + why;
      else if (empty) st.detail = 'Kept the earlier version: the model\'s answer was empty';
      else {
        draft[name] = c.text;
        P.dropped += c.unknown.length;
        st.detail = sectionNote(c);
      }
      endStep(ctx, st, why || empty ? 'error' : 'done');
    }
    const r = await review(draft, P.round + 2);
    P.round++;
    if (!r) break;
    const keep = PA.keepRevision(P.review, r.rv);
    P.rounds.push({ score: r.rv.score, kept: keep });
    r.st.detail = 'Score ' + Math.round(P.review.score) + ' → ' + Math.round(r.rv.score) + ' of 100 · ' + (keep ? 'kept the rewrite' : 'the rewrite scored lower, so the earlier draft stays') +
      (keep && PA.plateau(P.rounds) ? ' · the score has stopped rising, so the review ends' : '');
    endStep(ctx, r.st);
    if (keep) { P.sections = draft; P.review = r.rv; }
    paperDraft(ctx); scheduleSave();
    if (!keep) break;
  }
}
// A later message: the editor picks the sections it is about and they are rewritten with it. A new venue
// adds the sections it requires and rewrites the abstract to its limits.
async function paperEdit(ctx) {
  const P = ctx.msg.paper, names = P.outline.sections.map(s => s.name);
  // "Use APA references": the citations and the list are written at the end, so nothing is rewritten.
  if (!P.editPlan && P.styleChanged && !P.venueChanged && P.ask.split(/\s+/).length <= 14) {
    P.editPlan = { abstract: false, sections: [] };
    endStep(ctx, addStep(ctx, { label: 'Changing the references', detail: VN.STYLES[P.style].name + ' · the text stays the same' }));
  }
  if (!P.editPlan) {
    const st = addStep(ctx, { label: 'Reading your request', detail: 'editor' });
    const text = await paperCall(ctx, PA.editPlanSystem(), PA.editPlanPrompt(P, P.ask), { step: st, detail: 'editor' });
    P.editPlan = PA.parseEditPlan(text, names, P.ask);
    if (P.venueChanged) {
      const missing = P.outline.sections.filter(s => s.extra && !P.sections[s.name]).map(s => s.name);
      P.editPlan = { abstract: true, sections: (missing.length ? missing : []).concat(P.editPlan.sections.filter(n => !missing.includes(n))).slice(0, 3) };
    }
    st.detail = (P.venueChanged ? 'Moving it to ' + VN.venueOf(P.venue).name + ' · ' : '') +
      (P.editPlan.sections.length ? 'Changing ' + P.editPlan.sections.join(', ') + (P.editPlan.abstract ? ' and the abstract' : '') : 'Changing the abstract');
    endStep(ctx, st); scheduleSave();
  }
  const plan = P.editPlan;
  while (P.editNext < plan.sections.length) {
    const name = plan.sections[P.editNext];
    const st = addStep(ctx, { label: (P.sections[name] ? 'Rewriting ' : 'Writing ') + name, detail: 'your request' });
    const ask = P.sections[name] ? 'The author asks: ' + P.ask : 'Write this section from scratch for ' + VN.venueOf(P.venue).name + '.';
    const text = await paperCall(ctx, PA.reviseSystem(paperOpts(P)),
      PA.revisePrompt({ outline: P.outline, refs: P.refs, notes: P.notes, name: name, text: P.sections[name] || '## ' + name, weaknesses: [{ problem: ask, fix: '' }] }),
      { step: st, detail: 'your request', onText: t => paperDraft(ctx, name, PA.sectionFrom(t, name)) });
    const c = PA.cleanCites(PA.sectionFrom(text, name), P.refs);
    if (PA.stripHeading(c.text).length > 80) P.sections[name] = c.text;
    P.dropped += c.unknown.length;
    st.detail = sectionNote(c);
    endStep(ctx, st);
    P.editNext++;
    paperDraft(ctx); scheduleSave();
  }
  if (plan.abstract && !P.abstractDone) { P.abstract = ''; await paperAbstract(ctx); P.abstractDone = true; }
  P.venueChanged = false; P.styleChanged = false;
}
// What real PDFs taught about each venue's length (real pages / Forge's estimate, the last five), kept on this
// device: the estimate shown before a PDF is made gets closer every time one is.
const PAGE_CAL = 'forge.pageCal';
function pageRatio(venueId) {
  try { const l = (JSON.parse(localStorage.getItem(PAGE_CAL) || '{}') || {})[venueId] || []; return l.length ? l.reduce((a, b) => a + b, 0) / l.length : 1; } catch (e) { return 1; }
}
function learnPages(venueId, ratio) {
  if (!(ratio > 0.5 && ratio < 2)) return;
  try { const all = JSON.parse(localStorage.getItem(PAGE_CAL) || '{}') || {}; all[venueId] = (all[venueId] || []).concat(Math.round(ratio * 1000) / 1000).slice(-5); localStorage.setItem(PAGE_CAL, JSON.stringify(all)); } catch (e) { /* storage full or blocked */ }
}
// The length shown before the PDF exists: the whole paper, or the main text where the venue limits it.
function pagesText(P, V) {
  const n = V.pages ? P.pagesEst : (P.pagesTotal || P.pagesEst);
  return n ? 'about ' + plural(Math.ceil(n), 'page') + (V.pages ? ' of ' + V.pages + ' before references' : '') : '';
}
// The PDF maker sleeps when nobody uses it: wake it when a paper starts, so its first PDF doesn't wait a minute.
let texWoken = 0;
function wakeTex() {
  if (!catalog.tex || Date.now() - texWoken < 300000 || !hooks.api || !hooks.api.wakeTex) return;
  texWoken = Date.now();
  hooks.api.wakeTex().catch(() => {});
}
// The warnings a finished paper carries: what the gate suspects, the claims the author kept, and the length.
function paperWarnings(P) {
  const V = VN.venueFor(P), found = IG.gateFindings(gateInput(P));
  const list = found.filter(f => f.level === 'suspected').concat(found.filter(f => f.level === 'confirmed'));
  // Phrases still repeated across sections after the revisions: worth rewording by hand.
  PA.repeatedPhrases(P.sections, P).slice(0, 3).forEach(r => list.push({ section: r.sections.slice(0, 2).join(', ') + (r.sections.length > 2 ? ' and ' + (r.sections.length - 2) + ' more' : ''),
    problem: '"' + r.phrase + '" is repeated in ' + plural(r.paras, 'paragraph') + '. Reword it so the point is made once.' }));
  const pages = PA.pageEstimate(P, V, { ratio: pageRatio(V.id) });
  return { findings: list, pages: pages, total: PA.pageEstimate(P, V, { total: true, ratio: pageRatio(V.id) }), over: !!(V.pages && pages && pages > V.pages) };
}
function finishPaper(ctx) {
  const chat = ctx.chat, msg = ctx.msg, P = msg.paper, ws = chat.ws;
  P.stage = 'done';
  const w = paperWarnings(P);
  P.findings = w.findings; P.pagesEst = w.pages; P.pagesTotal = w.total;
  msg.text = PA.assemblePaper(Object.assign({}, P, { venue: VN.venueFor(P) }));
  const order = PA.refsInOrder(P);
  ws.doc = msg.text; ws.docWriting = false; ws.outFrom = msg.id; ws.docOther = null;
  ws.sources = order.cited.map(r => refSource(r, true)).concat(order.rest.map(r => refSource(r, false)));
  msg.output = Object.assign(outputMeta(msg.text, '', null, null), { file: null });
  if (isCur(chat)) setTab(chat, 'document');
  renderMsg(chat, msg); scheduleSave();
  if (catalog.tex) { ws.pdfFrom = msg.id; makePaperPdf(chat, msg); }
}
// Under a finished paper: the venue and length, the review score, references, figures and what the checks found.
function paperInfoHTML(m) {
  const P = m.paper;
  if (!P || !P.outline) return '';
  const V = VN.venueFor(P), cited = PA.refsInOrder(P).cited.length, bits = [];
  const st = pdfOf(m), real = st && st.state === 'ready' && !st.stale && st.exact ? st.pages : 0;
  const over = V.pages && P.pagesEst > V.pages;   // the limit counts the main text; the PDF's pages include the references
  bits.push(ic('doc') + '<span>' + esc(V.name) + (V.style ? ' · ' + esc(VN.STYLES[V.style].name.replace(/ \(.*\)$/, '')) + ' references' : '') + (real ? ' · ' + plural(real, 'page') + ' in the PDF, references included' : pagesText(P, V) ? ' · ' + pagesText(P, V) : '') + '</span>');
  bits.push(ic('book') + '<span>' + (P.refs.length ? plural(P.refs.length, 'reference') + ' from ' + esc(REF_SOURCES[P.source] || 'a scholarly index') + ' · ' + cited + ' cited' : 'No references') + '</span>');
  if ((P.figures || []).length) bits.push(ic('chart') + '<span>' + plural(P.figures.length, 'figure') + ' drawn from your notes</span>');
  if (P.dropped) bits.push(ic('x') + '<span>Removed ' + plural(P.dropped, 'citation') + ' to papers not in the references</span>');
  let h = '<div class="paper-info">' + bits.map((b, i) => '<span class="pi' + (i === 0 && over ? ' warn' : '') + '">' + b + '</span>').join('') + '</div>';
  if (P.review) h += reviewCardHTML(P.review, P.rounds);
  // The test model writes the same placeholder sentences in every section; say so, so it isn't taken for a real paper.
  if (m.model === 'forge:mock' || /Forge test model/.test(m.modelLabel || '')) h += '<div class="note">Written by the <b>Forge test model</b>: placeholder text that shows how Paper mode works, with the same sentences in every section. No AI wrote it. Pick a real model at the top and ask again for a real paper.</div>';
  if (over) h += '<div class="note">This is probably longer than ' + esc(V.name) + '\'s ' + V.pages + '-page limit. Ask for a shorter version, for example "Shorten the Related Work".</div>';
  const found = P.findings || [];
  if (found.length) {
    const text = found.map(f => '- **' + f.section + ':** ' + (f.sentence ? '"' + shorten(f.sentence, 160) + '" ' : '') + f.problem).join('\n');
    h += '<details class="out-text"><summary>' + ic('alert') + ' ' + plural(found.length, 'thing') + ' to check before you submit</summary><div class="md">' + md(text) + '</div></details>';
  }
  return h;
}
// The reviewer's score as a student reads it: the mark out of 100, what it means in plain words, where it
// sits between "not ready" and "ready to submit", the six parts it is made of, and what to fix first.
function reviewCardHTML(rv, rounds) {
  const score = Math.round(rv.score), b = PK.bandPlain(score), parts = PK.scoreParts(rv), moved = PK.roundsText(rounds);
  const pos = Math.max(0, Math.min(100, score));
  const scale = '<div class="rv-scale" aria-hidden="true"><div class="rv-track"><i class="z0"></i><i class="z1"></i><i class="z2"></i><i class="z3"></i><b style="left:' + pos + '%"></b></div>' +
    '<div class="rv-zones"><span>Not ready</span><span>Big fixes</span><span>Small fixes</span><span>Ready</span></div></div>';
  const rows = parts.map(p => '<li class="' + (p.weakest ? 'weak' : '') + '"><div class="rv-pt"><b>' + esc(p.name) + '</b>' + (p.weakest ? '<em>Weakest</em>' : '') +
    '<span class="rv-q">' + esc(p.ask) + '</span></div><div class="rv-bar" title="' + esc(p.name) + ': ' + p.score + ' of 100, counts ' + p.weight + '% of the score"><i style="width:' + p.score + '%"></i></div>' +
    '<span class="rv-n">' + p.score + '</span></li>').join('');
  const fixes = rv.weaknesses.length ? '<div class="rv-sub">What to fix first</div><ul class="rv-list">' + rv.weaknesses.map(w => '<li>' + (w.section ? '<b>' + esc(w.section) + ':</b> ' : '') + esc(w.problem) +
    (w.fix ? ' <span class="rv-fix">' + esc(w.fix) + '</span>' : '') + '</li>').join('') + '</ul>' : '';
  const good = rv.strengths.length ? '<div class="rv-sub">What is already good</div><ul class="rv-list">' + rv.strengths.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '';
  return '<div class="rv-card ' + b.tone + '"><div class="rv-top"><div class="rv-num"><b>' + score + '</b><small>/100</small></div><div class="rv-band"><span class="rv-k">Reviewer check</span><b>' + esc(b.label) + '</b><span>' + esc(b.says) + '</span></div></div>' +
    scale + '<details class="rv-more"><summary>What the score means</summary>' +
    '<p class="rv-how">An AI reviewer read the paper the way a strict conference reviewer would, and marked six parts out of 100. The score adds them up, with the first three counting most. 80 or more means ready to submit.</p>' +
    '<ul class="rv-parts">' + rows + '</ul>' + (moved ? '<p class="rv-how">' + esc(moved) + '</p>' : '') + (rv.summary ? '<p class="rv-how"><b>In one line:</b> ' + esc(rv.summary) + '</p>' : '') + good + fixes +
    '<p class="rv-note">' + ic('alert') + 'This is a guide to make the paper better, not a real journal\'s decision.</p></details></div>';
}
// The finished paper: the venue-format PDF (view, download), Open in Overleaf, and the other downloads, in one card.
function paperCardHTML(m) {
  const P = m.paper, o = m.output, V = VN.venueFor(P), st = pdfOf(m), id = m.id;
  const ready = st && st.state === 'ready' && !st.stale, making = st && st.state === 'making';
  const pages = ready ? (st.exact ? '' : 'about ') + plural(st.pages, 'page') : pagesText(P, V);
  const meta = ['Paper', V.name, pages, o.words.toLocaleString() + ' words'].filter(Boolean).join(' · ');
  const btn = (cls, act, icon, label, extra) => '<button class="btn ' + cls + '" data-act="' + act + '" data-id="' + id + '"' + (extra || '') + '>' + icon + '<span>' + label + '</span></button>';
  const small = (act, fmt, label) => '<button class="mini ghost" data-act="' + act + '" data-id="' + id + '"' + (fmt ? ' data-fmt="' + fmt + '"' : '') + '>' + ic(act === 'out-open' ? 'panelR' : 'download') + ' ' + label + '</button>';
  const overleaf = (main) => btn((main ? 'primary ' : '') + 'overleaf', 'paper-overleaf', ic('leaf'), 'Open in Overleaf', ' title="Opens this LaTeX project in a new Overleaf tab, ready to compile and edit"');
  const main = catalog.tex
    ? btn('primary', 'paper-pdf-view', making ? '<span class="spin"></span>' : ic('eye'), making ? 'Making the PDF…' : 'View the PDF') +
      btn('', 'paper-pdf-dl', ic('download'), 'Download PDF') + overleaf(false)
    : overleaf(true) + btn('', 'out-dl', ic('download'), 'LaTeX ZIP', ' data-fmt="latex"');
  const more = small('out-open', '', 'Open the text') + small('out-dl', 'office', 'Word') + (catalog.tex ? small('out-dl', 'latex', 'LaTeX ZIP') : small('out-dl', 'pdf', 'Simple PDF'));
  const ex = (type, icon, label, tip) => '<button class="mini" data-act="paper-extra" data-type="' + type + '" data-id="' + id + '" title="' + tip + '">' + ic(icon) + ' ' + label + '</button>';
  const extras = cur().readOnly ? '' : '<div class="pc-extra"><span>From this paper:</span>' + ex('slides', 'slides', 'Slides', 'Slides for a 10-minute talk, with the paper\'s charts') +
    ex('poster', 'layers', 'Poster', 'An A0 conference poster (PDF and LaTeX)') + ex('viva', 'note', 'Viva practice', 'Questions an examiner might ask, with model answers from your paper') + '</div>';
  const note = st && st.state === 'failed' && !st.stale ? '<div class="pc-note bad">' + ic('alert') + '<span>' + (st.latex
    ? 'The PDF didn\'t compile: ' + esc(shorten(st.message, 200)) + ' Open in Overleaf shows the same error next to its line.'
    : 'Couldn\'t make the PDF: ' + esc(shorten(st.message, 200)) + ' Open in Overleaf works meanwhile.') + '</span></div>'
    : '<div class="pc-note">' + ic('leaf') + '<span>' + (!catalog.tex ? 'Overleaf turns it into the ' + esc(V.name) + ' PDF: press Recompile, then Download PDF. '
      : V.files ? 'The PDF is a close preview: ' + esc(V.name) + '\'s own style files can\'t be included. Add them on Overleaf for the exact layout (the README says where). '
      : 'The PDF is the LaTeX in the ' + esc(V.name) + ' format, made the same way Overleaf makes it. ') + 'Read every section and check every reference before you submit: you are the author.</span></div>';
  return '<div class="outcard papercard"><span class="oc-ic">' + ic('doc') + '</span><div class="oc-t"><b>' + esc(o.title) + '</b><small>' + esc(meta) + '</small></div>' +
    '<div class="pc-main">' + main + '</div><div class="pc-more">' + more + '</div>' + extras + note + '</div>';
}
function renderReferences(body, chat) {
  const ws = chat.ws;
  if (!ws.sources.length) { body.innerHTML = emptyPane('book', 'No references yet', 'Paper mode finds them on Semantic Scholar or OpenAlex, and the paper cites only these.'); return; }
  const free = ws.sources.filter(x => x.p).length;
  body.innerHTML = '<div class="toolbar"><span class="tb-title">' + plural(ws.sources.length, 'reference') + '</span><span class="spacer"></span><span class="ws-title">' +
    (free ? free + ' with a free PDF · ' : '') + 'Numbered as in the paper</span></div>' +
    '<div class="src-list">' + ws.sources.map((x, i) => '<div class="src"><div class="fav">' + (i + 1) + '</div><div class="src-main"><div class="st">' + (x.u ? '<a href="' + esc(x.u) + '" target="_blank" rel="noopener noreferrer">' + esc(x.t) + '</a>' : esc(x.t)) + '</div><div class="sd">' + esc(x.d) + '</div><div class="ss">' + esc(x.s) + '</div></div>' +
      (x.p ? '<a class="src-pdf" href="' + esc(x.p) + '" target="_blank" rel="noopener noreferrer" title="A free, legal copy of this paper">' + ic('download') + 'PDF</a>' : '') + '</div>').join('') + '</div>' +
    (free ? '<p class="src-note">PDF opens a free, legal copy (open access or arXiv). Forge links to these papers; it doesn\'t copy them.</p>' : '');
}
// The LaTeX project: paper.tex in the venue's format, refs.bib (only the references it cites) and a README.
function latexFiles(P) {
  const V = VN.venueFor(P), body = P.outline.sections.map(s => P.sections[s.name] || '').join('\n');
  const found = P.findings || [];
  const warnings = IG.texWarnings(found);
  return {
    'paper.tex': PA.toLatex(Object.assign({}, P, { warnings: warnings }), V), 'refs.bib': PA.toBibtex(P.refs, body),
    'README.md': VN.readme(V, found.map(f => f.section + ': ' + f.problem), PA.refsInOrder(P).cited.map((r, i) => Object.assign({}, r, { n: i + 1 })).filter(r => /^https?:\/\//.test(r.pdf || '')))
  };
}
function downloadLatex(P) {
  const name = safeName(P.outline.title, 'paper');
  exportFile(() => downloadZip(latexFiles(P), name), name + '.zip');
}
// Overleaf's "Open in Overleaf" API: the project as one zip in a data URL, posted from a form in a new tab.
async function openInOverleaf(id, poster) {
  const m = cur().messages.find(x => x.id === id);
  const files = poster ? posterFiles(m) : m && m.paper && m.paper.outline ? latexFiles(m.paper) : null;
  if (!files) return;
  try {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    Object.keys(files).forEach(f => zip.file(f, files[f]));
    const b64 = await zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
    const form = document.createElement('form');
    form.method = 'POST'; form.action = 'https://www.overleaf.com/docs'; form.target = '_blank'; form.style.display = 'none';
    [['snip_uri', 'data:application/zip;base64,' + b64], ['engine', 'pdflatex'], ['main_document', poster ? 'poster.tex' : 'paper.tex']].forEach(([k, v]) => {
      const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; form.appendChild(i);
    });
    document.body.appendChild(form); form.submit(); form.remove();
  } catch (e) { toast('Couldn\'t open Overleaf: ' + ((e && e.message) || e)); }
}
// ---- The paper as a venue-format PDF. forge-tex (the server's PDF maker) compiles the same LaTeX as "LaTeX ZIP" and
// Open in Overleaf. Kept for this visit only (PDFs are large); "key" is the LaTeX it was made from, so a PDF of an
// earlier version of the paper says so instead of passing for the current one.
const paperPdfs = new Map();
function texKey(files) {
  const s = files['paper.tex'] + '\u0000' + files['refs.bib'];
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return s.length + ':' + h;
}
// What forge-tex gets: paper.tex and refs.bib, plus a stand-in for an official class Forge can't include.
function pdfProject(P) {
  const all = latexFiles(P), pre = VN.previewFiles(VN.venueFor(P));
  const files = Object.assign({ 'paper.tex': all['paper.tex'], 'refs.bib': all['refs.bib'] }, pre.files);
  return { files: files, exact: pre.exact, key: texKey(files) };
}
// A PDF kept in this browser from an earlier visit (engine/pdfstore.js) comes back without compiling again.
const pdfLooked = new Set();
function restorePdf(m) {
  if (!m || !m.paper || !m.paper.outline || paperPdfs.has(m.id) || pdfLooked.has(m.id)) return;
  pdfLooked.add(m.id);
  const proj = pdfProject(m.paper);
  getPdf(proj.key).then(row => {
    if (!row || paperPdfs.has(m.id)) return;
    paperPdfs.set(m.id, { state: 'ready', key: proj.key, exact: row.exact !== false, blob: row.blob, url: URL.createObjectURL(row.blob), pages: row.pages || 0, seconds: row.seconds || 0, problems: row.problems || [], kept: true });
    const chat = S.chats.find(c => c.messages.includes(m));
    if (chat && isCur(chat)) { renderMsg(chat, m); if (chat.ws.tab === 'pdf') renderWorkspace(); }
  });
}
function pdfOf(m) {
  const st = m && paperPdfs.get(m.id);
  if (!st) restorePdf(m);
  if (!st || !m.paper || !m.paper.outline) return null;
  if (st.state !== 'making') st.stale = st.key !== pdfProject(m.paper).key;
  return st;
}
function pdfMsg(chat) {
  const done = x => x.paper && x.paper.outline && x.output;
  return chat.messages.find(x => x.id === chat.ws.pdfFrom && done(x)) || chat.messages.filter(done).pop() || null;
}
function makePaperPdf(chat, m, again) {
  const P = m && m.paper;
  if (!P || !P.outline) return Promise.resolve(null);
  const old = paperPdfs.get(m.id), proj = pdfProject(P);
  if (old && old.state === 'making') return old.wait;
  if (old && old.state === 'ready' && old.key === proj.key && !again) return Promise.resolve(old);
  const st = { state: 'making', key: proj.key, exact: proj.exact, started: Date.now(), problems: [] };
  paperPdfs.set(m.id, st);
  const redraw = () => { if (!isCur(chat)) return; renderMsg(chat, m); if (chat.ws.tab === 'pdf') renderWorkspace(); };
  const tick = setInterval(() => { const el = document.getElementById('pdfWait'); if (el) el.textContent = Math.round((Date.now() - st.started) / 1000) + 's'; }, 1000);
  redraw();
  const compile = async () => {
    // Made before, in this browser: no need to wait for the PDF maker ("Make again" always compiles).
    const kept = again ? null : await getPdf(proj.key);
    if (kept) return { ok: true, kept: kept };
    if (!hooks.api || !hooks.api.paperPdf) throw new Error('This app can\'t reach the PDF maker.');
    return hooks.api.paperPdf(proj.files);
  };
  st.wait = compile().then(r => {
    if (r.kept) {
      Object.assign(st, { blob: r.kept.blob, url: URL.createObjectURL(r.kept.blob), pages: r.kept.pages || 0, seconds: r.kept.seconds || 0, problems: r.kept.problems || [], state: 'ready', kept: true });
      return;
    }
    st.problems = r.problems || []; st.seconds = r.seconds;
    if (r.ok && r.pdf) {
      const bin = atob(r.pdf), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      st.blob = new Blob([bytes], { type: 'application/pdf' }); st.url = URL.createObjectURL(st.blob);
      st.pages = r.pages || 0; st.state = 'ready';
      putPdf({ key: proj.key, blob: st.blob, pages: st.pages, seconds: st.seconds || 0, exact: proj.exact, problems: st.problems });
      // A real page count teaches the estimate for this venue (only from the venue's real layout).
      const V = VN.venueFor(P), est = proj.exact && st.pages ? PA.pageEstimate(P, V, { total: true }) : 0;
      if (est) learnPages(V.id, st.pages / est);
    } else { st.state = 'failed'; st.latex = true; st.message = r.message || 'LaTeX stopped with an error.'; }
  }, e => { st.state = 'failed'; st.latex = false; st.message = (e && e.message) || String(e); }).then(() => {
    clearInterval(tick);
    if (old && old.url) URL.revokeObjectURL(old.url);
    redraw();
    return st;
  });
  return st.wait;
}
function viewPaperPdf(chat, m) {
  chat.ws.pdfFrom = m.id; openPane(); setTab(chat, 'pdf'); scheduleSave();
  if (catalog.tex) makePaperPdf(chat, m);
}
async function downloadPaperPdf(chat, m) {
  const st = await makePaperPdf(chat, m);
  if (st && st.state === 'ready') download(safeName(m.paper.outline.title, 'paper') + '.pdf', st.blob, 'application/pdf');
  else if (st) toast('Couldn\'t make the PDF: ' + st.message);
}
function renderPdf(body, chat) {
  const m = pdfMsg(chat);
  if (!m) { body.innerHTML = emptyPane('file', 'No PDF yet', 'When the paper is finished, it shows here in the venue\'s own format, as it will be printed.'); return; }
  const V = VN.venueFor(m.paper), st = pdfOf(m), id = m.id;
  const b = (act, icon, label, cls) => '<button class="mini' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-id="' + id + '">' + ic(icon) + ' ' + label + '</button>';
  const ready = st && st.state === 'ready';
  const info = ready ? plural(st.pages, 'page') + (st.seconds ? ' · made in ' + Math.round(st.seconds) + 's' : '') : '';
  let h = '<div class="toolbar pdf-bar"><span class="tb-title">' + esc(V.name) + ' PDF</span>' + (info ? '<span class="ws-title">' + info + '</span>' : '') + '<span class="spacer"></span>' +
    (ready ? b('paper-pdf-dl', 'download', 'Download', 'primary') : '') + b('paper-overleaf', 'leaf', 'Open in Overleaf') +
    (catalog.tex && st && st.state !== 'making' ? b('paper-pdf-again', 'refresh', 'Make again') : '') + '</div>';
  if (!catalog.tex) {
    body.innerHTML = h + emptyPane('file', 'This server can\'t make the PDF', 'Its admin hasn\'t set up the PDF maker. Open in Overleaf compiles the same LaTeX: press Recompile there, then Download PDF.');
    return;
  }
  if (!st || st.state === 'making') {
    body.innerHTML = h + '<div class="ws-empty pdf-wait"><span class="spin"></span><div class="h">Making the ' + esc(V.name) + ' PDF… <span id="pdfWait">' + (st ? Math.round((Date.now() - st.started) / 1000) : 0) + 's</span></div>' +
      '<div>Forge compiles the LaTeX with the same TeX packages Overleaf uses. The first PDF in a while takes a minute or two while the PDF maker starts.</div></div>';
    if (!st) makePaperPdf(chat, m);
    return;
  }
  const notes = [];
  if (st.stale) notes.push('<div class="pdf-note">' + ic('alert') + '<span>The paper changed after this PDF was made.</span>' + b('paper-pdf-again', 'refresh', 'Make it again', 'primary') + '</div>');
  if (!st.exact) notes.push('<div class="pdf-note">' + ic('alert') + '<span>' + esc(V.name) + '\'s own style files can\'t be included, so this preview uses a ' +
    (V.kind === 'sn' ? 'stand-in for its class' : 'plain layout') + ': the layout and page count are close, not exact. Open in Overleaf and add the official files (the README says where) for the real one.</span></div>');
  const probs = st.problems || [], errs = probs.filter(p => p.level === 'error');
  const list = probs.length ? '<details class="out-text pdf-probs"' + (st.state === 'failed' ? ' open' : '') + '><summary>' + (errs.length ? plural(errs.length, 'error') : plural(probs.length, 'warning')) + ' from LaTeX</summary><ul class="gate-list">' +
    probs.map(p => '<li><b>' + (p.level === 'error' ? 'Error' : 'Warning') + (p.line ? ', line ' + p.line : '') + ':</b> ' + esc(p.message) + '</li>').join('') + '</ul></details>' : '';
  if (st.state === 'failed') {
    body.innerHTML = h + '<div class="pdf-fail"><div class="errbox">' + ic('alert') + '<span>' + (st.latex ? 'The PDF didn\'t compile: ' : 'Couldn\'t make the PDF: ') + esc(st.message) + '</span></div>' + list +
      '<p class="paper-tip">' + (st.latex ? 'Open in Overleaf shows the same error next to its line, so you can fix it there. Or ask here, for example "Fix the LaTeX error in the Method".'
        : 'Press Make again in a minute. Meanwhile Open in Overleaf makes the same PDF: press Recompile there, then Download PDF.') + '</p></div>';
    return;
  }
  body.innerHTML = h + notes.join('') + list + '<iframe class="pdf-frame" title="' + esc(V.name) + ' PDF of the paper" src="' + st.url + '#navpanes=0&view=FitH"></iframe>';
}

// The box when the integrity gate stops a paper: the unsupported claims, and the author's two choices.
function integrityStopHTML(m) {
  const list = (m.paper && m.paper.gateHeld) || [];
  return '<div class="paused gate-stop"><div class="p-head">' + ic('alert') + '<b>Stopped · claims to check</b></div>' +
    '<div class="p-msg">' + esc(m.paused.message) + ' Forge rewrote the sections once and they are still there, so the paper stops here instead of stating them as fact.</div>' +
    '<ul class="gate-list">' + list.slice(0, 8).map(f => '<li><b>' + esc(f.section) + ':</b> ' + (f.sentence ? '<q>' + esc(shorten(f.sentence, 220)) + '</q> ' : '') + esc(f.problem) + '</li>').join('') + '</ul>' +
    (list.length > 8 ? '<div class="p-tip">And ' + plural(list.length - 8, 'more') + '.</div>' : '') +
    '<div class="p-actions"><button class="mini primary" data-act="paper-gate" data-choice="remove" data-id="' + m.id + '">' + ic('x') + ' Remove these sentences</button>' +
    '<button class="mini" data-act="paper-gate" data-choice="keep" data-id="' + m.id + '">Keep them and continue</button></div>' +
    '<div class="p-tip">Kept claims are listed under the paper and marked as warnings at the top of paper.tex.</div></div>';
}
function paperGateChoice(id, choice) {
  const chat = cur(), m = chat.messages.find(x => x.id === id);
  if (!m || !m.paper || chat.running || chat.readOnly) return;
  m.paper.gateDecision = choice === 'keep' ? 'keep' : 'remove';
  resume(id);
}
// The template picker beside the composer in a Paper chat.
function venuePickerHTML(chat) {
  const at = chat.ws.paperVenue || 'auto';
  return '<label class="venue-pick" title="The format and author guidelines the paper follows">' + ic('doc') +
    '<select id="paperVenue" aria-label="Paper template"' + (chat.readOnly ? ' disabled' : '') + '><option value="auto"' + (at === 'auto' ? ' selected' : '') + '>Template: from your request</option>' +
    VN.VENUE_ORDER.map(id => '<option value="' + id + '"' + (at === id ? ' selected' : '') + '>' + esc(VN.venueOf(id).name) + '</option>').join('') + '</select></label>' +
    (at === 'auto' || VN.venueOf(at).styles ? stylePickerHTML(chat, at) : '') +
    (chat.readOnly ? '' : '<button class="hint-link src-btn" data-act="paper-sources" title="Papers you want to cite, and your own notes and results">' + ic('book') + '<span class="l-long">' + esc(sourcesLabel(chat)) + '</span><span class="l-short">Sources' + (sourcesCount(chat) ? ' (' + sourcesCount(chat) + ')' : '') + '</span></button>' +
      '<button class="hint-link src-btn" data-act="paper-check-open" title="Check a paper you wrote: references, format and a reviewer score">' + ic('check') + '<span class="l-long">Check my paper</span><span class="l-short">Check</span></button>');
}

// The reference style (IEEE, APA or Harvard) for a plain article, arXiv or a college report; conferences and journals have their own.
function stylePickerHTML(chat, at) {
  const st = chat.ws.paperStyle || 'auto', own = at === 'report' ? 'IEEE' : 'numbered';
  return '<label class="venue-pick style-pick" title="How the references look: IEEE numbers them [1]; APA and Harvard write (Author, Year)">' + ic('book') +
    '<select id="paperStyle" aria-label="Reference style"' + (chat.readOnly ? ' disabled' : '') + '><option value="auto"' + (st === 'auto' ? ' selected' : '') + '>References: ' + (at === 'auto' ? 'from your request' : own) + '</option>' +
    VN.STYLE_ORDER.map(id => '<option value="' + id + '"' + (st === id ? ' selected' : '') + '>' + esc(VN.STYLES[id].name) + '</option>').join('') + '</select></label>';
}
/** The reference style for a paper: the one the request names, else the one picked; null keeps the format's own. */
function paperStyleFor(chat, words, venue) {
  if (!VN.venueOf(venue).styles) return null;
  const said = VN.detectStyle(words) || (venue === 'report' && /\bIEEE\b/.test(words) ? 'ieee' : null);
  if (said) { chat.ws.paperStyle = said; return said; }
  return chat.ws.paperStyle && chat.ws.paperStyle !== 'auto' ? chat.ws.paperStyle : null;
}

// ---- Your sources: the papers the author wants cited (checked on Semantic Scholar and OpenAlex) and their own notes.
const MAX_MINE = 40, MAX_NOTE_FILES = 6;
function sourcesCount(chat) { const s = chat.ws.paperSources || {}; return (s.refs || []).length + (s.notes || []).length; }
function sourcesLabel(chat) {
  const s = chat.ws.paperSources || {}, n = (s.refs || []).length, f = (s.notes || []).length;
  return n || f ? 'Your sources: ' + [n ? plural(n, 'paper') : '', f ? plural(f, 'notes file') : ''].filter(Boolean).join(', ') : 'Add your sources';
}
/** The notes a new paper is written from: the person's message, then their notes files, within the notes limit. */
function paperNotes(words, src) {
  const files = (src.notes || []).map(n => '\n\n# From ' + n.name + '\n' + n.text).join('');
  return (words + files).slice(0, PAPER_NOTES);
}
const PS = { busy: false, status: '', err: false, job: 0 };
function openPaperSources() {
  const chat = cur();
  if (!chat || !isPaper(chat) || chat.readOnly) return;
  modalKind = 'paper-src'; PS.status = ''; PS.err = false;
  chat.ws.paperSources = chat.ws.paperSources || { refs: [], notes: [], flagged: [], only: false };
  $('#shareTitle').textContent = 'Your sources';
  $('#shareSub').textContent = 'Papers you want to cite, and your own notes and results.';
  renderPaperSources();
  $('#shareModal').classList.add('open');
}
function renderPaperSources() {
  if (modalKind !== 'paper-src') return;
  const chat = cur(), s = chat.ws.paperSources, refs = s.refs || [], notes = s.notes || [], bad = s.flagged || [];
  const noteWords = notes.reduce((a, n) => a + n.words, 0), limitWords = Math.round(PAPER_NOTES / 6);
  const drop = (id, input, accept, title, sub) => '<label class="gh-drop ps-drop" id="' + id + '">' + ic('upload') + '<b>' + title + '</b><span>' + sub + '</span>' +
    '<input type="file" id="' + input + '" accept="' + accept + '" multiple hidden></label>';
  $('#shareBody').innerHTML = '<div class="ps">' +
    '<div class="gh-sec"><h4>Papers you want to cite</h4><p>Add a .bib file, the papers\' PDFs, or paste a reference list in any style. Forge looks up each one on Semantic Scholar and OpenAlex: the real ones are cited first, and any it can\'t find are listed so you can check them.</p>' +
    drop('psDrop', 'psFiles', '.pdf,.bib,.txt,.md,.ris', 'Choose files', 'PDF, .bib or a text file · or drop them here') +
    '<textarea class="input ps-paste" id="psPaste" rows="3" placeholder="Or paste a reference list here (IEEE, APA, Harvard, MLA…)" aria-label="Reference list"></textarea>' +
    '<div class="ps-row"><button class="btn" data-act="ps-lookup"' + (PS.busy ? ' disabled' : '') + '>' + (PS.busy ? '<span class="spin"></span>' : ic('search')) + 'Look them up</button>' +
    '<label class="ps-only"><input type="checkbox" id="psOnly"' + (s.only ? ' checked' : '') + (refs.length ? '' : ' disabled') + '> Cite only these papers (no search)</label></div>' +
    '<div class="gh-status' + (PS.err ? ' err' : '') + '" id="psStatus" role="status">' + esc(PS.status) + '</div>' +
    (refs.length ? '<ul class="ps-list">' + refs.map((r, i) => '<li class="ok">' + ic('check') + '<div><b>' + esc(r.title) + '</b><span>' + esc([PK.authorsShort(r.authors), r.year, r.venue].filter(Boolean).join(' · ')) + (r.note ? ' · ' + esc(r.note) : '') + '</span></div>' +
      '<button class="icon-btn" data-act="ps-drop-ref" data-i="' + i + '" aria-label="Remove" title="Remove">' + ic('x') + '</button></li>').join('') + '</ul>' : '') +
    (bad.length ? '<div class="ps-bad"><b>' + ic('alert') + plural(bad.length, 'reference') + ' to check</b><ul class="ps-list">' + bad.map((r, i) => '<li class="' + esc(r.status) + '">' + ic(r.status === 'error' ? 'clock' : 'x') +
      '<div><b>' + esc(r.title || r.raw) + '</b><span>' + esc(r.note) + '</span></div><button class="icon-btn" data-act="ps-drop-bad" data-i="' + i + '" aria-label="Dismiss" title="Dismiss">' + ic('x') + '</button></li>').join('') + '</ul></div>' : '') +
    '</div><div class="gh-sep"></div>' +
    '<div class="gh-sec"><h4>Your notes and results</h4><p>Your own notes, results or an earlier draft. Forge writes the paper from these and uses only your numbers.</p>' +
    drop('psNotesDrop', 'psNotes', '.pdf,.docx,.txt,.md,.tex,.csv', 'Choose files', 'PDF, Word (.docx) or text · or drop them here') +
    (notes.length ? '<ul class="ps-list">' + notes.map((n, i) => '<li class="ok">' + ic('doc') + '<div><b>' + esc(n.name) + '</b><span>' + n.words.toLocaleString() + ' words' + (n.cut ? ' · only the first part is used' : '') + '</span></div>' +
      '<button class="icon-btn" data-act="ps-drop-note" data-i="' + i + '" aria-label="Remove" title="Remove">' + ic('x') + '</button></li>').join('') + '</ul>' +
      (noteWords > limitWords ? '<p class="gh-note">Together these are about ' + noteWords.toLocaleString() + ' words. Forge reads about the first ' + limitWords.toLocaleString() + ' words of notes, so keep the most important file first.</p>' : '') : '') +
    '</div><p class="gh-note">Files are read in your browser. Only the titles and DOIs are sent to look the papers up. A new paper in this chat uses these sources; a paper already written uses them when you ask for a change.</p></div>';
  [['psDrop', psAddFiles], ['psNotesDrop', psAddNotes]].forEach(([id, fn]) => {
    const d = $('#' + id);
    d.addEventListener('dragover', e => { e.preventDefault(); d.classList.add('over'); });
    d.addEventListener('dragleave', () => d.classList.remove('over'));
    d.addEventListener('drop', e => { e.preventDefault(); d.classList.remove('over'); if (e.dataTransfer && e.dataTransfer.files.length) fn([...e.dataTransfer.files]); });
  });
}
function psStatus(t, err) { PS.status = t; PS.err = !!err; const el = $('#psStatus'); if (el) { el.textContent = t; el.classList.toggle('err', !!err); } }
/** Look references up ten at a time (the server's limit). The real ones join the chat's sources; the rest are listed to check. */
async function lookUpRefs(items, onProgress) {
  const test = getModel().mode === 'mock', out = [];
  for (let i = 0; i < items.length; i += 10) {
    if (onProgress) onProgress(Math.min(i + 10, items.length), items.length);
    const batch = items.slice(i, i + 10);
    const r = await hooks.api.paperCheck(batch.map(x => ({ title: x.title || '', year: x.year || null, doi: x.doi || '' })), test);
    r.results.forEach((res, k) => out.push(Object.assign({ item: batch[k] }, res)));
  }
  return out;
}
async function psLookup(items) {
  const chat = cur(), s = chat.ws.paperSources, job = ++PS.job;
  if (!items.length) { psStatus('Forge found no references in that. Paste one reference per line, or add a .bib file.', true); return; }
  if (!hooks.api.paperCheck || catalog.papers === false) { psStatus('Reference search is turned off on this server.', true); return; }
  PS.busy = true; renderPaperSources();
  let found = 0, flagged = 0;
  try {
    const res = await lookUpRefs(items, (n, all) => { if (job === PS.job) psStatus('Looking up ' + n + ' of ' + plural(all, 'reference') + '…'); });
    if (job !== PS.job) return;
    res.forEach(r => {
      const it = r.item;
      if (r.status === 'found' && r.paper) {
        const p = Object.assign({}, r.paper, { mine: true, note: r.note || '' });
        if (String(p.abstract || '').length < 40 && it.abstract) p.abstract = it.abstract;
        s.refs = PK.addSources(s.refs, [p], MAX_MINE); found++;
      } else {
        s.flagged = (s.flagged || []).filter(x => x.title !== it.title).concat([{ title: it.title, raw: it.raw, status: r.status, note: r.note || 'Not found.' }]).slice(-30); flagged++;
      }
    });
    PS.status = 'Added ' + plural(found, 'paper') + (flagged ? ' · ' + plural(flagged, 'reference') + ' to check below' : '') + '.'; PS.err = false;
  } catch (e) {
    if (job === PS.job) { PS.status = (e && e.message) || 'Couldn\'t look the references up.'; PS.err = true; }
  } finally {
    if (job === PS.job) { PS.busy = false; scheduleSave(); renderPaperSources(); updateComposer(); }
  }
}
async function psAddFiles(files) {
  const items = [];
  for (const f of files.slice(0, 20)) {
    psStatus('Reading ' + f.name + '…');
    try {
      const r = await RF.readFile(f);
      if (r.kind === 'pdf') { const ref = PK.pdfRef(r); if (ref.title || ref.doi) items.push(ref); }
      else items.push(...PK.refsFromText(r.text, 60));
    } catch (e) { psStatus(e.message, true); return; }
  }
  await psLookup(items.slice(0, 60));
}
async function psAddNotes(files) {
  const chat = cur(), s = chat.ws.paperSources;
  for (const f of files) {
    if ((s.notes || []).length >= MAX_NOTE_FILES) { PS.status = 'You can add up to ' + MAX_NOTE_FILES + ' notes files.'; PS.err = true; break; }
    psStatus('Reading ' + f.name + '…');
    try {
      const r = await RF.readFile(f);
      s.notes = (s.notes || []).filter(n => n.name !== r.name).concat([{ name: r.name, text: r.text.slice(0, PAPER_NOTES), words: PA.wordCount(r.text), cut: r.text.length > PAPER_NOTES || r.cut }]);
      PS.status = 'Added ' + r.name + '.'; PS.err = false;
    } catch (e) { PS.status = e.message; PS.err = true; }
  }
  scheduleSave(); renderPaperSources(); updateComposer();
}
// ---- Check my paper: a draft the author wrote, checked without changing it. Every reference is looked up,
// the venue's rules and the citations are checked without a model, and the reviewer scores it with what to fix.
const MAX_DRAFT = 150000, MAX_CHECK_REFS = 60;
const PC = { file: null, status: '', err: false, busy: false };
function openPaperCheck() {
  const chat = cur();
  if (!chat || !isPaper(chat) || chat.readOnly || chat.running) return;
  modalKind = 'paper-check'; PC.file = null; PC.status = ''; PC.err = false; PC.busy = false;
  $('#shareTitle').textContent = 'Check my paper';
  $('#shareSub').textContent = 'A paper you wrote, checked before a teacher or a journal sees it.';
  renderPaperCheck();
  $('#shareModal').classList.add('open');
}
function renderPaperCheck() {
  if (modalKind !== 'paper-check') return;
  const chat = cur(), at = chat.ws.paperVenue && chat.ws.paperVenue !== 'auto' ? chat.ws.paperVenue : 'article';
  $('#shareBody').innerHTML = '<div class="ps">' +
    '<div class="gh-sec"><h4>Your paper</h4><p>Forge checks every reference on Semantic Scholar and OpenAlex, the format rules and every citation, and an AI reviewer gives it a score out of 100 with what to fix first. Your paper isn\'t changed.</p>' +
    '<label class="gh-drop ps-drop" id="pcDrop">' + ic('upload') + '<b>' + (PC.file ? esc(PC.file.name) : 'Choose your paper') + '</b><span>' +
      (PC.file ? PC.file.words.toLocaleString() + ' words read · choose another file to change it' : 'PDF, Word (.docx), LaTeX (.tex) or text · or drop it here') + '</span>' +
      '<input type="file" id="pcFile" accept=".pdf,.docx,.tex,.txt,.md" hidden></label>' +
    (PC.file ? '' : '<textarea class="input ps-paste" id="pcPaste" rows="4" placeholder="Or paste the whole text of your paper here, with its reference list" aria-label="Your paper\'s text"></textarea>') +
    '<div class="ps-row"><label class="ps-only">Check it against <select id="pcVenue" class="input pc-venue">' +
      VN.VENUE_ORDER.map(id => '<option value="' + id + '"' + (id === at ? ' selected' : '') + '>' + esc(VN.venueOf(id).name) + '</option>').join('') + '</select></label></div>' +
    '<div class="ps-row"><button class="btn primary" data-act="pc-run"' + (PC.busy ? ' disabled' : '') + '>' + ic('check') + 'Check my paper</button></div>' +
    '<div class="gh-status' + (PC.err ? ' err' : '') + '" id="pcStatus" role="status">' + esc(PC.status) + '</div></div>' +
    '<p class="gh-note">The file is read in your browser. The text goes to the AI model you picked for the review (one prompt), and the reference titles to Semantic Scholar and OpenAlex.</p></div>';
  const d = $('#pcDrop');
  d.addEventListener('dragover', e => { e.preventDefault(); d.classList.add('over'); });
  d.addEventListener('dragleave', () => d.classList.remove('over'));
  d.addEventListener('drop', e => { e.preventDefault(); d.classList.remove('over'); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) pcRead(f); });
}
async function pcRead(file) {
  PC.busy = true; PC.status = 'Reading ' + file.name + '…'; PC.err = false; renderPaperCheck();
  try {
    const r = await RF.readFile(file);
    PC.file = { name: r.name, text: r.text.slice(0, MAX_DRAFT), words: PA.wordCount(r.text) };
    PC.status = r.cut ? 'This is a long file: Forge checks the first part.' : '';
  } catch (e) { PC.status = e.message; PC.err = true; }
  PC.busy = false; renderPaperCheck();
}
function pcRun() {
  if (PC.busy) return;
  const paste = $('#pcPaste') ? $('#pcPaste').value.trim() : '';
  const file = PC.file || (paste ? { name: 'Pasted text', text: paste.slice(0, MAX_DRAFT) } : null);
  if (!file || file.text.replace(/\s/g, '').length < 400) { PC.status = file ? 'That is too short to check. Add the whole paper, with its reference list.' : 'Choose your paper, or paste its text.'; PC.err = true; renderPaperCheck(); return; }
  const venue = $('#pcVenue').value;
  closeShare();
  send('Check my paper: ' + file.name + ' (against ' + VN.venueOf(venue).name + ')', { draft: { name: file.name, text: file.text, venue: venue } });
}
async function runPaperCheck(ctx) {
  const chat = ctx.chat, msg = ctx.msg, at = chat.messages.indexOf(msg);
  const um = chat.messages.slice(0, at).reverse().find(x => x.role === 'user'), draft = um && um.draft;
  msg.paused = null; msg.error = null; msg.note = null;
  if (!draft) throw new Error('The paper to check is missing. Choose Check my paper again.');
  const C = msg.check = msg.check || { id: uid(), stage: 'read', name: draft.name, venue: draft.venue || 'article' };
  const V = VN.venueOf(C.venue);
  ctx.guardRequest = um.text;
  if (!C.doc) {
    const st = addStep(ctx, { label: 'Reading your paper', detail: C.name });
    C.doc = PK.splitDraft(draft.text, draft.name);
    st.detail = C.doc.words.toLocaleString() + ' words · ' + plural(C.doc.sections.length, 'section') + (C.doc.abstract ? ' and an abstract' : '') + ' · ' + C.doc.sections.slice(0, 6).map(s => s.name).join(', ');
    endStep(ctx, st); scheduleSave();
  }
  if (!C.refs) {
    ctx.check();
    const items = PK.refsFromText(C.doc.refsText, MAX_CHECK_REFS + 1);
    const st = addStep(ctx, { label: 'Checking every reference', detail: items.length ? plural(Math.min(items.length, MAX_CHECK_REFS), 'reference') : 'no reference list found' });
    if (items.length && hooks.api.paperCheck && catalog.papers !== false) {
      const res = await lookUpRefs(items.slice(0, MAX_CHECK_REFS), (n, all) => { st.detail = 'Looking up ' + n + ' of ' + all; renderMsg(chat, msg); });
      C.refs = res.map((r, i) => ({ n: i + 1, raw: r.item.raw, title: r.item.title, status: r.status, note: r.note || '', paper: r.paper ? { title: r.paper.title, year: r.paper.year, venue: r.paper.venue, url: r.paper.url } : null }));
      const c = PK.refCounts(C.refs);
      st.detail = c.found + ' of ' + c.total + ' found' + (c.notFound ? ' · ' + c.notFound + ' not found' : '') + (c.different ? ' · ' + c.different + ' with another paper\'s DOI' : '') + (items.length > MAX_CHECK_REFS ? ' · the first ' + MAX_CHECK_REFS + ' checked' : '');
      endStep(ctx, st, c.notFound || c.different ? 'error' : 'done');
    } else {
      C.refs = [];
      if (items.length) st.detail = 'Reference search is turned off on this server, so the references weren\'t checked';
      endStep(ctx, st, items.length ? 'error' : 'done');
    }
    scheduleSave();
  }
  if (!C.rules) {
    const st = addStep(ctx, { label: 'Checking the format and citations', detail: V.name });
    C.rules = PK.draftChecks(C.doc, V, PK.refsFromText(C.doc.refsText, 200));
    const fix = C.rules.filter(r => r.level === 'fix').length, chk = C.rules.filter(r => r.level === 'check').length;
    st.detail = (fix ? plural(fix, 'thing') + ' to fix' : 'nothing to fix') + (chk ? ' · ' + chk + ' to check' : '') + ' · ' + V.name;
    endStep(ctx, st, fix ? 'error' : 'done'); scheduleSave();
  }
  if (!C.review) {
    ctx.check();
    const findings = C.rules.filter(r => r.level !== 'tip').map(r => ({ section: '', problem: r.title + ': ' + r.detail }))
      .concat((C.refs || []).filter(r => r.status === 'not_found' || r.status === 'different').slice(0, 5).map(r => ({ section: '', problem: 'Reference ' + r.n + ' (' + shorten(r.title || r.raw, 80) + '): ' + r.note })));
    const st = addStep(ctx, { label: 'Reviewer check', detail: 'marking six parts out of 100' });
    const text = await paperCall(ctx, PA.reviewSystem(), PA.reviewPrompt(PK.checkReviewInput(C.doc, findings)), { step: st, detail: 'reviewer' });
    C.review = PA.parseReview(text, C.doc.sections.map(s => s.name));
    if (C.review) { C.review.findings = []; st.detail = 'Score ' + Math.round(C.review.score) + ' of 100 · ' + PK.bandPlain(C.review.score).label.toLowerCase(); endStep(ctx, st); }
    else { st.detail = 'The reviewer\'s answer couldn\'t be read, so the report has no score. The other checks are done.'; endStep(ctx, st, 'error'); C.review = null; C.noReview = true; }
    scheduleSave();
  }
  C.stage = 'done';
  msg.text = PK.checkReport(C, V.name);
  msg.output = Object.assign(outputMeta(msg.text, '', null, null), { file: null });
  const ws = chat.ws;
  ws.doc = msg.text; ws.docWriting = false; ws.outFrom = msg.id; ws.docOther = msg.id;
  if (chat.autoTitle === 'first') { chat.title = shorten('Check: ' + (C.doc.title || C.name), 60); chat.autoTitle = 'done'; renderHistory(); }
  if (isCur(chat)) setTab(chat, 'document');
  renderMsg(chat, msg); scheduleSave();
}
// Under a finished check: the score card and what the checks found, in a line each.
function checkInfoHTML(m) {
  const C = m.check;
  if (!C || !C.doc) return '';
  const c = PK.refCounts(C.refs), fix = (C.rules || []).filter(r => r.level === 'fix').length, chk = (C.rules || []).filter(r => r.level === 'check').length;
  const bits = [ic('doc') + '<span>' + esc(C.name) + ' · ' + C.doc.words.toLocaleString() + ' words · checked against ' + esc(VN.venueOf(C.venue).name) + '</span>',
    ic('book') + '<span>' + (c.total ? 'References: <b>' + c.found + ' of ' + c.total + '</b> found' + (c.notFound ? ' · <b class="bad">' + c.notFound + ' not found</b>' : '') + (c.different ? ' · <b class="bad">' + c.different + ' wrong DOI</b>' : '') : 'No reference list found') + '</span>',
    ic('list') + '<span>Format and citations: ' + (fix ? '<b class="bad">' + fix + ' to fix</b>' : 'nothing to fix') + (chk ? ' · ' + chk + ' to check' : '') + '</span>'];
  return '<div class="paper-info">' + bits.map(b => '<span class="pi">' + b + '</span>').join('') + '</div>' + (C.review ? reviewCardHTML(C.review, null) : '');
}
// ---- From a finished paper: slides for the talk, an A0 poster and viva practice (engine/paperkit.js).
const EXTRA_ASK = { slides: 'Make slides for a talk from the paper', poster: 'Make a poster from the paper', viva: 'Viva practice: questions an examiner might ask about the paper' };
const donePaper = (chat, before) => chat.messages.slice(0, before == null ? chat.messages.length : before).reverse().find(m => m.kind === 'paper' && m.paper && m.paper.stage === 'done' && m.paper.outline);
function paperExtra(id, type) {
  const chat = cur();
  if (!chat || chat.running || chat.readOnly || !EXTRA_ASK[type]) return;
  send(EXTRA_ASK[type], { extra: { type: type, of: id } });
}
async function runPaperExtra(ctx) {
  const chat = ctx.chat, msg = ctx.msg, at = chat.messages.indexOf(msg), ws = chat.ws;
  const um = chat.messages.slice(0, at).reverse().find(x => x.role === 'user'), ex = (um && um.extra) || {};
  const src = (ex.of && chat.messages.find(m => m.id === ex.of && m.paper && m.paper.stage === 'done')) || donePaper(chat, at);
  msg.paused = null; msg.error = null; msg.note = null;
  if (!src) throw new Error('Write the paper first: slides, a poster and viva practice are made from a finished paper.');
  const P = src.paper, type = ex.type || 'slides';
  msg.extra = msg.extra || { id: uid(), type: type, of: src.id };
  ctx.guardRequest = um.text;
  const about = 'from "' + shorten(P.outline.title, 50) + '"';
  if (type === 'slides') {
    const st = addStep(ctx, { label: 'Making the slides', detail: about });
    const text = await paperCall(ctx, PK.slidesSystem(), PK.slidesPrompt(P), { step: st, detail: 'slide writer' });
    let deck = text.trim(), slides = parseSlides(deck, '');
    if (!slides || slides.length < 4) { deck = PK.slidesFromPaper(P); slides = parseSlides(deck, ''); st.detail = 'The model\'s slides weren\'t usable, so Forge made them from the paper\'s own sentences'; }
    // A chart for each of the paper's figures the slides left out, before the last slide.
    const tables = PK.figureTables(P.figures);
    if (tables.length && !slides.some(s => s.type === 'chart')) {
      const parts = deck.split(/^\s*---\s*$/m), add = tables.map(t => '# ' + shorten(t.caption.replace(/\.$/, ''), 60) + '\n\n' + t.caption + '\n\n' + t.table);
      parts.splice(/thank/i.test(parts[parts.length - 1]) ? parts.length - 1 : parts.length, 0, ...add);
      deck = parts.map(p => p.trim()).join('\n\n---\n\n'); slides = parseSlides(deck, '');
    }
    st.detail = (st.detail && /usable/.test(st.detail) ? st.detail + ' · ' : '') + plural(slides.length, 'slide') + (slides.some(s => s.type === 'chart') ? ' · charts from the paper\'s own numbers' : '');
    endStep(ctx, st);
    msg.text = deck; ws.slides = slides; ws.slideIdx = 0; ws.slidesTitle = slides[0].title; ws.outFrom = msg.id;
    msg.output = Object.assign(outputMeta(deck, '', slides, null), { file: null });
    if (isCur(chat)) setTab(chat, 'slides');
  } else if (type === 'poster') {
    const st = addStep(ctx, { label: 'Making the poster', detail: about });
    const text = await paperCall(ctx, PK.posterSystem(), PK.posterPrompt(P), { step: st, detail: 'poster writer' });
    let poster = PK.parsePoster(text);
    st.detail = poster ? plural(poster.blocks.length, 'block') : 'The model\'s poster text wasn\'t usable, so Forge used the paper\'s own sentences';
    poster = poster || PK.posterFromPaper(P);
    if ((P.figures || []).length) st.detail += ' · ' + plural(P.figures.length, 'figure') + ' from the paper';
    endStep(ctx, st);
    msg.extra.poster = poster;
    msg.text = PK.posterMarkdown(P, poster);
    ws.doc = msg.text; ws.docWriting = false; ws.outFrom = msg.id; ws.docOther = msg.id;
    msg.output = Object.assign(outputMeta(msg.text, '', null, null), { file: null, title: 'Poster: ' + P.outline.title });
    if (isCur(chat)) setTab(chat, 'document');
  } else {
    const st = addStep(ctx, { label: 'Writing viva questions', detail: about });
    const text = await paperCall(ctx, PK.vivaSystem(), PK.vivaPrompt(P), { step: st, detail: 'examiner' });
    let spec = PK.parseViva(text, P);
    st.detail = spec ? plural(spec.cards.length, 'question') + ' with model answers' : 'The model\'s questions weren\'t usable, so Forge asked the usual ones, answered from the paper';
    spec = CD.normCard('quiz', spec || PK.vivaFromPaper(P));
    endStep(ctx, st);
    setCard(msg, { kind: 'quiz', spec: spec });
    msg.text = 'Questions an examiner might ask about your paper. Answer each one out loud first, then flip the card to compare with a model answer from your paper.';
  }
  renderMsg(chat, msg); scheduleSave();
}
// The poster card: the A0 PDF (made by the PDF maker), Open in Overleaf and the LaTeX file.
const posterPdfs = new Map();
function posterFiles(m) {
  const src = m && m.extra && m.extra.poster && cur().messages.find(x => x.id === m.extra.of && x.paper);
  return src ? { 'poster.tex': PK.posterLatex(src.paper, m.extra.poster) } : null;
}
function posterCardHTML(m) {
  const n = m.extra.poster.blocks.length, st = posterPdfs.get(m.id), making = st === 'making';
  const src = cur().messages.find(x => x.id === m.extra.of && x.paper), figs = src ? (src.paper.figures || []).length : 0;
  const btn = (cls, act, icon, label) => '<button class="btn ' + cls + '" data-act="' + act + '" data-id="' + m.id + '">' + icon + '<span>' + label + '</span></button>';
  return '<div class="outcard papercard"><span class="oc-ic">' + ic('layers') + '</span><div class="oc-t"><b>' + esc(m.output.title) + '</b><small>' + esc(['A0 poster', plural(n, 'block'), figs ? plural(figs, 'figure') : ''].filter(Boolean).join(' · ')) + '</small></div>' +
    '<div class="pc-main">' + (catalog.tex ? btn('primary', 'poster-pdf', making ? '<span class="spin"></span>' : ic('download'), making ? 'Making the PDF…' : 'Poster PDF') : '') +
    btn(catalog.tex ? '' : 'primary', 'poster-overleaf', ic('leaf'), 'Open in Overleaf') + '</div>' +
    '<div class="pc-more"><button class="mini ghost" data-act="out-open" data-id="' + m.id + '">' + ic('panelR') + ' Open the text</button><button class="mini ghost" data-act="poster-tex" data-id="' + m.id + '">' + ic('download') + ' LaTeX file</button></div>' +
    '<div class="pc-note">' + ic('leaf') + '<span>An A0 portrait poster in LaTeX (tikzposter). Put your names where it says [Author names], and check every line before you print it.</span></div></div>';
}
async function posterPdf(id) {
  const chat = cur(), m = chat.messages.find(x => x.id === id), files = posterFiles(m);
  if (!files || posterPdfs.get(id) === 'making') return;
  posterPdfs.set(id, 'making'); renderMsg(chat, m);
  try {
    const r = await hooks.api.paperPdf(files, 'poster.tex');
    if (!r.ok) throw new Error(r.message || 'the LaTeX didn\'t compile');
    const bin = atob(r.pdf), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    download(safeName(m.output.title, 'poster') + '.pdf', new Blob([bytes], { type: 'application/pdf' }), 'application/pdf');
  } catch (e) { toast('Couldn\'t make the poster PDF: ' + ((e && e.message) || e) + ' Open in Overleaf works meanwhile.'); }
  posterPdfs.delete(id); renderMsg(chat, m);
}
function psRemove(list, i) {
  const s = cur().ws.paperSources;
  if (!s || !s[list]) return;
  s[list].splice(+i, 1);
  if (list === 'refs' && !s.refs.length) s.only = false;
  scheduleSave(); renderPaperSources(); updateComposer();
}

// ---------------------------------------------------------------- plan card
function runStateText(r, running) {
  const n = r.steps.length, at = Math.min(r.current, n - 1) + 1;
  if (r.status === 'planning') return ['Waiting for your approval', 'wait'];
  if (running) return [r.current >= n ? 'Final checks' : 'Building · step ' + at + ' of ' + n, 'run'];
  if (r.status === 'done') return ['Built', 'ok'];
  if (r.status === 'replaced') return ['Replaced by a newer plan', 'muted'];
  if (r.status === 'stopped') return ['Stopped at step ' + at + ' of ' + n, 'muted'];
  if (r.status === 'failed') return ['Error at step ' + at + ' of ' + n, 'err'];
  return ['Paused at step ' + at + ' of ' + n, 'warn'];
}
function runCardHTML(chat, m) {
  const r = m.run, running = !!(chat.running && chat.running.msg === m);
  const n = r.steps.length, doneN = r.steps.filter(x => x.status === 'done').length;
  const st = runStateText(r, running);
  let h = '<div class="run-card ' + st[1] + '"><div class="rc-head"><span class="rc-k">' + ic('list') + 'Plan</span>' +
    '<span class="rc-tpl" title="Starting template">' + ic('layers') + esc(TEMPLATE_NAMES[r.template] || r.template) + '</span><span class="spacer"></span>' +
    '<span class="rc-state">' + (running ? '<span class="spin"></span>' : '') + esc(st[0]) + '</span></div>';
  if (r.status !== 'planning') h += '<div class="rc-bar"><i style="width:' + (n ? doneN / n * 100 : 0).toFixed(1) + '%"></i></div>';
  if (r.editing) {
    return h + '<div class="rc-edit"><label for="planEdit-' + m.id + '">Steps, one per line</label><textarea id="planEdit-' + m.id + '" rows="' + Math.min(12, n + 2) + '">' + esc(r.steps.map(x => x.title).join('\n')) + '</textarea>' +
      '<label>Starting template</label><select data-change="run-template" data-id="' + m.id + '">' + TEMPLATE_INFO.map(t => '<option value="' + t[0] + '"' + (t[0] === r.template ? ' selected' : '') + '>' + esc(TEMPLATE_NAMES[t[0]]) + '</option>').join('') + '</select>' +
      '<div class="rc-actions"><button class="mini primary" data-act="run-save-plan" data-id="' + m.id + '">' + ic('check') + ' Save plan</button><button class="mini" data-act="run-cancel-edit" data-id="' + m.id + '">Cancel</button></div></div></div>';
  }
  h += '<ol class="rc-steps">' + r.steps.map((x, i) => {
    const live = running && x.status === 'running';
    const icon = live ? '<span class="spin"></span>' : x.status === 'done' ? ic('check') : x.status === 'failed' ? ic('x') : '<span class="rc-num">' + (i + 1) + '</span>';
    return '<li class="rc-step ' + (live ? 'running' : x.status) + '"><span class="rc-ic">' + icon + '</span><div class="rc-body"><div class="rc-t">' + esc(x.title) + '</div>' +
      noteHTML(chat, m, x, i) +
      (x.summary ? '<div class="rc-d">' + inlineMd(x.summary.replace(/<<<[^>\n]*>>>/g, '').trim()) + '</div>' : '') +
      (x.files && x.files.length ? '<div class="rc-files">' + x.files.slice(0, 6).map(p => '<button class="fchip sm" data-act="open-file" data-f="' + esc(p) + '" title="' + esc(p) + '">' + esc(p.split('/').pop()) + '</button>').join('') + (x.files.length > 6 ? '<span class="rc-more">+' + (x.files.length - 6) + '</span>' : '') + '</div>' : '') +
      (x.note ? '<div class="rc-d warn">' + esc(x.note) + '</div>' : '') + '</div></li>';
  }).join('') + '</ol>';
  const noted = r.steps.filter(x => x.comment).length;
  if (r.status === 'planning' && !running) h += '<div class="rc-actions"><button class="mini primary" data-act="run-approve" data-id="' + m.id + '">' + ic('play') + ' Approve and build</button>' +
    (noted ? '<button class="mini" data-act="run-revise" data-id="' + m.id + '" title="Make a new plan that follows your notes">' + ic('refresh') + ' Revise the plan (' + plural(noted, 'note') + ')</button>' : '') +
    '<button class="mini" data-act="run-edit" data-id="' + m.id + '">' + ic('pen') + ' Edit plan</button><span class="rc-hint">' +
    (noted ? 'Notes go with their steps when you approve. Revise the plan to change the steps first.' : 'Add a note to any step, or type what to change and send it.') + '</span></div>';
  else if (!running && ['paused', 'stopped', 'failed'].includes(r.status)) h += runPauseHTML(m);
  else if (!running && r.status === 'done') h += '<div class="rc-actions"><button class="mini" data-act="open-tab" data-tab="preview">' + ic('eye') + ' Preview</button><button class="mini" data-act="open-tab" data-tab="run">' + ic('terminal') + ' Run on my computer</button><button class="mini" data-act="dl-zip">' + ic('download') + ' Download ZIP</button></div>';
  return h + '</div>';
}
// Notes on plan steps. Before a step is built its note goes into that step's prompt; a note on a step that is
// already built (or being built) is a change, sent by itself when the build finishes.
let NOTING = null;   // { msg, i } while a note is being written
function noteAfter(r, x) { return r.status !== 'planning' && (x.status === 'done' || x.status === 'running' || x.noteUsed); }
function noteHTML(chat, m, x, i) {
  const r = m.run, can = !chat.readOnly && mineChat(chat) && ['planning', 'running', 'paused', 'stopped', 'failed'].includes(r.status) && !r.editing;
  if (NOTING && NOTING.msg === m.id && NOTING.i === i && can) {
    const after = noteAfter(r, x);
    return '<form class="rc-note-form" id="rcNoteForm" data-id="' + m.id + '" data-i="' + i + '"><input class="input" id="rcNoteText" maxlength="1000" value="' + esc(x.comment || '') + '" placeholder="' +
      (after ? 'What to change in this step after the build' : 'What Forge should know or do in this step') + '" aria-label="Note on step ' + (i + 1) + '">' +
      '<button class="mini primary" type="submit">' + ic('check') + ' Save</button><button class="mini" type="button" data-act="rc-note-cancel">Cancel</button></form>';
  }
  if (x.comment) {
    const tag = x.noteSent ? 'sent as a change' : x.noteLater ? 'sent as a change when the build finishes' : x.noteUsed ? 'used in this step' : '';
    const btn = (act, icon, title) => '<button class="rc-note-x" data-act="' + act + '" data-id="' + m.id + '" data-i="' + i + '" title="' + title + '" aria-label="' + title + '">' + ic(icon) + '</button>';
    return '<div class="rc-note">' + ic('note') + '<span>' + esc(x.comment) + (tag ? '<small> · ' + tag + '</small>' : '') + '</span>' +
      (can && !x.noteSent ? btn('rc-note', 'pen', 'Change the note') + (x.noteUsed && !x.noteLater ? '' : btn('rc-note-x', 'x', 'Remove the note')) : '') + '</div>';
  }
  return can ? '<button class="rc-note-add" data-act="rc-note" data-id="' + m.id + '" data-i="' + i + '">' + ic('note') + ' Note</button>' : '';
}
function saveNote(chat, id, i, text) {
  const m = chat.messages.find(x => x.id === id), x = m && m.run && m.run.steps[i];
  NOTING = null;
  if (!x) return;
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  if (!text) { delete x.comment; delete x.noteLater; }
  else if (text !== x.comment) {
    // A step already built, or being built: the note waits and is sent as a change when the build ends.
    if (noteAfter(m.run, x)) x.noteLater = true;
    x.comment = text;
  }
  renderMsg(chat, m); scheduleSave();
}
// Notes left on built steps: one change request, sent once the build has finished.
function notesAfterBuild(chat, m) {
  const r = m.run;
  if (!r || r.status !== 'done' || chat.running) return;
  const list = r.steps.map((x, i) => [x, i]).filter(p => p[0].comment && p[0].noteLater && !p[0].noteSent);
  if (!list.length) return;
  list.forEach(p => { p[0].noteSent = true; });
  const text = 'Changes from my notes on the plan:\n' + list.map(p => '- Step ' + (p[1] + 1) + ' (' + p[0].title + '): ' + p[0].comment).join('\n');
  scheduleSave();
  setTimeout(() => { if (!chat.running) send(text, { quiet: true }, chat); }, 0);
}
function revisePlan(chat, id) {
  const m = chat.messages.find(x => x.id === id);
  if (!m || !m.run || m.run.status !== 'planning' || chat.running) return;
  const notes = m.run.steps.map((x, i) => [x, i]).filter(p => p[0].comment);
  if (!notes.length) return;
  send('Notes on the plan:\n' + notes.map(p => '- Step ' + (p[1] + 1) + ' (' + p[0].title + '): ' + p[0].comment).join('\n'), { quiet: true }, chat);
}
function runPauseHTML(m) {
  const r = m.run, p = r.paused || {}, n = r.steps.length, at = Math.min(r.current, n - 1) + 1;
  const head = r.status === 'stopped' ? 'You stopped the build' : r.status === 'failed' ? 'Something went wrong' : p.code === 'interrupted' ? 'Interrupted' : 'Paused · ' + (PAUSE_TITLES[p.code] || 'stopped');
  const when = p.resets_at ? resetText(p.resets_at) : '';
  const saved = at === 2 ? 'Step 1 is saved. ' : at > 2 ? 'Steps 1–' + (at - 1) + ' are saved. ' : '';
  if (p.code === 'guardrail' && r.status !== 'stopped') return guardStopHTML(p.message, saved || 'Nothing was built.');
  const next = r.current >= n ? 'The final checks run again' : 'Step ' + at + ' of ' + n + ' starts again from the beginning';
  return '<div class="paused rc-paused"><div class="p-head">' + ic('alert') + '<b>' + esc(head) + '</b></div>' +
    (p.message ? '<div class="p-msg">' + esc(p.message) + '</div>' : '') +
    '<div class="p-tip">' + esc(saved + next + ' with the model you choose.') + '</div>' +
    '<div class="p-actions"><button class="mini primary" data-act="resume" data-id="' + m.id + '">' + ic('play') + ' Continue with ' + esc(getModel().name) + '</button>' +
    '<button class="mini" data-act="switch-model">Another model</button>' +
    '<button class="mini" data-act="open-settings" data-tab="keys">' + ic('key') + ' Use my key</button>' +
    '<button class="mini" data-act="open-settings" data-tab="local">' + ic('monitor') + ' Local</button></div>' +
    (when ? '<div class="p-wait">Or wait: ' + esc(when) + '</div>' : '') + '</div>';
}
// A code answer with its blocks shown as compact file chips.
function answerHTML(text, failedSegs) {
  let h = '';
  const failed = new Set(failedSegs || []);
  parseBlocks(text).segments.forEach((seg, i) => {
    if (seg.type === 'text') { const t = seg.text.trim(); if (t) h += md(t); return; }
    if (seg.type === 'run') { h += '<div class="fchip">' + ic('terminal') + '<span class="fc-p">' + esc(seg.cmd) + '</span><span class="fc-d">runs in the desktop app</span></div>'; return; }
    const p = seg.path || seg.rawPath || '?';
    const bad = failed.has(i);
    const what = bad ? 'Not applied' : seg.type === 'file' ? (seg.closed ? 'Wrote' : 'Writing') : (seg.closed ? 'Edited' : 'Editing');
    const det = seg.type === 'file' ? plural(lineCount(seg.content), 'line') : plural(seg.pairs.length, 'change');
    h += '<button class="fchip' + (bad ? ' fail' : '') + '" data-act="open-file" data-f="' + esc(p) + '">' + ic(bad ? 'alert' : seg.type === 'file' ? 'file' : 'pen') + '<span class="fc-w">' + what + '</span><span class="fc-p">' + esc(p) + '</span><span class="fc-d">' + det + '</span>' + (seg.closed ? '' : '<span class="spin"></span>') + '</button>';
  });
  return h;
}
function approveRun(chat, id) {
  if (chat.running) return;
  const m = chat.messages.find(x => x.id === id);
  if (!m || !m.run || m.run.status !== 'planning') return;
  const model = getModel();
  m.model = model.id; m.modelLabel = modelLabel(model); m.live = true;
  launch(chat, m, new Ctx(chat, m, model, false), runBuild);
}
function savePlanEdit(chat, id) {
  const m = chat.messages.find(x => x.id === id), ta = document.getElementById('planEdit-' + id);
  if (!m || !m.run || !ta) return;
  const titles = ta.value.split('\n').map(t => t.replace(/^\s*(?:[-*]\s*(?:\[[ xX]\]\s*)?)?(?:\d+[.)]\s*)?/, '').trim()).filter(Boolean).slice(0, 12);
  if (!titles.length) { toast('Add at least one step'); return; }
  const r = m.run, notes = new Map(r.steps.filter(x => x.comment).map(x => [x.title, x.comment]));
  r.steps = titles.map(t => Object.assign({ title: t.slice(0, 300), status: 'todo' }, notes.has(t.slice(0, 300)) ? { comment: notes.get(t.slice(0, 300)) } : {}));
  r.editing = false;
  serverRun(r, () => hooks.api.patchRun(r.id, { plan: titles.map(t => t.slice(0, 300)) }));
  renderMsg(chat, m); scheduleSave(); toast('Plan saved');
}

// ---------------------------------------------------------------- sending
// opts.quiet: sent by Forge itself (the Agents view, notes on the plan), so the composer and its code chips stay.
function send(text, opts, target) {
  const chat = target || cur();
  // A team's chat: one AI change at a time, so take its lock first (Send waits while someone else works).
  if (isTeamChat(chat) && !chat.readOnly && !chat.running && String(text || '').trim()) return teamSend(chat, text, opts);
  return sendNow(text, opts, chat);
}
function sendNow(text, opts, target) {
  const chat = target || cur(), o = opts || {};
  text = (text || '').trim();
  if (chat.running || chat.readOnly) return;
  if (!text) { showCompErr('Type a message first.'); $('#input').focus(); return; }
  if (!o.quiet) showCompErr('');
  const model = getModel();
  // An edited message runs again (o.redo): the same message with the new text, and a new answer in place of the old one.
  const redo = o.redo, old = redo && redo.old;
  const planning = chat.mode === 'code' ? chat.messages.find(m => m !== old && m.kind === 'run' && m.run && m.run.status === 'planning') : null;
  // Code selected in the editor goes with this message (and with every prompt of the change it starts).
  const own = !o.request && !o.quiet && !redo;
  const refs = redo ? (redo.um.refs || []) : own && chat.mode === 'code' && chat.ws.order.length ? (REFS.get(chat.id) || []).map(r => relocate(r, chat.ws.files[r.path])) : [];
  if (own) REFS.delete(chat.id);
  let um;
  if (redo) {
    um = redo.um; um.text = text; um.edited = true;
    if (chat.autoTitle === 'first' && chat.messages.find(m => m.role === 'user') === um) chat.title = chatTitle(text);
  } else {
    um = Object.assign({ id: uid(), role: 'user', text: text }, refs.length ? { refs: refs } : {}, o.action ? { action: o.action } : {}, o.briefOf ? { briefOf: o.briefOf } : {}, o.draft ? { draft: o.draft } : {});
    if (o.shot) { um.shot = { w: o.shot.width, h: o.shot.height, pins: o.shot.pins }; SHOT.url.set(um.id, o.shot.url); SHOT.data.set(um.id, o.shot); putShot(um.id, o.shot); }
    chat.messages.push(um);
    if (chat.title === 'New chat') { chat.title = chatTitle(text); chat.autoTitle = 'first'; }
  }
  const am = { id: old ? old.id : uid(), role: 'ai', model: model.id, modelLabel: modelLabel(model), live: true, steps: [], text: '', time: '' };
  let run = runLive;
  if (isPaper(chat)) {
    const dr = o.draft || (redo && redo.um.draft);
    const kind = !dr && !o.extra && !(redo && redo.um.extra) && donePaper(chat) ? PK.extraKind(text) : '';
    const ex = o.extra || (redo && redo.um.extra) || (kind ? { type: kind } : null);
    if (ex) um.extra = ex;
    am.kind = dr ? 'paper-check' : ex ? 'paper-extra' : 'paper'; run = dr ? runPaperCheck : ex ? runPaperExtra : runPaper;
  }
  else if (chat.mode === 'agent' && (o.action || (redo && redo.um.action) || liveRequest(chat, text, redo ? old : null))) { am.liveApp = true; run = runLiveApp; }
  else if (chat.mode === 'code') {
    const fix = redo ? old.fix && old.request : o.request;
    if (fix || chat.ws.order.length) { am.kind = 'edit'; am.request = redo ? text : (o.request || text); am.fix = !!fix; if (refs.length) am.refs = refs; run = runEdit; }
    else {
      am.kind = 'run'; run = runPlan;
      // An edited change to a plan keeps the plan's goal.
      const goal = planning ? planning.run.goal : old && old.kind === 'run' && /\n\nChanges to the plan: /.test(old.request || '') ? old.request.split('\n\nChanges to the plan: ')[0] : '';
      am.request = goal ? goal + '\n\nChanges to the plan: ' + text : text;
      if (planning) { planning.run.status = 'replaced'; serverRun(planning.run, () => hooks.api.patchRun(planning.run.id, { status: 'cancelled' })); renderMsg(chat, planning); }
    }
  }
  if (o.autoBuild) am.autoBuild = true;
  // Code: how the files were before this message, so an edit of it can start again from there.
  if (chat.mode === 'code' && !redo) BEFORE.set(chat.id, { am: am.id, files: Object.assign({}, chat.ws.files), order: chat.ws.order.slice(), template: chat.ws.template, active: chat.ws.active });
  if (redo) chat.messages[chat.messages.indexOf(old)] = am;
  else chat.messages.push(am);
  if (own && isCur(chat)) { const input = $('#input'); input.value = ''; autosize(); renderRefs(chat); }
  launch(chat, am, new Ctx(chat, am, model, false), run);
}
// Stop, change the message, run it again. Only the last message can be edited, once its answer is not running.
// In Code its files go back to how they were before it, so the new run starts from the same place.
const BEFORE = new Map();   // chat id -> { am, files, order, template, active }: kept for this session only
let EDITING = null;         // { chat, id, text } while a sent message is being edited
function canEditMsg(chat, m) {
  if (!chat || !m || m.role !== 'user' || chat.running || chat.readOnly || !mineChat(chat)) return false;
  const i = chat.messages.indexOf(m), am = chat.messages[i + 1];
  if (i < 0 || !am || am.role !== 'ai' || i + 2 !== chat.messages.length || am.kind === 'forgemd' || !am.live) return false;
  if (chat.mode !== 'code') return true;
  const b = BEFORE.get(chat.id);
  if (b && b.am === am.id) return true;   // its files can go back to how they were
  // After a reload: only when the answer left no files behind (a stopped change puts its files back itself).
  const ended = !!(am.paused || am.error || am.steps.some(s => s.status === 'stopped'));
  if (am.kind === 'run') { const r = am.run; return !r || r.status === 'planning' || (['stopped', 'paused', 'failed'].includes(r.status) && !r.applied && !r.steps.some(s => s.status === 'done')); }
  return ended;
}
function startEditMsg(chat, id) {
  const m = chat.messages.find(x => x.id === id);
  if (!canEditMsg(chat, m)) return;
  const was = EDITING && chat.messages.find(x => x.id === EDITING.id);
  EDITING = { chat: chat.id, id: id, text: m.text };
  if (was && was !== m) renderMsg(chat, was);
  renderMsg(chat, m);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const ta = $('#uEditText');
    if (!ta) return;
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 320) + 'px';
  }));
}
function cancelEditMsg(chat) {
  const m = EDITING && chat && chat.messages.find(x => x.id === EDITING.id);
  EDITING = null;
  if (m) renderMsg(chat, m);
}
function rerunEdited(chat, id, text) {
  const um = chat && chat.messages.find(x => x.id === id);
  text = (text || '').trim();
  if (!canEditMsg(chat, um)) { cancelEditMsg(chat); toast('This message can\'t be edited now.'); return; }
  if (!text) { toast('Type a message first.'); return; }
  const old = chat.messages[chat.messages.indexOf(um) + 1];
  EDITING = null;
  // Its plan or build on the server is cancelled: the edited message makes a new one.
  const r = old.run;
  if (r && r.server && !['done', 'cancelled', 'replaced'].includes(r.status)) { r.status = 'replaced'; serverRun(r, () => hooks.api.patchRun(r.id, { status: 'cancelled' })); }
  const b = BEFORE.get(chat.id);
  if (chat.mode === 'code' && b && b.am === old.id) {
    const ws = chat.ws;
    ws.files = Object.assign({}, b.files); ws.order = b.order.slice(); ws.template = b.template; ws.drafts = {}; ws.changed = [];
    ws.active = b.active && ws.files[b.active] != null ? b.active : ws.order[0] || null;
    ws.previewKey = (ws.previewKey || 0) + 1;
    if (isCur(chat)) renderWorkspace();
  }
  sendNow(text, { redo: { um: um, old: old }, quiet: true }, chat);
  renderMessages();
}
function modelLabel(m) { return m.mode === 'byok' ? m.providerName + ' · ' + m.name : m.mode === 'local' ? sourceName(m) + ' · ' + m.model : m.name; }
function launch(chat, am, ctx, run) {
  const team = isTeamChat(chat) && !!hooks.api.chatLock;
  if (team && !tstate(chat).held) {
    // Continuing, approving or fixing in a team's chat: the same one-at-a-time rule as Send.
    const inner = run;
    run = async c => {
      if (!(await takeLock(chat))) throw new Error(lockText(chat) + ' Try again when they\'re done.');
      return inner(c);
    };
  }
  chat.running = ctx;
  const t0 = ctx.startedAt = Date.now();
  renderHistory(); renderMessages(); renderTabs(); updateComposer();
  agentsChanged();
  run(ctx).catch(e => {
    am.streaming = false;
    // A build that stopped shows its own pause box in the plan card.
    const runHandled = am.kind === 'run' && am.run && ['paused', 'stopped', 'failed'].includes(am.run.status);
    if (e === CANCEL || ctx.cancelled) {
      am.steps.forEach(s => { if (s.status === 'running') s.status = 'stopped'; });
      if (!runHandled && am.kind !== 'paper') am.note = 'Stopped. Edit your message to change it and run it again, or send a new one.';   // a paper shows Continue
      return;
    }
    am.steps.forEach(s => { if (s.status === 'running') s.status = 'error'; });
    if (runHandled) return;
    const p = pauseFrom(e, am);
    if (p) am.paused = p;
    else { am.error = (e && e.message) || String(e); if (typeof console !== 'undefined') console.error(e); }
  }).finally(() => {
    am.time = fmtDur(Date.now() - t0);
    chat.running = null; chat.ws.docWriting = false; chat.updated = Date.now();
    dropBg(chat.id);
    // Started from the Agents view with "Build right away": the plan is approved without asking.
    if (run === runPlan && am.autoBuild && am.run && am.run.status === 'planning' && !ctx.cancelled) setTimeout(() => approveRun(chat, am.id), 0);
    else agentsDone(chat);
    if (am.kind === 'run') notesAfterBuild(chat, am);
    renderMsg(chat, am); renderHistory();
    const um = chat.messages[chat.messages.indexOf(am) - 1];
    if (um && um.role === 'user') renderMsg(chat, um);   // its Edit button
    if (isCur(chat)) { updateComposer(); renderTabs(); if (['editor', 'run', 'document'].includes(chat.ws.tab)) renderWorkspace(); }
    scheduleSave();
    if (team) dropLock(chat);
    if (run === runBuild && !ctx.cancelled) autoResume(chat, am);
  });
}
// A build that paused because the connection to the Forge server dropped (it restarted for an update, or was
// waking up) carries on by itself once the server answers again, twice at most: no click needed.
const AUTO_RESUMES = 2;
function autoResume(chat, am) {
  const r = am.run, dropped = () => r && r.status === 'paused' && r.paused && r.paused.code === 'network';
  if (!dropped() || (am.autoResumes || 0) >= AUTO_RESUMES || !hooks.api || !hooks.api.health) return;
  am.autoResumes = (am.autoResumes || 0) + 1;
  setTimeout(async () => {
    if (chat.running || !dropped()) return;
    try { await hooks.api.health(); } catch (e) { return; }   // still unreachable: the Continue button stays
    if (chat.running || !dropped()) return;
    const model = getModel();
    am.model = model.id; am.modelLabel = modelLabel(model); am.live = true;
    launch(chat, am, new Ctx(chat, am, model, false), runBuild);
  }, 3000);
}
// Continue a paused answer or build with whichever model is selected now.
function resume(id, target) {
  const chat = target || cur();
  if (chat.running) return;
  const am = chat.messages.find(m => m.id === id);
  if (!am) return;
  const model = getModel();
  const ctx = new Ctx(chat, am, model, false);
  if (am.kind === 'run' && am.run) {
    if (!['paused', 'stopped', 'failed'].includes(am.run.status)) return;
    am.autoResumes = 0;
    am.model = model.id; am.modelLabel = modelLabel(model); am.live = true;
    launch(chat, am, ctx, runBuild);
    return;
  }
  if (!am.paused && !am.error) return;
  if (am.kind === 'forgemd' && !DK.enabled) return;
  am.paused = null; am.error = null; am.note = null;
  am.model = model.id; am.modelLabel = modelLabel(model); am.live = true;
  if (am.kind === 'forgemd') { am.steps = []; am.text = ''; am.forge = null; launch(chat, am, ctx, runForgeMd); return; }
  if (am.kind === 'paper') { launch(chat, am, ctx, runPaper); return; }   // carries on where the paper stopped
  if (am.kind === 'paper-check') { launch(chat, am, ctx, runPaperCheck); return; }
  if (am.kind === 'paper-extra') { am.steps = []; launch(chat, am, ctx, runPaperExtra); return; }
  if (am.kind === 'run') { am.steps = []; am.text = ''; launch(chat, am, ctx, runPlan); return; }
  if (am.liveApp) { am.steps = []; launch(chat, am, ctx, runLiveApp); return; }   // the lookups run again from the start
  if (am.kind === 'edit' || chat.mode === 'code') {
    if (!am.request) { const u = chat.messages.slice(0, chat.messages.indexOf(am)).reverse().find(x => x.role === 'user'); am.request = u ? u.text : ''; }
    am.kind = 'edit'; am.steps = []; am.text = '';
    launch(chat, am, ctx, runEdit);
    return;
  }
  const partial = !!(am.text || '').trim();
  if (!partial) { am.steps = []; am.text = ''; }
  ctx.resume = partial;
  launch(chat, am, ctx, runLive);
}
function fmtDur(ms) { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + (s % 60) + 's'; }

// ---------------------------------------------------------------- rendering: chat
function renderAll() {
  renderHistory(); renderTop(); renderMessages(); renderWorkspace();
  const c = cur();
  if (c && c.mode === 'code') prefetchPreview(c.ws);
  if (c && isPaper(c)) wakeTex();
}
// The sidebar has three lists: Projects (Code chats: an app with its files and folders), Chats (Agent chats:
// research, slides, documents and spreadsheets) and Papers (Paper mode). It shows only the list for the mode
// you are in, newest first; the Agent / Paper / Code switch at the top changes which list you see. A paper is
// saved as an Agent chat whose workspace says paper, so the lists go by chatKind, not by the saved mode.
const HISTORY_GROUPS = [
  { mode: 'code', label: 'Projects', add: 'New project', one: 'project', empty: 'Apps and sites you build in Code mode, with their files and folders.' },
  { mode: 'agent', label: 'Chats', add: 'New chat', one: 'chat', empty: 'Research, slides, documents and spreadsheets from Agent mode.' },
  { mode: 'paper', label: 'Papers', add: 'New paper', one: 'paper', empty: 'Research papers you write in Paper mode, with their references and figures.' }
];
// ---------------------------------------------------------------- share (view only, by email)
// The owner gives people access by email and sends them the link themselves (Forge sends no email). The link
// opens only for those people, after they sign in with that email; it also shows under "Shared with me".
// Agent chats can be read and their documents, slides and sheets opened and downloaded; Code projects show
// their files and preview only. A shared chat on screen is `sharedOpen`: never in S.chats, never saved.
const RO_BLOCKED = new Set(['send', 'sug', 'resume', 'u-edit', 'a2-act', 'a2-choice', 'tool-allow', 'tool-always', 'tool-deny', 'rate', 'rate-why', 'run-approve', 'run-edit', 'run-save-plan', 'run-cancel-edit', 'run-revise', 'rc-note', 'rc-note-x', 'pv-comment', 'sv-send',
  'run-checks', 'fix-checks', 'fix-pasted', 'pv-fix', 'add-row', 'keep-chat', 'del-chat', 'share', 'row-menu', 'row-rename', 'row-share', 'row-delete']);
const RO_CODE_BLOCKED = new Set(['dl-zip', 'copy-file', 'pv-open']);
const canShare = () => catalog.allow_share !== false && !!(hooks.api && hooks.api.sharePeople) && !hooks.user.local;
const WEB_ORIGIN = /^https?:$/.test(location.protocol) ? location.origin : (import.meta.env.VITE_WEB_URL || 'https://forge-web-2u4i.onrender.com');
const shareLink = chat => WEB_ORIGIN.replace(/\/$/, '') + '/app/#share/' + chat.id;
function renderShareState(chat) {
  const ro = !!chat.readOnly;
  $('#app').classList.toggle('ro', ro);
  $('#app').classList.toggle('ro-code', ro && chat.mode === 'code');
  const bar = $('#roBar');
  if (bar) {
    bar.hidden = !ro;
    const team = isTeamChat(chat);
    if (ro) bar.innerHTML = ic('eye') + '<span><b>View only</b> · ' + (team ? 'in ' + esc(teamName(chat.teams[0])) + ', shared by ' : 'shared with you by ') + esc(chat.owner || 'someone') + '. ' +
      (chat.mode === 'code' ? 'You can look at the files and the preview.' : 'You can read it and open or download its documents, slides and sheets.') +
      (team ? ' Ask the team\'s admin for “Can edit” to change it.' : '') + '</span>' +
      '<button class="mini ghost" data-act="' + (team ? 'team-refresh' : 'shared') + '" data-id="' + chat.id + '" title="Load the latest version">' + ic('refresh') + ' Refresh</button>';
  }
  const btn = $('#shareBtn');
  if (btn) btn.hidden = ro || !mineChat(chat) || !(canShare() || canTeams()) || !chat.messages.length;
  renderGhBtn(chat);
  renderTeamBar(chat);
  // Leaving a shared chat: the address bar goes back to the app (on start-up, the link waits for the catalog).
  if (!ro && sharedOpen && /^#share\//.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}
function sharedGroupHTML(code) {
  const list = (S.shared || []).filter(x => (x.mode === 'code') === code);
  if (!list.length) return '';
  return '<section class="hgroup" aria-label="Shared with me"><div class="side-label hg-head"><span>Shared with me</span><span class="hg-n">' + list.length + '</span></div>' +
    list.map(x => '<div class="hitem shared ' + (x.id === S.cur ? 'on' : '') + '" data-act="shared" data-id="' + x.id + '" title="' + esc(x.title + ' · shared by ' + x.owner) + '">' +
      ic('users') + '<span class="t">' + esc(x.title) + '<small>' + esc(x.owner) + '</small></span></div>').join('') + '</section>';
}
function loadShared() {
  if (!canShare() || !hooks.api.sharedList) { if (S.shared.length) { S.shared = []; renderHistory(); } return Promise.resolve(); }
  return hooks.api.sharedList().then(r => { S.shared = r.items || []; renderHistory(); }).catch(() => { /* offline */ });
}
function sharedChat(d, prev) {
  const c = toLocalChat({ id: d.chat.id, title: d.chat.title, mode: d.chat.mode, created_at: d.chat.created_at, updated_at: d.chat.updated_at, project_id: null },
    d.messages, { files: d.files }, prev);
  c.ws = Object.assign(newWS(c.mode), c.ws, { drafts: {}, pvErrors: [], changed: [] });
  c.messages.forEach(m => { if (m.role === 'ai') m.streaming = false; });
  c.readOnly = true; c.owner = d.chat.owner;
  return c;
}
async function openShared(id) {
  if (!hooks.api.sharedChat) return;
  try {
    const prev = sharedOpen && sharedOpen.id === id ? sharedOpen : null;
    sharedOpen = sharedChat(await hooks.api.sharedChat(id), prev);
    S.cur = id;
    if (location.hash !== '#share/' + id) history.replaceState(null, '', location.pathname + location.search + '#share/' + id);
    destroyEditor(); renderAll();
    if (!S.shared.some(x => x.id === id)) loadShared();
  } catch (e) {
    if (e && (e.status === 404 || e.status === 403)) {
      // Access was removed (or never given): what was on screen goes, and you're back in your own chats.
      if (sharedOpen && sharedOpen.id === id) {
        const mode = sharedOpen.mode; sharedOpen = null;
        if (S.cur === id) { S.cur = (S.chats.find(c => c.mode === mode) || S.chats[0]).id; destroyEditor(); renderAll(); }
      }
      if (/^#share\//.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
      noAccess(e.status === 403 ? e.message : ''); loadShared();
    }
    else toast('Couldn\'t open it: ' + ((e && e.message) || e));
  }
}
function noAccess(message) {
  modalKind = 'message';
  $('#shareTitle').textContent = message ? 'Sharing is off' : 'Ask the owner for access';
  $('#shareSub').textContent = '';
  $('#shareBody').innerHTML = '<div class="share-none">' + ic('lock') + '<p>' + (message ? esc(message) :
    'This link only opens for people the owner gave access to. You\'re signed in as <b>' + esc(hooks.user.email) + '</b>: ask the owner to give access to this email, then open the link again.') + '</p>' +
    '<button class="btn primary" data-act="close-share">OK</button></div>';
  $('#shareModal').classList.add('open');
}
let sharePeople = [], shareBusy = false;
let shareTeams = null;
// The chat being shared: the one on screen, or one picked from its ⋯ menu in the sidebar.
let shareFor = null;
const shareChat = () => (shareFor && S.chats.find(c => c.id === shareFor)) || cur();
async function openShare(id) {
  shareFor = id || null;
  const chat = shareChat();
  if (!chat || chat.readOnly || !mineChat(chat) || !(canShare() || canTeams())) return;
  const code = chat.mode === 'code';
  modalKind = 'share';
  $('#shareTitle').textContent = 'Share “' + shorten(chat.title === 'New chat' && code ? 'New project' : chat.title, 48) + '”';
  $('#shareSub').textContent = canTeams() ? 'Work on it with a team, or let one person view it.'
    : code ? 'View only: people you add see the files and the preview.' : 'View only: people you add can read this chat and its documents, slides and sheets.';
  sharePeople = canShare() ? null : []; shareTeams = canTeams() ? null : []; renderShare();
  $('#shareModal').classList.add('open');
  // The chat must be on the server, with its latest messages and files, before anyone opens it.
  const ok = (await hooks.ensureChat(chat)) && (!hooks.flush || await hooks.flush());
  await Promise.all([
    canShare() ? hooks.api.sharePeople(chat.id).then(r => { sharePeople = r.people; }, e => { sharePeople = []; shareError(e); }) : null,
    canTeams() ? hooks.api.chatTeams(chat.id).then(r => { shareTeams = r.teams; }, e => { shareTeams = []; shareError(e); }) : null
  ]);
  if (!ok) shareError({ message: 'This chat isn\'t saved to the server yet, so the link won\'t open for anyone. Check your connection and try again.' });
  renderShare();
  const inp = $('#shareEmail'); if (inp && !shareTeams) inp.focus();
}
let modalKind = '';   // what the dialog shows: share, teams or a message
function closeShare() { $('#shareModal').classList.remove('open'); modalKind = ''; shareFor = null; }
function shareError(e) { const el = $('#shareErr'); if (el) el.textContent = (e && e.message) || String(e); else toast((e && e.message) || String(e)); }
function shareTeamsHTML() {
  if (!canTeams()) return '';
  const list = shareTeams;
  return '<div class="share-sec"><b>' + ic('users') + 'Work on it with a team</b><small>People with “Can edit” can change it and those with “Can view” can read it. Each person uses their own Forge Cloud prompts or key.</small></div>' +
    '<div class="share-people">' + (list == null ? '<p class="share-empty">Loading…</p>' : !list.length
      ? '<p class="share-empty">You\'re not in a team yet. <a role="button" tabindex="0" data-act="teams">Create or join a team</a>.</p>'
      : list.map(t => '<div class="share-person"><span class="sp-av team">' + esc(t.name.charAt(0).toUpperCase()) + '</span><span class="sp-t"><b>' + esc(t.name) + '</b><small>' + plural(t.members, 'person', 'people') + '</small></span>' +
        '<button class="btn' + (t.shared ? ' on' : '') + '" data-act="share-team" data-id="' + t.id + '" aria-pressed="' + !!t.shared + '">' + (t.shared ? ic('check') + 'Shared' : ic('plus') + 'Share') + '</button></div>').join('')) + '</div>' +
    (canShare() ? '<div class="share-sec"><b>' + ic('eye') + 'Or let one person view it</b><small>View only, by email.</small></div>' : '');
}
async function shareTeamToggle(teamId) {
  const chat = shareChat(), t = (shareTeams || []).find(x => x.id === teamId);
  if (!chat || !t || !mineChat(chat)) return;
  try {
    if (t.shared) await hooks.api.chatTeamRemove(chat.id, teamId); else await hooks.api.chatTeamAdd(chat.id, teamId);
    t.shared = !t.shared;
    const ids = shareTeams.filter(x => x.shared).map(x => x.id);
    if (ids.length) chat.teams = ids; else delete chat.teams;
    renderShare(); renderHistory(); renderTop(); scheduleSave(); watchLive();
    toast(t.shared ? 'Shared with ' + t.name + '. It shows under the team in their sidebar.' : t.name + ' can\'t see it any more.');
  } catch (e) { shareError(e); }
}
function renderShare() {
  const chat = shareChat(); if (!chat || chat.readOnly || modalKind !== 'share') return;
  const code = chat.mode === 'code', people = sharePeople;
  $('#shareBody').innerHTML = shareTeamsHTML() + (!canShare() ? '<div class="share-err" id="shareErr" role="alert"></div>' :
    '<form class="share-add" id="shareForm"><input class="input" type="email" id="shareEmail" placeholder="friend@example.com" aria-label="Email of the person to add" autocomplete="off" required>' +
    '<button class="btn primary" type="submit"' + (shareBusy ? ' disabled' : '') + '>' + ic('plus') + ' Give access</button></form>' +
    '<div class="share-err" id="shareErr" role="alert"></div>' +
    '<div class="share-people">' + (people == null ? '<p class="share-empty">Loading…</p>' : !people.length ? '<p class="share-empty">Only you can see this. Add someone\'s email to give them access.</p>' :
      people.map(p => '<div class="share-person"><span class="sp-av">' + esc(p.email.charAt(0).toUpperCase()) + '</span><span class="sp-t"><b>' + esc(p.email) + '</b><small>' +
        (p.has_account ? 'Can view' : 'Can view once they sign up with this email') + '</small></span>' +
        '<button class="icon-btn" data-act="share-remove" data-email="' + esc(p.email) + '" title="Remove access" aria-label="Remove access for ' + esc(p.email) + '">' + ic('x') + '</button></div>').join('')) + '</div>' +
    '<div class="share-link"><input class="input" readonly value="' + esc(shareLink(chat)) + '" aria-label="Link"><button class="btn" data-act="share-copy">' + ic('copy') + ' Copy link</button></div>' +
    '<p class="share-note">Forge doesn\'t send emails: send this link yourself, on WhatsApp, email or anywhere. It opens only for the people above, after they sign in with that email. Anyone else sees “Ask the owner for access”.' +
    (code ? ' They can\'t change or download the project, but anyone who can see code can still copy it by hand.' : ' They can\'t change anything.') + '</p>');
}
async function shareAdd(email) {
  const chat = shareChat(); if (!chat || chat.readOnly || shareBusy) return;
  email = String(email || '').trim();
  if (!email) return;
  shareBusy = true; renderShare(); $('#shareEmail').value = email;
  try {
    sharePeople = (await hooks.api.shareAdd(chat.id, email)).people;
    renderShare(); toast('Access given to ' + email.toLowerCase() + '. Copy the link and send it to them.');
  } catch (e) { renderShare(); $('#shareEmail').value = email; shareError(e); }
  finally { shareBusy = false; const b = $('#shareForm button'); if (b) b.disabled = false; const inp = $('#shareEmail'); if (inp) inp.focus(); }
}
async function shareRemove(email) {
  const chat = shareChat(); if (!chat || chat.readOnly || !email) return;
  try {
    await hooks.api.shareRemove(chat.id, email);
    sharePeople = (sharePeople || []).filter(p => p.email !== email);
    renderShare(); toast(email + ' can\'t see it any more');
  } catch (e) { shareError(e); }
}
function copyShareLink() { const chat = shareChat(); if (chat && !chat.readOnly) copyText(shareLink(chat)); }

// ---------------------------------------------------------------- teams
// People make teams themselves and invite others with a code or link. Chats and projects stay private until
// their owner shares them with a team (the Share dialog). "Can edit" members continue them; "Can view" members
// read them. Whoever presses Send uses their own prompts or key. One AI change at a time: the app takes the
// chat's lock before it sends and renews it while it works. The others see who is changing it and on what step,
// the files update as each step is saved, and their Send waits until it's done.
const canTeams = () => !!(hooks.api && hooks.api.teams) && !hooks.user.local;
const ROLE_NAME = { admin: 'Admin', edit: 'Can edit', view: 'Can view' };
const mineChat = c => !c.role || c.role === 'owner';
const isTeamChat = c => !!(c && c.teams && c.teams.length && canTeams());
const teamName = id => (S.teams.find(t => t.id === id) || {}).name || 'your team';
const joinLink = code => WEB_ORIGIN.replace(/\/$/, '') + '/app/#join/' + code;
// What isn't saved with the chat: who holds its lock, our renewal timer, a message waiting to be sent.
const TEAM_LIVE = new Map();
const tstate = c => { let t = TEAM_LIVE.get(c.id); if (!t) TEAM_LIVE.set(c.id, (t = { lock: null, held: false, beat: 0, waiting: null, trying: false })); return t; };
const lockedByOther = c => !!(c && TEAM_LIVE.has(c.id) && TEAM_LIVE.get(c.id).lock && !TEAM_LIVE.get(c.id).held);
function lockText(chat) {
  const l = tstate(chat).lock;
  return (l ? l.by : 'Someone') + ' is changing this ' + (chat.mode === 'code' ? 'project' : 'chat') + ' right now.';
}
function lockNote(chat) {
  const am = chat.running && chat.running.msg, steps = (am && am.steps) || [];
  const s = steps.filter(x => x.status === 'running').pop() || steps[steps.length - 1];
  return s ? shorten(s.label + (s.detail ? ': ' + s.detail : ''), 190) : (chat.mode === 'code' ? 'Starting a change' : 'Writing an answer');
}
// A chat that arrived while the app runs gets the workspace fields the app expects (as when it starts).
function prepChat(c) {
  c.ws = Object.assign(newWS(c.mode), c.ws || {}, { drafts: {}, pvErrors: [] });
  if (!Array.isArray(c.ws.changed)) c.ws.changed = [];
  c.messages.forEach(m => { if (m.role === 'ai') m.streaming = false; });
  return c;
}
function loadTeams() {
  if (!canTeams()) return Promise.resolve();
  return hooks.api.teams().then(r => { S.teams = r.teams || []; renderHistory(); renderTop(); }).catch(() => { /* offline */ });
}
// Bring in chats shared with your teams since the app started, and drop the ones you can't see any more.
let pulling = null;
function teamPull() {
  if (!canTeams() || !hooks.fetchChat) return Promise.resolve();
  if (pulling) return pulling;
  pulling = (async () => {
    let list;
    try { list = await hooks.api.listChats(); } catch (e) { return; }
    const ids = new Set(list.map(c => c.id));
    let changed = false;
    for (const c of list) {
      const local = S.chats.find(x => x.id === c.id);
      if (local) {
        const teams = c.teams || [], was = JSON.stringify([local.teams || [], local.role || 'owner']);
        if (was !== JSON.stringify([teams, c.role || 'owner'])) {
          if (teams.length) local.teams = teams; else delete local.teams;
          if (c.role && c.role !== 'owner') { local.role = c.role; local.owner = c.owner; local.readOnly = c.role === 'view'; }
          changed = true;
        }
      } else if (c.role && c.role !== 'owner') {
        try { S.chats.push(prepChat(await hooks.fetchChat(c.id))); changed = true; } catch (e) { /* try again next time */ }
      }
    }
    const gone = S.chats.filter(c => !mineChat(c) && !ids.has(c.id));
    if (gone.length) {
      S.chats = S.chats.filter(c => !gone.includes(c));
      if (!S.chats.length) createChat('code');
      if (gone.some(c => c.id === S.cur)) { S.cur = S.chats[0].id; destroyEditor(); toast('You don\'t have access to that any more.'); }
      changed = true;
    }
    if (changed) { S.chats.sort((a, b) => b.created - a.created); renderAll(); scheduleSave(); }
  })().finally(() => { pulling = null; });
  return pulling;
}
// ---- one change at a time
async function takeLock(chat) {
  const t = tstate(chat);
  const r = await hooks.api.chatLock(chat.id, chat.running ? lockNote(chat) : '');
  t.lock = r.lock && !r.lock.you ? r.lock : null;
  t.held = !!r.held;
  clearInterval(t.beat);
  if (t.held) t.beat = setInterval(() => {
    if (!t.held) { clearInterval(t.beat); return; }
    hooks.api.chatLock(chat.id, lockNote(chat)).then(x => { if (!x.held) { t.held = false; clearInterval(t.beat); } }).catch(() => { /* renewed next time */ });
  }, 20000);
  if (isCur(chat)) renderTeamBar(chat);
  return t.held;
}
async function dropLock(chat) {
  const t = tstate(chat);
  if (!t.held) return;
  t.held = false; clearInterval(t.beat);
  try { if (hooks.flush) await hooks.flush(); await hooks.api.chatUnlock(chat.id); } catch (e) { /* it runs out in a minute */ }
}
function teamSend(chat, text, opts) {
  const t = tstate(chat);
  if (t.waiting || t.held) return;
  t.waiting = { text: String(text), opts: opts || {} };
  if (!(opts && (opts.request || opts.quiet)) && isCur(chat)) { $('#input').value = ''; autosize(); }
  renderTeamBar(chat);
  tryTeamSend(chat);
}
async function tryTeamSend(chat) {
  const t = tstate(chat), w = t.waiting;
  if (!w || t.trying) return;
  t.trying = true;
  try {
    if (!(await takeLock(chat))) return;   // someone else is changing it: the live check tries again when they're done
    // Catch up with their changes first, so the AI works on the latest files.
    if (hooks.flush) await hooks.flush();
    if (await hooks.fetchChat(chat.id, chat).catch(() => false)) { if (isCur(chat)) { renderMessages(); renderWorkspace(); } }
    t.waiting = null;
    sendNow(w.text, w.opts, chat);
    if (!chat.running) dropLock(chat);
  } catch (e) {
    t.waiting = null;
    if (isCur(chat) && !$('#input').value) { $('#input').value = w.text; autosize(); }
    toast('Couldn\'t send: ' + ((e && e.message) || e));
  } finally { t.trying = false; if (isCur(chat)) renderTeamBar(chat); }
}
function teamCancel() {
  const chat = cur(), t = tstate(chat);
  if (!t.waiting) return;
  if (!$('#input').value) { $('#input').value = t.waiting.text; autosize(); }
  t.waiting = null; renderTeamBar(chat); $('#input').focus();
}
function renderTeamBar(chat) {
  const bar = $('#teamBar'); if (!bar) return;
  const t = TEAM_LIVE.get(chat.id), other = lockedByOther(chat), w = t && t.waiting;
  bar.hidden = !isTeamChat(chat) || !(other || w);
  if (bar.hidden) return;
  const what = chat.mode === 'code' ? 'project' : 'chat';
  bar.innerHTML = '<span class="spin"></span><span class="tb-t">' + (other ? '<span><b>' + esc(t.lock.by) + '</b> is changing this ' + what + '…</span>' +
    (t.lock.note ? '<small>' + esc(t.lock.note) + '</small>' : '') : '<b>Sending…</b>') +
    (w ? '<small>Your message sends when they\'re done: “' + esc(shorten(w.text, 90)) + '”</small>' : chat.readOnly ? '' : '<small>You can watch. Send waits until they\'re done.</small>') + '</span>' +
    (w ? '<button class="mini ghost" data-act="team-cancel">Cancel</button>' : '');
}
// ---- watching a team's chat: who is changing it, and its latest messages and files
let liveTimer = 0, liveBusy = false, liveTicks = 0;
function watchLive() { clearInterval(liveTimer); liveTimer = setInterval(liveTick, 4000); }
async function liveTick() {
  const chat = cur();
  // About once a minute: teams and what was shared with them (new work shows without reloading).
  if (!document.hidden && canTeams() && ++liveTicks % 15 === 0) loadTeams().then(teamPull);
  if (liveBusy || document.hidden || !isTeamChat(chat) || !hooks.api.chatLive) return;
  liveBusy = true;
  try { await applyLive(chat, await hooks.api.chatLive(chat.id)); }
  catch (e) { if (e && (e.status === 404 || e.status === 403)) teamPull(); }
  finally { liveBusy = false; }
}
async function applyLive(chat, l) {
  const t = tstate(chat), before = JSON.stringify(t.lock);
  t.lock = l.lock && !l.lock.you ? l.lock : null;
  if (!l.lock || !l.lock.you) { if (t.held && !chat.running) { t.held = false; clearInterval(t.beat); } }
  if (before !== JSON.stringify(t.lock) && isCur(chat)) {
    renderTeamBar(chat);
    if (ED && chat.mode === 'code') ED.api.setReadOnly(!!chat.running || !!chat.readOnly || lockedByOther(chat));
  }
  if (Date.parse(l.changed_at) !== Date.parse(chat.serverAt) && !chat.running && !t.held) await refreshTeamChat(chat, false);
  if (t.waiting && !t.lock) tryTeamSend(chat);
}
async function refreshTeamChat(chat, asked) {
  if (!chat || !hooks.fetchChat || chat.running || (hooks.pending && hooks.pending(chat))) return;
  try {
    const changed = await hooks.fetchChat(chat.id, chat);
    if (changed && isCur(chat)) { renderMessages(); renderTabs(); renderWorkspace(); renderHistory(); }
    if (asked) toast(changed ? 'Loaded the latest version' : 'This is the latest version');
  } catch (e) {
    if (e && (e.status === 404 || e.status === 403)) teamPull();
    else if (asked) toast('Couldn\'t load it: ' + ((e && e.message) || e));
  }
}
// ---- the Teams dialog: your teams, create, join; one team's invite, people and shared work
let teamView = { kind: 'list' }, teamData = null;
function teamError(e) { const el = $('#shareErr'); if (el) el.textContent = (e && e.message) || String(e); else toast((e && e.message) || String(e)); }
function openTeams(view) {
  if (!canTeams()) { toast('Teams need a Forge account on the server.'); return; }
  modalKind = 'teams'; teamView = view; teamData = null;
  $('#shareModal').classList.add('open');
  renderTeams();
  if (view.kind === 'list') loadTeams().then(renderTeams);
  else if (view.kind === 'team') loadTeam(view.id);
}
function loadTeam(id) {
  return hooks.api.team(id).then(d => { if (teamView.kind === 'team' && teamView.id === id) { teamData = d; renderTeams(); } })
    .catch(e => { if (e && e.status === 404) { loadTeams(); teamPull(); openTeams({ kind: 'list' }); toast('That team is gone, or you\'re not in it any more.'); } else teamError(e); });
}
function renderTeams() {
  if (modalKind !== 'teams') return;
  const title = $('#shareTitle'), sub = $('#shareSub'), body = $('#shareBody');
  if (teamView.kind === 'join') {
    const info = teamView.info;
    title.textContent = info ? 'Join “' + info.name + '”?' : 'Join a team';
    sub.textContent = info ? plural(info.members, 'person is', 'people are') + ' in it.' : '';
    body.innerHTML = '<div class="share-err" id="shareErr" role="alert"></div>' + (info
      ? '<p class="share-note">You\'ll join with “' + ROLE_NAME[info.role] + '”: you can ' + (info.role === 'view' ? 'read' : 'read and change') + ' the chats and projects people share with the team. ' +
        'Your own chats and projects stay private until you share them. Whoever presses Send uses their own Forge Cloud prompts or key.</p>' +
        '<div class="tm-foot"><button class="btn ghost" data-act="close-share">Not now</button><button class="btn primary" data-act="team-join" data-code="' + esc(teamView.code) + '">' + ic('users') + ' Join the team</button></div>'
      : '<p class="share-empty">' + (teamView.error ? esc(teamView.error) : 'Loading…') + '</p>');
    return;
  }
  if (teamView.kind === 'list') {
    title.textContent = 'Teams';
    sub.textContent = 'Work on chats and projects together.';
    body.innerHTML = '<div class="share-people tm-list">' + (S.teams.length ? S.teams.map(t =>
      '<button class="share-person tm-row" data-act="team-open" data-id="' + t.id + '"><span class="sp-av team">' + esc(t.name.charAt(0).toUpperCase()) + '</span><span class="sp-t"><b>' + esc(t.name) + '</b><small>' +
      plural(t.members, 'person', 'people') + ' · ' + ROLE_NAME[t.role] + '</small></span>' + ic('chevR') + '</button>').join('')
      : '<p class="share-empty">You\'re not in a team yet. Create one and invite people, or join one with its invite code.</p>') + '</div>' +
      '<div class="share-sec"><b>' + ic('plus') + 'Create a team</b><small>You\'ll be its admin: you invite people and choose what they can do.</small></div>' +
      '<form class="share-add" id="teamCreateForm"><input class="input" id="teamName" maxlength="80" placeholder="Team name, such as Class 10 B" aria-label="Team name" autocomplete="off" required>' +
      '<button class="btn primary" type="submit">Create</button></form>' +
      '<div class="share-sec"><b>' + ic('users') + 'Join a team</b><small>Paste the invite link or type the code the team\'s admin sent you.</small></div>' +
      '<form class="share-add" id="teamJoinForm"><input class="input" id="teamCode" placeholder="Invite code or link" aria-label="Invite code or link" autocomplete="off" required>' +
      '<button class="btn" type="submit">Join</button></form>' +
      '<div class="share-err" id="shareErr" role="alert"></div>' +
      '<p class="share-note">Your chats and projects stay private until you share them with a team (the Share button at the top of a chat). Whoever presses Send uses their own Forge Cloud prompts or their own key: keys are never shared.</p>';
    return;
  }
  const d = teamData, admin = d && d.role === 'admin';
  title.textContent = d ? d.name : 'Team';
  sub.textContent = d ? plural(d.members.length, 'person', 'people') + ' · you: ' + ROLE_NAME[d.role] : '';
  if (!d) { body.innerHTML = '<button class="mini ghost tm-back" data-act="teams">' + ic('chevL') + ' All teams</button><p class="share-empty">Loading…</p>'; return; }
  const link = admin ? joinLink(d.invite_code) : '';
  body.innerHTML = '<button class="mini ghost tm-back" data-act="teams">' + ic('chevL') + ' All teams</button>' +
    '<div class="share-err" id="shareErr" role="alert"></div>' +
    (admin ? '<div class="share-sec"><b>' + ic('link') + 'Invite people</b><small>Send this link (or the code) yourself, on WhatsApp, email or anywhere. Anyone with it can join.</small></div>' +
      '<div class="share-link"><input class="input" readonly value="' + esc(link) + '" aria-label="Invite link"><button class="btn" data-act="team-copy" data-link="' + esc(link) + '">' + ic('copy') + ' Copy link</button></div>' +
      '<div class="tm-code"><span>Code <b>' + esc(d.invite_code) + '</b></span><span class="tm-jr">People who join get<span class="seg sm" role="group" aria-label="Role for people who join">' +
      ['edit', 'view'].map(r => '<button class="' + (d.join_role === r ? 'on' : '') + '" data-act="team-joinrole" data-role="' + r + '">' + ROLE_NAME[r] + '</button>').join('') + '</span></span>' +
      '<button class="mini ghost" data-act="team-newcode" title="The old link and code stop working">' + ic('refresh') + ' New link</button></div>' : '') +
    teamLimitHTML(d.limit) +
    '<div class="share-sec"><b>' + ic('users') + 'People</b>' + (admin ? '<small>Admins invite people and change roles. Can edit: change shared work. Can view: read it.</small>' : '') + '</div>' +
    '<div class="share-people">' + d.members.map(m => '<div class="share-person"><span class="sp-av">' + esc(m.email.charAt(0).toUpperCase()) + '</span><span class="sp-t"><b>' + esc(m.email) + (m.you ? ' (you)' : '') + '</b><small>Joined ' + esc(agoDate(m.joined_at)) + '</small></span>' +
      (admin && !m.you ? '<select class="tm-role" data-team-role data-user="' + m.user_id + '" aria-label="Role of ' + esc(m.email) + '">' + ['admin', 'edit', 'view'].map(r => '<option value="' + r + '"' + (m.role === r ? ' selected' : '') + '>' + ROLE_NAME[r] + '</option>').join('') + '</select>' +
        '<button class="icon-btn" data-act="team-kick" data-user="' + m.user_id + '" data-email="' + esc(m.email) + '" title="Remove from the team" aria-label="Remove ' + esc(m.email) + '">' + ic('x') + '</button>'
        : '<span class="tm-role-t">' + ROLE_NAME[m.role] + '</span>') + '</div>').join('') + '</div>' +
    '<div class="share-sec"><b>' + ic('code') + 'Shared with the team</b></div>' +
    '<div class="share-people">' + (d.items.length ? d.items.map(i => '<div class="share-person tm-item" data-act="team-item" data-id="' + i.chat_id + '" role="button" tabindex="0"><span class="sp-av ic">' + ic(i.mode === 'code' ? 'code' : 'sparkles') + '</span>' +
      '<span class="sp-t"><b>' + esc(i.title === 'New chat' && i.mode === 'code' ? 'New project' : i.title) + '</b><small>' + (i.yours ? 'Yours' : esc(i.owner)) + ' · changed ' + esc(agoDate(i.changed_at)) + '</small></span>' +
      (i.yours || admin ? '<button class="icon-btn" data-act="team-unshare" data-id="' + i.chat_id + '" title="Take it out of the team" aria-label="Take it out of the team">' + ic('x') + '</button>' : '') + '</div>').join('')
      : '<p class="share-empty">Nothing yet. Open a chat or project, press Share at the top and pick this team.</p>') + '</div>' +
    (admin ? '<form class="share-add" id="teamRenameForm"><input class="input" id="teamRename" maxlength="80" value="' + esc(d.name) + '" aria-label="Team name" required><button class="btn" type="submit">Rename</button></form>' : '') +
    '<div class="tm-foot"><button class="btn ghost" data-act="team-leave">' + ic('logout') + ' Leave team</button>' + (admin ? '<button class="btn danger" data-act="team-delete">' + ic('trash') + ' Delete team</button>' : '') + '</div>';
}
// A daily Forge Cloud limit the Forge admin set on this team's shared work, and how much of it is used today.
function teamLimitHTML(l) {
  if (!l || l.cost_day == null) return '';
  const pct = l.cost_day ? l.used_today / l.cost_day : 1, stop = pct >= (l.stop_at || 0.97), warn = pct >= (l.warn_at || 0.8);
  return '<div class="tm-limit' + (stop ? ' stop' : warn ? ' warn' : '') + '"><div class="tm-limit-t"><b>' + (stop ? 'Forge Cloud has stopped on this team\'s work for today' : 'Team limit: $' + l.cost_day.toFixed(2) + ' of Forge Cloud a day') + '</b>' +
    '<small>' + Math.round(pct * 100) + '% used today, shared by everyone working on the team\'s chats and projects. ' + (stop ? 'Your own chats still work, and so do your own keys and Local. It starts again at midnight UTC.' : 'It starts again at midnight UTC.') + '</small></div>' +
    '<div class="tm-meter" role="meter" aria-label="Team limit used today" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, Math.round(pct * 100)) + '"><i style="width:' + Math.min(100, Math.round(pct * 100)) + '%"></i></div></div>';
}
function agoDate(iso) {
  const t = Date.parse(iso); if (!t) return '';
  const days = Math.floor((Date.now() - t) / DAY_MS);
  return days < 1 ? 'today' : days === 1 ? 'yesterday' : days < 30 ? days + ' days ago' : new Date(t).toLocaleDateString();
}
async function teamAfterChange(id) { await loadTeams(); await teamPull(); if (id) loadTeam(id); else renderTeams(); }
async function teamCreate(name) {
  name = String(name || '').trim(); if (!name) return;
  try { const t = await hooks.api.teamCreate(name); await loadTeams(); openTeams({ kind: 'team', id: t.id }); toast('Team created. Copy the invite link and send it to people.'); }
  catch (e) { teamError(e); }
}
async function openJoin(code) {
  if (!canTeams()) return;
  modalKind = 'teams'; teamView = { kind: 'join', code: code };
  $('#shareModal').classList.add('open'); renderTeams();
  try {
    const info = await hooks.api.teamJoinInfo(code);
    if (info.member) { openTeams({ kind: 'team', id: info.id }); return; }
    teamView.info = info;
  } catch (e) { teamView.error = (e && e.message) || String(e); }
  renderTeams();
}
async function teamJoin(code) {
  code = String(code || '').trim(); if (!code) return;
  try {
    const t = await hooks.api.teamJoin(code);
    openTeams({ kind: 'team', id: t.id });
    await teamAfterChange(t.id);
    toast('You joined ' + t.name + '. What they share shows under the team in your sidebar.');
  } catch (e) { teamError(e); }
}
async function teamRename(name) {
  if (!teamData) return;
  try { await hooks.api.teamUpdate(teamData.id, { name: String(name || '').trim() }); await teamAfterChange(teamData.id); toast('Renamed'); } catch (e) { teamError(e); }
}
async function teamJoinRole(role) {
  if (!teamData || teamData.join_role === role) return;
  try { await hooks.api.teamUpdate(teamData.id, { join_role: role }); teamData.join_role = role; renderTeams(); toast('People who join now get “' + ROLE_NAME[role] + '”.'); } catch (e) { teamError(e); }
}
async function teamNewCode() {
  if (!teamData || !confirm('Make a new invite link? The old link and code stop working. People already in the team stay.')) return;
  try { const r = await hooks.api.teamNewCode(teamData.id); teamData.invite_code = r.invite_code; renderTeams(); toast('New link made. Send it to the people you want to invite.'); } catch (e) { teamError(e); }
}
async function teamSetRole(userId, role, sel) {
  if (!teamData) return;
  try { await hooks.api.teamRole(teamData.id, userId, role); await teamAfterChange(teamData.id); toast('Role changed to “' + ROLE_NAME[role] + '”.'); }
  catch (e) { teamError(e); loadTeam(teamData.id); if (sel) sel.blur(); }
}
async function teamKick(userId, email) {
  if (!teamData || !confirm('Remove ' + email + ' from ' + teamData.name + '? They lose access to the team\'s work, and what they shared leaves the team with them.')) return;
  try { await hooks.api.teamRemove(teamData.id, userId); await teamAfterChange(teamData.id); toast(email + ' was removed.'); } catch (e) { teamError(e); }
}
async function teamLeave() {
  const d = teamData; if (!d) return;
  if (!confirm('Leave ' + d.name + '? You lose access to its shared work, and what you shared leaves the team.')) return;
  const me = d.members.find(m => m.you);
  try { await hooks.api.teamRemove(d.id, me.user_id); openTeams({ kind: 'list' }); await teamAfterChange(); toast('You left ' + d.name + '.'); } catch (e) { teamError(e); }
}
async function teamDelete() {
  const d = teamData; if (!d) return;
  if (!confirm('Delete ' + d.name + ' for everyone? People lose access to what was shared with it. Everyone\'s chats and projects stay with their owners.')) return;
  try { await hooks.api.teamDelete(d.id); openTeams({ kind: 'list' }); await teamAfterChange(); toast(d.name + ' was deleted.'); } catch (e) { teamError(e); }
}
async function teamUnshare(chatId) {
  if (!teamData) return;
  try { await hooks.api.chatTeamRemove(chatId, teamData.id); await teamAfterChange(teamData.id); } catch (e) { teamError(e); }
}
async function openTeamItem(id) {
  let c = S.chats.find(x => x.id === id);
  if (!c) { await teamPull(); c = S.chats.find(x => x.id === id); }
  if (!c) { toast('Couldn\'t open it. Try again in a moment.'); return; }
  closeShare(); $('#content').classList.remove('wsfocus');
  S.cur = id; destroyEditor(); renderAll(); scheduleSave();
}

// Auto-delete (the admin turns it on): chats and projects nobody changes for 30, 60 or 90 days are deleted
// once a day. The sidebar says so, and a chat with a week or less left shows a countdown; clicking it keeps it.
const DAY_MS = 86400000;
const autoDelete = () => (catalog.auto_delete && catalog.auto_delete.on ? catalog.auto_delete.days : 0);
function daysLeft(c) {
  const days = autoDelete();
  if (!days || !c.messages.length || c.running) return null;
  return Math.max(0, Math.ceil(((c.updated || c.created || Date.now()) + days * DAY_MS - Date.now()) / DAY_MS));
}
function soonHTML(c) {
  const left = daysLeft(c);
  if (left == null || left > 7) return '';
  const when = left <= 1 ? 'today or tomorrow' : 'in ' + left + ' days';
  const what = c.mode === 'code' ? 'project' : 'chat';
  return '<button class="hsoon" data-act="keep-chat" data-id="' + c.id + '" title="Nobody changed this ' + what + ' for a while, so it is deleted ' + when + '. Click to keep it." aria-label="Deletes ' + when + '. Keep it">' +
    ic('clock') + (left <= 1 ? '1d' : left + 'd') + '</button>';
}
async function keepChat(id) {
  const c = S.chats.find(x => x.id === id); if (!c) return;
  try {
    await hooks.api.upsertChat({ id: c.id, title: String(c.title || 'New chat').slice(0, 200), mode: c.mode, project_id: c.projectId || null });
    c.updated = Date.now(); renderHistory(); scheduleSave();
    toast('Kept. It counts from today again.');
  } catch (e) { toast(e && e.offline ? 'You\'re offline. Try again when you\'re back online.' : 'Couldn\'t keep it: ' + ((e && e.message) || e)); }
}
function renderHistory() {
  agentsChanged();
  if (renaming && document.contains(renaming)) return;   // redrawn when the rename ends
  const item = c => {
    const title = c.title === 'New chat' && c.mode === 'code' ? 'New project' : c.title === 'New chat' && isPaper(c) ? 'New paper' : c.title, mine = mineChat(c);
    return '<div class="hitem ' + (c.id === S.cur ? 'on' : '') + (mine ? '' : ' shared') + '" data-act="chat" data-id="' + c.id + '" title="' + esc(title + (mine ? '' : ' · ' + c.owner)) + '">' +
      (c.running ? '<span class="spin"></span>' : ic(c.mode === 'code' ? 'code' : isPaper(c) ? 'book' : 'sparkles')) + (AG.unseen.has(c.id) ? '<span class="ag-dot" title="Finished while you were elsewhere"></span>' : '') +
      '<span class="t">' + esc(title) + (mine ? '' : '<small>' + esc(c.owner || '') + (c.readOnly ? ' · view only' : '') + '</small>') + '</span>' + (mine ? soonHTML(c) +
      '<button class="hmore" data-act="row-menu" data-id="' + c.id + '" title="Rename, share or delete" aria-label="More for ' + esc(title) + '" aria-haspopup="menu" aria-expanded="false">' + ic('more') + '</button>' : '') + '</div>';
  };
  const kind = chatKind(cur()), code = kind === 'code', g = HISTORY_GROUPS.find(x => x.mode === kind) || HISTORY_GROUPS[1];
  const known = new Set(S.teams.map(t => t.id));
  const inTeam = c => (c.teams || []).some(id => known.has(id));
  const list = S.chats.filter(c => chatKind(c) === kind && !inTeam(c));
  // Teams and "Shared with me" come first: your own list grows long, and these would drop out of sight below it.
  const teamsHTML = S.teams.map(t => {
    const items = S.chats.filter(c => chatKind(c) === kind && (c.teams || []).includes(t.id));
    return '<section class="hgroup team" aria-label="Team ' + esc(t.name) + '"><div class="side-label hg-head"><span class="hg-team">' + ic('users') + esc(t.name) + '</span>' +
      (items.length ? '<span class="hg-n">' + items.length + '</span>' : '') +
      '<button class="hg-add" data-act="team-open" data-id="' + t.id + '" title="Team members and invite" aria-label="Open team ' + esc(t.name) + '">' + ic('chevR') + '</button></div>' +
      (items.length ? items.map(item).join('') : '<p class="hg-empty" title="Open a ' + g.one + ', press Share and pick this team.">Nothing shared yet. Use Share on a ' + g.one + '.</p>') + '</section>';
  }).join('');
  $('#history').innerHTML = teamsHTML + sharedGroupHTML(code) +
    '<section class="hgroup" aria-label="' + g.label + '"><div class="side-label hg-head"><span>' + g.label + '</span>' +
    (list.length ? '<span class="hg-n">' + list.length + '</span>' : '') +
    '<button class="hg-add" data-act="new-chat" data-mode="' + g.mode + '" title="' + g.add + '" aria-label="' + g.add + '">' + ic('plus') + '</button></div>' +
    (list.length ? list.map(item).join('') : '<p class="hg-empty">' + g.empty + '</p>') +
    (autoDelete() ? '<p class="hg-note">' + ic('clock') + '<span>' + g.label + ' nobody changes for ' + autoDelete() + ' days are deleted.</span></p>' : '') + '</section>';
  const nb = $('.newchat'); if (nb) nb.innerHTML = ic('plus') + g.add;
  const of = $('.side-folder'); if (of) of.hidden = !code;   // Windows app: Open folder is for Code projects only
  const im = $('#sideImport'); if (im) im.hidden = !code;
}
function renderTop() {
  const chat = cur(), m = getModel();
  $('#modeAgent').classList.toggle('on', chatKind(chat) === 'agent');
  const mp = $('#modePaper'); if (mp) mp.classList.toggle('on', isPaper(chat));   // an older page has no Paper button
  $('#modeCode').classList.toggle('on', chat.mode === 'code');
  $('#pickerBtn').innerHTML = '<span class="dot" style="background:' + m.color + '"></span><span class="pl">' + esc(m.name) + '</span>' + ic('chevD');
  renderMenuList();
  const pill = $('#statusPill'), cs = m.mode === 'platform' ? costState() : null;
  pill.className = 'pill ' + (cs && cs.level === 'stop' ? 'bad' : cs && cs.level === 'warn' ? 'warn' : 'live');
  const mine = m.mode === 'byok' && !m.onPc;
  if (mine) loadKeyUsage();
  const left = m.mode === 'platform' ? quotaShort() : mine ? useShort(m.provider, m.model) : '';
  pill.innerHTML = ic(m.mode === 'local' ? 'monitor' : m.mode === 'byok' ? 'key' : 'globe') + sourceName(m) + (left ? ' · ' + esc(left) : '');
  pill.title = (mine && useLong(m.provider)) || 'Models and keys';
  renderGuardBadge(m);
  renderShareState(chat);
  updateComposer();
}
// ---------------------------------------------------------------- guardrails (set by the admin)
// Forge Cloud and My key answers go through the Forge server, which checks them. Local models and keys kept on
// this PC talk to the model directly, so the badge only shows for answers the server checks.
function guardInfo() { return catalog.guardrails && catalog.guardrails.on ? catalog.guardrails : null; }
function renderGuardBadge(m) {
  const b = $('#guardBadge');
  if (!b) return;
  const g = guardInfo(), shown = !!g && m.mode !== 'local' && !m.onPc;
  b.hidden = !shown;
  if (!shown) { closeGuardPop(); return; }
  b.innerHTML = ic('shield') + 'Guardrails on';
}
const GUARD_SCOPE = { agent: 'Agent only', code: 'Code only' };
function guardPopHTML(g) {
  return '<div class="gp-head">' + ic('shield') + '<div><b>Guardrails are on</b><span>Your admin turned these on. They check what you send and what the AI answers.</span></div></div>' +
    '<ul class="gp-list">' + g.items.map(i => '<li><b>' + esc(i.title) + (GUARD_SCOPE[i.scope] ? ' <span class="gp-scope">' + GUARD_SCOPE[i.scope] + '</span>' : '') + '</b><span>' + esc(i.text) + '</span></li>').join('') + '</ul>' +
    (g.words && g.words.length ? '<div class="gp-words"><b>Blocked words</b><div>' + g.words.map(w => '<span>' + esc(w) + '</span>').join('') + '</div></div>' : '') +
    (g.note ? '<div class="gp-note">' + esc(g.note) + '</div>' : '') +
    '<div class="gp-foot">' + (g.local_hidden ? 'Local models are hidden while guardrails are on, because Forge can\'t check them. ' : '') +
    'Your admin sees what was stopped, never what you wrote.</div>';
}
function closeGuardPop(focus) {
  const p = $('#guardPop');
  if (!p) return;
  p.remove();
  const b = $('#guardBadge');
  if (b) { b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); }
  document.removeEventListener('pointerdown', guardPopAway, true);
}
function guardPopAway(e) { if (!e.target.closest('#guardPop') && !e.target.closest('#guardBadge')) closeGuardPop(); }
function toggleGuardPop(anchor) {
  if ($('#guardPop')) { closeGuardPop(); return; }
  const g = guardInfo();
  if (!g) return;
  const b = $('#guardBadge') && !$('#guardBadge').hidden ? $('#guardBadge') : anchor;
  const p = document.createElement('div');
  p.id = 'guardPop';
  p.className = 'guard-pop';
  p.setAttribute('role', 'dialog');
  p.setAttribute('aria-label', 'Guardrails');
  p.innerHTML = guardPopHTML(g);
  document.body.appendChild(p);
  const r = b.getBoundingClientRect();
  p.style.top = Math.round(r.bottom + 8) + 'px';
  p.style.left = Math.round(Math.max(10, Math.min(r.left, innerWidth - p.offsetWidth - 10))) + 'px';
  if ($('#guardBadge')) $('#guardBadge').setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', guardPopAway, true);
}
// What the guardrails did to an answer: added up over its parts (a long document, a build's steps).
function addGuard(msg, g) {
  if (!msg || !g) return;
  const cur = msg.guard || { hidden: 0, flagged: [] };
  cur.hidden += g.hidden || 0;
  (g.flagged || []).forEach(f => { if (!cur.flagged.includes(f)) cur.flagged.push(f); });
  if (cur.hidden || cur.flagged.length) msg.guard = cur;
}
function guardNoteHTML(g) {
  const bits = [];
  if (g.hidden) bits.push(plural(g.hidden, 'item') + ' hidden by guardrails');
  if (g.flagged && g.flagged.length) bits.push('Flagged for your admin: ' + g.flagged.join(', ').toLowerCase());
  return bits.length ? '<button class="guard-note" data-act="guardrails" title="See what the guardrails check">' + ic('shield') + '<span>' + esc(bits.join(' · ')) + '</span></button>' : '';
}
function guardStopHTML(message, kept) {
  return '<div class="paused guard-stop"><div class="p-head">' + ic('shield') + '<b>Guardrails stopped this</b></div>' +
    '<div class="p-msg">' + esc(message) + '</div>' +
    '<div class="p-tip">Your admin set this. ' + esc(kept) + ' Change your message and send it again.</div>' +
    '<div class="p-actions"><button class="mini" data-act="guardrails">' + ic('shield') + ' See guardrails</button></div></div>';
}
// The ⋯ menu on one of your chats or projects in the sidebar: Rename, Share, Delete.
let rowMenuFor = null, renaming = null;
function closeRowMenu(focusBack) {
  const menu = $('#rowMenu'); if (menu.hidden) return;
  menu.hidden = true;
  const btn = $('#history .hmore[data-id="' + rowMenuFor + '"]');
  if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.closest('.hitem').classList.remove('menu-on'); if (focusBack) btn.focus(); }
  rowMenuFor = null;
}
function openRowMenu(btn, id) {
  const menu = $('#rowMenu');
  if (!menu.hidden && rowMenuFor === id) { closeRowMenu(); return; }
  closeRowMenu();
  const c = S.chats.find(x => x.id === id); if (!c || !mineChat(c)) return;
  openAcct(false); openBell(false);
  rowMenuFor = id;
  const what = c.mode === 'code' ? 'project' : 'chat';
  menu.innerHTML = '<button class="acct-item" role="menuitem" data-act="row-rename" data-id="' + id + '">' + ic('pen') + 'Rename</button>' +
    (canShare() || canTeams() ? '<button class="acct-item" role="menuitem" data-act="row-share" data-id="' + id + '">' + ic('share') + 'Share</button>' : '') +
    '<div class="acct-sep" role="separator"></div>' +
    '<button class="acct-item danger" role="menuitem" data-act="row-delete" data-id="' + id + '">' + ic('trash') + 'Delete ' + what + '</button>';
  menu.hidden = false;
  btn.setAttribute('aria-expanded', 'true'); btn.closest('.hitem').classList.add('menu-on');
  const b = btn.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(b.left - 6, window.innerWidth - w - 8)) + 'px';
  menu.style.top = (b.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, b.top - h - 4) : b.bottom + 4) + 'px';
  menu.querySelector('button').focus();
}
function rowMenuKey(e) {
  const items = $$('#rowMenu .acct-item'), i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); items[e.key === 'Home' ? 0 : items.length - 1].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRowMenu(true); }
  else if (e.key === 'Tab') closeRowMenu();
}
// Rename in place: Enter (or clicking away) saves, Esc keeps the old name. The new name syncs like any change.
function renameRow(id) {
  const c = S.chats.find(x => x.id === id), row = $('#history .hitem[data-id="' + id + '"]');
  if (!c || !row || !mineChat(c)) return;
  const old = c.mode === 'code' && c.title === 'New chat' ? 'New project' : c.title, span = row.querySelector('.t');
  row.classList.add('editing');
  span.innerHTML = '<input class="hrename" maxlength="200" aria-label="New name for ' + esc(old) + '">';
  const inp = span.querySelector('input');
  inp.value = old; renaming = inp; inp.focus(); inp.select();
  let done = false;
  const finish = save => {
    if (done) return; done = true; renaming = null;
    const v = inp.value.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (save && v && v !== old) { c.title = v; renderAll(); scheduleSave(); toast('Renamed'); } else renderHistory();
  };
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('click', e => e.stopPropagation());
}

// The bell: what other people did that concerns you. Checked when the app opens, every minute while it's in
// front, and when you come back to it. Opening the panel marks everything read; new ones stay marked until it closes.
const BELL = { items: [], unread: -1, fresh: new Set(), timer: 0 };
const canBell = () => canTeams() && !!hooks.api.notifications;
function bellText(n) {
  const who = '<b>' + esc(n.actor || 'Someone') + '</b>', what = '<b>' + esc(n.mode === 'code' && n.title === 'New chat' ? 'New project' : n.title || 'a chat') + '</b>', team = '<b>' + esc(n.team || 'a team') + '</b>';
  switch (n.kind) {
    case 'shared': return [who + ' shared ' + what + ' with you', n.mode === 'code' ? 'Project · view only' : 'Chat · view only', 'share'];
    case 'team_shared': return [who + ' shared ' + what + ' with ' + team, n.mode === 'code' ? 'Project' : 'Chat', n.mode === 'code' ? 'code' : 'sparkles'];
    case 'joined': return [who + ' joined ' + team, ROLE_NAME[n.role] || '', 'users'];
    case 'role': return [who + ' changed your role in ' + team, 'Now: ' + (ROLE_NAME[n.role] || n.role), 'shield'];
    case 'removed': return [who + ' removed you from ' + team, 'What you shared with it is private again', 'logout'];
    case 'team_deleted': return [who + ' deleted the team ' + team, 'Your own chats and projects are still yours', 'trash'];
    default: return [who, '', 'bell'];
  }
}
function bellAgo(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : agoDate(iso);
}
function renderBell() {
  const btn = $('#bellBtn'); if (!btn) return;
  btn.hidden = !canBell();
  const n = Math.max(0, BELL.unread);
  $('#bellN').hidden = !n; $('#bellN').textContent = n > 9 ? '9+' : String(n);
  btn.setAttribute('aria-label', n ? 'Notifications, ' + n + ' new' : 'Notifications');
  if ($('#bellPop').hidden) return;
  $('#bellList').innerHTML = BELL.items.length ? BELL.items.map(x => {
    const t = bellText(x), go = x.kind === 'shared' || x.kind === 'team_shared' || ((x.kind === 'joined' || x.kind === 'role') && x.team_id);
    return '<' + (go ? 'button' : 'div') + ' class="bell-item' + (!x.read || BELL.fresh.has(x.id) ? ' new' : '') + '"' + (go ? ' data-act="bell-open" data-id="' + x.id + '"' : '') + '>' +
      '<span class="bell-ic">' + ic(t[2]) + '</span><span class="bell-t"><span>' + t[0] + '</span><small>' + esc(t[1] ? t[1] + ' · ' : '') + esc(bellAgo(x.created_at)) + '</small></span>' +
      '</' + (go ? 'button' : 'div') + '>';
  }).join('') : '<p class="bell-empty">' + ic('bell') + '<span>Nothing yet. When someone shares something with you or joins your team, it shows here.</span></p>';
}
async function pollBell(quiet) {
  if (!canBell()) { renderBell(); return; }
  let r; try { r = await hooks.api.notifications(); } catch (e) { return; }
  const before = BELL.unread, seen = new Set(BELL.items.map(x => x.id));
  BELL.items = r.items || []; BELL.unread = $('#bellPop').hidden ? r.unread : 0;
  renderBell();
  const news = BELL.items.filter(x => !x.read && !seen.has(x.id));
  if (before >= 0 && news.length) {   // something new since the last look: bring the lists up to date
    if (news.some(x => x.kind === 'shared')) loadShared();
    if (news.some(x => x.kind !== 'shared')) loadTeams().then(teamPull);
    if (!quiet && $('#bellPop').hidden) toast(bellText(news[0])[0].replace(/<[^>]+>/g, ''));
  }
}
function placeBell() {
  const b = $('#bellBtn').getBoundingClientRect(), pop = $('#bellPop'), w = Math.min(360, window.innerWidth - 16);
  pop.style.width = w + 'px';
  pop.style.left = Math.max(8, Math.min(b.left, window.innerWidth - w - 8)) + 'px';
  pop.style.top = (b.bottom + 6) + 'px';
}
function openBell(show) {
  const pop = $('#bellPop'), btn = $('#bellBtn');
  if (show === undefined) show = pop.hidden;
  if (!show) { if (pop.hidden) return; pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); BELL.fresh.clear(); renderBell(); return; }
  openAcct(false);
  BELL.fresh = new Set(BELL.items.filter(x => !x.read).map(x => x.id));
  pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
  placeBell(); renderBell();
  const first = pop.querySelector('button'); if (first) first.focus();
  if (BELL.unread > 0 || BELL.fresh.size) {
    BELL.items.forEach(x => { x.read = true; }); BELL.unread = 0; renderBell();
    hooks.api.notificationsRead().then(() => pollBell(true), () => { /* offline: they show again next time */ });
  } else pollBell(true);
}
async function bellOpen(id) {
  const n = BELL.items.find(x => x.id === id); if (!n) return;
  openBell(false);
  if (n.kind === 'joined' || n.kind === 'role') { openTeams({ kind: 'team', id: n.team_id }); return; }
  if (n.kind === 'shared') { openShared(n.chat_id); return; }
  if (!S.chats.some(c => c.id === n.chat_id)) await loadTeams().then(teamPull);
  if (S.chats.some(c => c.id === n.chat_id)) {
    $('#content').classList.remove('wsfocus');
    if (window.innerWidth < 760) $('#app').classList.add('nosb');
    switchChat(n.chat_id);
  } else toast('You can\'t open that any more: it was taken out of the team, or you left it.');
}

// Search: any project or chat, yours, your teams' or shared with you, by its name or by the words in its messages.
// Ctrl+K (⌘K on a Mac) or the search button opens it; with nothing typed it shows the most recent ones.
const PAL = { hits: [], sel: 0, back: null };
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
function palWords(q) { return q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8); }
// The text with each word found marked, escaped piece by piece.
function palMark(text, words) {
  if (!words.length) return esc(text);
  const re = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  return text.split(re).map((part, i) => i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part)).join('');
}
function palSearch(q) {
  const words = palWords(q), out = [];
  const titleOf = c => c.mode === 'code' && c.title === 'New chat' ? 'New project' : (c.title || 'New chat');
  S.chats.forEach(c => {
    const title = titleOf(c), when = c.updated || c.created || 0, low = title.toLowerCase();
    const team = (c.teams || []).map(teamName).filter(Boolean)[0];
    const sub = !mineChat(c) ? (c.owner || '') + (c.readOnly ? ' · view only' : '') : team ? team : '';
    if (!words.length) { out.push({ kind: 'chat', c, title, sub, when, score: 0 }); return; }
    let score = 0, snippet = '';
    const inTitle = words.filter(w => low.includes(w)).length;
    score += inTitle * 10 + (low.startsWith(words[0]) ? 5 : 0);
    if (inTitle < words.length) {   // the other words must be in a message
      const need = words.filter(w => !low.includes(w));
      const m = (c.messages || []).find(x => { const t = String(x.text || '').toLowerCase(); return need.every(w => t.includes(w)); });
      if (!m) return;
      const t = String(m.text).replace(/<<<[^>]*>>>|```[a-z]*/gi, ' ').replace(/\s+/g, ' ').trim(), at = Math.max(0, t.toLowerCase().indexOf(need[0]));
      const from = Math.max(0, at - 40);
      snippet = (from ? '…' : '') + t.slice(from, from + 120) + (from + 120 < t.length ? '…' : '');
      score += 1;
    }
    out.push({ kind: 'chat', c, title, sub, when, score, snippet });
  });
  (S.shared || []).forEach(x => {
    if (S.chats.some(c => c.id === x.id)) return;
    const low = String(x.title || '').toLowerCase();
    if (words.length && !words.every(w => low.includes(w))) return;
    out.push({ kind: 'shared', id: x.id, mode: x.mode, title: x.title, sub: 'Shared by ' + x.owner + ' · view only', when: 0, score: words.length ? 8 : -1 });
  });
  out.sort((a, b) => b.score - a.score || b.when - a.when);
  return out.slice(0, words.length ? 40 : 8);
}
function renderPalette() {
  const q = $('#palQ').value, words = palWords(q);
  PAL.hits = palSearch(q);
  PAL.sel = Math.min(PAL.sel, Math.max(0, PAL.hits.length - 1));
  const mode = h => h.kind === 'chat' ? chatKind(h.c) : h.mode;   // a paper is its own kind (chatKind)
  $('#palList').innerHTML = (words.length ? '' : '<div class="pal-label">Recent</div>') + (PAL.hits.length ? PAL.hits.map((h, i) =>
    '<div class="pal-item' + (i === PAL.sel ? ' on' : '') + '" role="option" id="pal' + i + '" data-i="' + i + '" aria-selected="' + (i === PAL.sel) + '">' +
      '<span class="pal-ic">' + ic(h.kind === 'shared' ? 'users' : mode(h) === 'code' ? 'code' : mode(h) === 'paper' ? 'book' : 'sparkles') + '</span>' +
      '<span class="pal-t"><span class="pal-name">' + palMark(h.title, words) + '</span>' +
      (h.snippet ? '<span class="pal-snip">' + palMark(h.snippet, words) + '</span>' : '') + '</span>' +
      '<span class="pal-meta">' + (h.sub ? '<span>' + esc(h.sub) + '</span>' : '') + '<em>' + (mode(h) === 'code' ? 'Project' : mode(h) === 'paper' ? 'Paper' : 'Chat') + '</em></span></div>').join('')
    : '<div class="pal-empty">' + (words.length ? 'Nothing matches <b>' + esc(q) + '</b>. Try fewer words.' : 'No projects or chats yet.') + '</div>');
  $('#palCount').textContent = words.length ? (PAL.hits.length === 40 ? '40+' : PAL.hits.length) + (PAL.hits.length === 1 ? ' result' : ' results') : '';
  $('#palQ').setAttribute('aria-activedescendant', PAL.hits.length ? 'pal' + PAL.sel : '');
  const on = $('#palList .pal-item.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
function openPalette() {
  const pal = $('#palette');
  if (!pal.hidden) { $('#palQ').select(); return; }
  PAL.back = document.activeElement; PAL.sel = 0;
  pal.hidden = false; $('#palQ').value = '';
  renderPalette();
  $('#palQ').focus();
}
function closePalette() {
  const pal = $('#palette'); if (pal.hidden) return;
  pal.hidden = true;
  if (PAL.back && PAL.back.focus && document.contains(PAL.back)) PAL.back.focus();
}
function palOpen(i) {
  const h = PAL.hits[i]; if (!h) return;
  PAL.back = null; closePalette();
  $('#content').classList.remove('wsfocus');
  if (window.innerWidth < 760) $('#app').classList.add('nosb');
  if (h.kind === 'shared') openShared(h.id); else switchChat(h.c.id);
}
function palKey(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!PAL.hits.length) return;
    PAL.sel = (PAL.sel + (e.key === 'ArrowDown' ? 1 : -1) + PAL.hits.length) % PAL.hits.length;
    renderPalette();
  } else if (e.key === 'Enter') { e.preventDefault(); palOpen(PAL.sel); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  else if (e.key === 'Tab') e.preventDefault();   // the box keeps focus while it is open
}

// Settings and account: the menu above your name at the bottom of the sidebar. Arrow keys move through it;
// Esc or a click anywhere else closes it.
const acctOpen = () => !$('#acctMenu').hidden;
function openAcct(show) {
  const menu = $('#acctMenu'), btn = $('#acctBtn');
  show = show == null ? menu.hidden : show;
  menu.hidden = !show;
  btn.setAttribute('aria-expanded', String(show));
  if (show) { const first = acctItems()[0]; if (first) first.focus(); }
}
const acctItems = () => $$('#acctMenu .acct-item').filter(el => !el.hidden);
function acctKey(e) {
  const items = acctItems(), i = items.indexOf(document.activeElement);
  const to = e.key === 'ArrowDown' ? items[(i + 1) % items.length] : e.key === 'ArrowUp' ? items[(i - 1 + items.length) % items.length]
    : e.key === 'Home' ? items[0] : e.key === 'End' ? items[items.length - 1] : null;
  if (to) { e.preventDefault(); to.focus(); }
  else if (e.key === 'Tab') openAcct(false);
}
function ensureMenu() {
  const menu = $('#menu');
  if (menu.dataset.ready) return;
  menu.dataset.ready = '1';
  menu.innerHTML = '<div class="menu-search">' + ic('search') + '<input type="text" id="menuQ" placeholder="Search models" autocomplete="off" spellcheck="false" aria-label="Search models"></div>' +
    '<div class="menu-list" id="menuList"></div>';
  const q = $('#menuQ');
  q.addEventListener('input', renderMenuList);
  q.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); const first = $('#menuList [data-act="pick-model"]'); if (first) first.click(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); const first = $('#menuList .menu-item'); if (first) first.focus(); }
  });
  $('#menuList').addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = $$('#menuList .menu-item'), i = items.indexOf(document.activeElement);
    const next = items[i + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next) next.focus(); else if (e.key === 'ArrowUp') q.focus();
  });
}
function openModelMenu(open) {
  ensureMenu();
  const menu = $('#menu'), show = open == null ? !menu.classList.contains('open') : open;
  menu.classList.toggle('open', show);
  $('#pickerBtn').setAttribute('aria-expanded', String(show));
  if (!show) return;
  $('#menuQ').value = '';
  renderMenuList();
  const on = $('#menuList .menu-item.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
  if (window.matchMedia('(pointer: fine)').matches) $('#menuQ').focus();
}
function renderMenuList() {
  ensureMenu();
  const m = getModel(), q = ($('#menuQ').value || '').trim().toLowerCase(), code = isSmallForCode.mode();
  const list = modelList().map(x => code && isSmallForCode(x) ? Object.assign({}, x, { desc: 'Small model · basic builds' + (x.desc ? ' · ' + x.desc : '') }) : x).filter(x => !q || [x.menuName, x.name, x.tag, x.desc, x.group].some(v => v && String(v).toLowerCase().includes(q)));
  const groups = GROUPS.filter(g => (g !== 'My key' || allowKeys() || list.some(x => x.group === g)) && (g !== 'Local' || allowLocal()));
  const html = groups.map(g => {
    const items = list.filter(x => x.group === g);
    let extra = '';
    const rows = items.map(x =>
      '<button class="menu-item ' + (x.id === m.id ? 'on' : '') + '" data-act="pick-model" data-id="' + esc(x.id) + '"><span class="dot" style="background:' + x.color + '"></span>' +
      '<span class="mi-main"><span class="n">' + esc(x.menuName || x.name) + '</span>' + (x.desc ? '<span class="d">' + esc(x.desc) + '</span>' : '') + '</span>' +
      (x.tag ? '<span class="mi-tag">' + esc(x.tag) + '</span>' : '') + (x.id === m.id ? ic('check', 'mi-check') : '') + '</button>').join('');
    if (g === 'My key' && allowKeys() && !q) {
      const unset = catalog.providers.filter(p => p.saved && !items.some(x => x.provider === p.id));
      extra += unset.map(p => '<button class="menu-item" data-act="open-settings" data-provider="' + esc(p.id) + '"><span class="dot" style="background:' + SOURCE_COLORS.key + '"></span>' +
        '<span class="mi-main"><span class="n">' + esc(p.name) + '</span><span class="d">Key saved · choose a model to use it</span></span></button>').join('');
      extra += '<button class="menu-item add" data-act="open-settings" data-tab="keys">' + ic('key') + '<span>' + (items.length || unset.length ? 'Add models or keys…' : 'Add your own key…') + '</span></button>';
    }
    // Each list shows five models, then scrolls on its own, so the other lists stay in sight.
    return rows || extra ? '<div class="menu-group">' + g + (items.length > 5 ? '<span class="mg-n">' + items.length + '</span>' : '') + '</div>' +
      (rows ? '<div class="menu-sec' + (items.length > 5 ? ' more' : '') + '">' + rows + '</div>' : '') + extra : '';
  }).join('');
  $('#menuList').innerHTML = html || '<div class="menu-empty">No model matches “' + esc(q) + '”.</div>';
}
function renderMaintenance() {
  const bar = $('#maintBar');
  if (!bar) return;
  const on = !!catalog.maintenance;
  bar.hidden = !on;
  if (!on) return;
  const admin = hooks.user && hooks.user.role === 'admin';
  bar.innerHTML = ic('alert') + '<span><b>' + (admin ? 'Maintenance mode is on.' : 'Forge is in maintenance.') + '</b> ' +
    esc(admin ? 'Other people can\'t start new answers; you still can, to test.' : catalog.maintenance_message || 'You can read your chats and files, but new answers are paused for now.') + '</span>' +
    (admin && !DK.enabled ? '<a href="/admin/#system">Open the admin console</a>' : '');
}
function updateComposer() {
  const chat = cur(), m = getModel(), btn = $('#sendBtn');
  renderGhBtn(chat); renderRefs(chat);
  const running = !!chat.running;
  btn.classList.toggle('stop', running);
  btn.innerHTML = running ? ic('stop') : ic('up');
  btn.setAttribute('aria-label', running ? 'Stop' : 'Send');
  btn.title = running ? 'Stop the agent' : 'Send (Enter)';
  const planning = chat.mode === 'code' && chat.messages.some(x => x.kind === 'run' && x.run && x.run.status === 'planning');
  $('#input').placeholder = isPaper(chat) ? (chat.messages.some(x => x.kind === 'paper' && x.output) ? 'Ask for a change to the paper, or add notes and results…' : 'Describe the paper: the idea, and paste your notes or results…')
    : chat.mode !== 'code' ? 'Ask for slides, a report, a spreadsheet…'
    : planning ? 'Approve the plan above, or say what to change in it…' : (REFS.get(chat.id) || []).length ? 'Ask about the selected code, or say what to change in it…' : chat.ws.order.length ? 'Describe a change to make…' : 'Describe an app to build…';
  let hint;
  const cs = m.mode === 'platform' ? costState() : null;
  if (cs && cs.level) hint = ic('alert') + '<span class="hint-' + cs.level + '" title="' + esc(costText(cs)) + '">' + esc(costText(cs)) + '</span>';
  else if (restingText(platformEntry(m))) {
    // The chosen model failed lately: say why, and which model answers meanwhile.
    const pe = platformEntry(m), pm = catalog.platform.models || [];
    const rest = pm.filter(x => x !== pe && !restingText(x)), next = (chat.mode === 'code' ? bySize(rest) : rest)[0];
    const text = pe.name + ' ' + (pe.resting.reason || 'failed lately') + (pe.resting.until ? ' (back at ' + clock(pe.resting.until) + ')' : '') + (next ? ', so Forge Cloud uses ' + next.name + ' meanwhile.' : '.');
    hint = ic('alert') + '<span class="hint-warn" title="' + esc(text) + '">' + esc(text) + '</span>';
  }
  else if (chat.mode === 'code' && isSmallForCode(m)) {
    // A small model builds plain, fragile apps: say so, and offer a bigger one when there is one (not one that is resting).
    const ok = x => x.live && x.mode !== 'mock' && !restingText(platformEntry(x));
    const better = modelList().find(x => ok(x) && modelTier(x) === 'large') || modelList().find(x => ok(x) && !isSmallForCode(x));
    const text = (m.menuName || m.name) + ' is a small model, so apps it builds look basic.';
    hint = ic('alert') + '<span class="hint-warn" title="' + esc(text + ' A bigger model builds better apps.') + '">' + esc(text) + '</span>' +
      (better ? '<button class="hint-link" data-act="pick-model" data-id="' + esc(better.id) + '">Use ' + esc(better.menuName || better.name) + '</button>' : '');
  }
  else if (m.mode === 'platform') hint = ic('globe') + '<span>Forge Cloud · ' + esc(catalog.loaded && !catalog.platform.available ? 'not set up on this server' : quotaText()) + '</span>';
  else if (m.mode === 'mock') hint = ic('globe') + '<span>Forge test model · test answers, no quota</span>';
  else if (m.mode === 'byok') {
    const used = m.onPc ? '' : useShort(m.provider, m.model);
    const fb = keyFallbacks(m).length;
    hint = ic('key') + '<span>' + (m.onPc ? 'My key on this PC · ' : 'My key · ') + esc(m.providerName) + ' · ' + esc(m.model) + (fb ? ' · then ' + plural(fb, 'fallback') : '') + (used ? ' · ' + esc(used) : '') + '</span>';
  }
  else hint = ic('monitor') + '<span>Local · ' + esc(sourceName(m)) + ' · ' + esc(m.model) + '</span>';
  $('#compHint').innerHTML = (isPaper(chat) ? venuePickerHTML(chat) : '') + hint;
}
/** True for a small model in Code mode (the test model is exempt: it only plays back test answers). */
function isSmallForCode(m) { return !!m && m.mode !== 'mock' && modelTier(m) === 'small'; }
isSmallForCode.mode = () => { const c = S.cur ? cur() : null; return !!c && c.mode === 'code'; };
function showCompErr(t) { $('#compErr').textContent = t; }

// A Code project that already has files (imported, or a folder opened in the Windows app) and no chat yet.
const SUGS_HAVE = [
  { i: 'book', t: 'Explain how this project is put together' },
  { i: 'wrench', t: 'Find bugs in this project and fix them' },
  { i: 'phone', t: 'Make it work well on phones' }
];
function haveHTML(chat) {
  const ws = chat.ws, n = ws.order.length, git = ws.git;
  return '<div class="empty"><div class="big">' + markSVG() + '</div>' +
    '<h1>What should we <em>change</em>?</h1>' +
    '<p>' + esc(plural(n, 'file')) + (git ? ' from ' + esc(git.owner + '/' + git.repo) : '') + ' ' + (n === 1 ? 'is' : 'are') + ' in the workspace. Ask for a change: Forge reads the files it needs first, then shows you a live preview.' +
      (git ? ' Push your changes back with the GitHub button at the top.' : '') + '</p>' +
    '<div class="sugs">' + SUGS_HAVE.map(s => '<div class="sug" data-act="sug" data-text="' + esc(s.t) + '" role="button" tabindex="0"><span class="s-i">' + ic(s.i) + '</span><span class="s-t">' + esc(s.t) + '</span></div>').join('') + '</div></div>';
}
function emptyHTML(mode) {
  const paper = mode === 'paper';
  return '<div class="empty"><div class="big">' + markSVG() + '</div>' +
    '<h1>' + (mode === 'code' ? 'What should we <em>build</em>?' : paper ? 'What should we <em>write</em>?' : 'What can I <em>make</em> for you?') + '</h1>' +
    '<p>' + (mode === 'code' ? 'Forge writes the code, runs it in a sandbox and shows you a live preview.'
      : paper ? 'Forge plans a research paper, finds real references on Semantic Scholar, writes each section citing only those, and has a reviewer score and improve it. Paste your notes or results: it uses only your numbers.'
      : 'Forge researches a topic, then makes slides, documents and spreadsheets.') + '</p>' +
    '<div class="sugs">' + SUGS[mode].map(s => '<div class="sug" data-act="sug" data-text="' + esc(s.t) + '" role="button" tabindex="0"><span class="s-i">' + ic(s.i) + '</span><span class="s-t">' + esc(s.t) + '</span></div>').join('') + '</div>' +
    (paper ? '<div class="sample-link"><a data-act="paper-check-open" role="button" tabindex="0">Check a paper you wrote</a> · <a data-act="paper-sources" role="button" tabindex="0">Add your sources first</a></div>'
      : '<div class="sample-link">Or <a data-act="open-sample" data-mode="' + mode + '" data-text="' + esc(mode === 'code' ? 'Build a to-do app with filters' : 'Make a pitch deck on the EV market in India') + '" role="button" tabindex="0">try a finished sample</a> first. Samples are played back without AI.</div>') +
    '<div class="switch-hint">Switch between <b>Agent</b>, <b>Paper</b> and <b>Code</b> at the top. Pick a model there too: Forge Cloud is free each day, or use your own key or a local model.</div></div>';
}
function stepHTML(s) {
  const icon = s.status === 'running' ? '<span class="spin"></span>'
    : s.status === 'error' ? '<span style="color:var(--err);display:grid">' + ic('x') + '</span>'
    : s.status === 'stopped' ? '<span style="color:var(--text-3);display:grid">' + ic('stop') + '</span>'
    : '<span style="color:var(--ok);display:grid">' + ic('check') + '</span>';
  return '<div class="step ' + s.status + '"><span class="ic">' + icon + '</span><div><div class="lbl">' + esc(s.label) + '</div>' + (s.detail ? '<div class="det">' + esc(s.detail) + '</div>' : '') + '</div></div>';
}
function msgHTML(chat, m) {
  if (m.role === 'user') {
    const editing = EDITING && EDITING.chat === chat.id && EDITING.id === m.id && canEditMsg(chat, m);
    const head = '<div class="msg user" id="m-' + m.id + '">' + (m.refs && m.refs.length ? '<div class="u-refs">' + m.refs.map(r => refChip(r, 'open-ref')).join('') + '</div>' : '') + (m.shot ? shotHTML(chat, m, true) : '');
    if (editing) {
      return head + '<form class="u-edit" id="uEditForm" data-id="' + m.id + '"><textarea id="uEditText" rows="2" maxlength="20000" aria-label="Edit your message">' + esc(EDITING.text) + '</textarea>' +
        '<div class="u-edit-bar"><span class="u-edit-hint">' + (chat.mode === 'code' ? 'The answer starts again, from the files as they were before this message.' : 'The answer starts again.') + '</span>' +
        '<button type="button" class="mini ghost" data-act="u-edit-cancel">Cancel</button><button type="submit" class="mini primary">' + ic('refresh') + ' Run again</button></div></form></div>';
    }
    return head + '<div class="bubble">' + esc(m.text) + '</div>' +
      (canEditMsg(chat, m) ? '<div class="u-actions"><button class="mini ghost" data-act="u-edit" data-id="' + m.id + '" title="Change this message and run it again">' + ic('pen') + ' Edit</button></div>' : '') + '</div>';
  }
  const running = !!(chat.running && chat.running.msg === m);
  let h = '<div class="msg ai" id="m-' + m.id + '"><div class="meta"><span class="avatar">' + markSVG() + '</span><b>Forge</b><span>· ' + esc(m.live ? (m.modelLabel || getModel(m.model).name) : 'Sample') + '</span><span class="pill ' + (m.live ? 'live' : 'sim') + '">' + (m.live ? 'Live' : 'Sample') + '</span>' + (m.time ? '<span>· ' + m.time + '</span>' : '') + '</div>';
  if (m.steps.length || running) {
    const curStep = m.steps.filter(s => s.status === 'running').pop();
    const paused = !running && !!m.paused;
    // "Stopped with an error" only when the work really stopped; a finished run where a step hit a
    // problem (an edit that did not apply, a preview error that was then fixed) says so instead.
    const failed = !running && !paused && !!m.error;
    const stopped = !running && !failed && m.steps.some(s => s.status === 'stopped');
    const problems = !running && !paused && !failed && !stopped ? m.steps.filter(s => s.status === 'error').length : 0;
    const headLabel = running ? (curStep ? curStep.label + '…' : (m.streaming ? 'Writing the answer…' : 'Working…'))
      : paused ? (m.paused.code === 'guardrail' ? 'Stopped by guardrails' : 'Paused') : failed ? 'Stopped with an error' : stopped ? 'Stopped'
      : 'Completed ' + plural(m.steps.length, 'step') + (problems ? ' · ' + plural(problems, 'problem') : '');
    const headIcon = running ? '<span class="spin"></span>'
      : paused || problems ? '<span style="color:var(--warn);display:grid">' + ic('alert') + '</span>'
      : failed ? '<span style="color:var(--err);display:grid">' + ic('x') + '</span>'
      : stopped ? '<span style="color:var(--text-3);display:grid">' + ic('stop') + '</span>'
      : '<span class="ok">' + ic('check') + '</span>';
    h += '<div class="steps ' + (m.collapsed ? 'collapsed' : '') + '"><div class="steps-head" data-act="toggle-steps" data-id="' + m.id + '">' + headIcon + '<span>' + esc(headLabel) + '</span><span class="spacer"></span>' + ic('chevD', 'chev') + '</div>' +
      (m.steps.length ? '<div class="steps-body">' + m.steps.map(stepHTML).join('') + '</div>' : '') + '</div>';
  }
  if (m.note) h += '<div class="note">' + esc(m.note) + '</div>';
  if (m.tools && m.tools.length) h += toolStepsHTML(chat, m, running);
  if (m.kind === 'run' && m.run) {
    const intro = planIntro(m.text);
    if (intro) h += '<div class="md">' + md(intro) + '</div>';
    h += runCardHTML(chat, m);
    if (m.summary) h += '<div class="md">' + md(m.summary) + '</div>';
  } else if (m.kind === 'edit') {
    if (m.text) h += '<div class="md">' + answerHTML(m.text, m.failedSegs) + '</div>';
    if (m.checked) h += '<div class="dk-checks">' + ic('check') + '<span>' + inlineMd(m.checked) + '</span></div>';
  } else if (m.kind === 'forgemd') {
    h += DK.enabled ? DK.forgeHTML(chat, m) : (m.text ? '<div class="md">' + answerHTML(m.text) + '</div>' : '');
  } else if (m.streaming && MC.writesCall(m.text) && !m.liveApp) {
    const t = MC.visibleText(m.text || '');
    if (t) h += '<div class="md">' + md(t) + '</div>';
    h += '<div class="gf-prev">' + ic('wrench') + ' Choosing a tool…</div>';
  } else if (m.liveApp) {
    const t = A2.visibleText(m.text || '');
    if (t || m.streaming) h += '<div class="md">' + withCursor(md(t + (m.streaming ? CUR : ''))) + '</div>';
    h += a2uiHTML(chat, m);
  } else if (m.card || (m.streaming && CD.writesCard(m.text))) {
    const t = CD.visibleText(m.text || '');
    if (t || m.streaming) h += '<div class="md">' + withCursor(md(t + (m.streaming ? CUR : ''))) + '</div>';
    h += m.card ? a2uiHTML(chat, m) : '<div class="gf-prev">' + ic('list') + ' Making the card…</div>';
  } else if (m.form || (m.streaming && GF.writesForm(m.text))) {
    const t = GF.visibleText(m.text || '');
    if (t || m.streaming) h += '<div class="md">' + withCursor(md(t + (m.streaming ? CUR : ''))) + '</div>';
    h += m.form ? formCardHTML(m) + '<div class="gf-prev">' + ic('eye') + ' Preview: try it here. Answers typed here stay in this chat and aren\'t sent anywhere.</div>' + a2uiHTML(chat, m)
      : '<div class="gf-prev">' + ic('list') + ' Writing the form…</div>';
  } else if (m.kind === 'paper-extra' && m.extra && m.extra.poster && !running && m.output) {
    h += posterCardHTML(m) + '<details class="out-text"><summary>Show the poster text</summary><div class="md">' + md(m.text) + '</div></details>';
  } else if (m.kind === 'paper-check' && !running && m.output) {
    h += checkInfoHTML(m) + outputCardHTML(m) + '<details class="out-text"><summary>Show the full report</summary><div class="md">' + md(m.text) + '</div></details>';
  } else if (m.kind === 'paper' && !running && m.output) {
    h += paperInfoHTML(m) + paperCardHTML(m) + '<details class="out-text"><summary>Show the full text</summary><div class="md">' + md(m.text) + '</div></details>';
  } else if (!running && !m.streaming && (guessOutput(chat, m), m.output)) {
    h += outputCardHTML(m) + '<details class="out-text"><summary>Show the full text</summary><div class="md">' + md(m.text) + '</div></details>';
  } else if (m.text) h += '<div class="md">' + withCursor(md(m.text + (m.streaming ? CUR : ''), { codeCard: chat.mode === 'code' })) + '</div>';
  if (DK.enabled) h += DK.chatApprovalHTML(chat, m);
  if (m.error) h += '<div class="errbox">' + ic('alert') + '<span>' + esc(m.error) + '</span></div>';
  if (m.paused && !running && !(m.kind === 'run' && m.run)) h += pausedHTML(m);
  if (m.guard && !running) h += guardNoteHTML(m.guard);
  if (m.shot && !running) h += shotHTML(chat, m, false);
  const rate = !running && !chat.readOnly && mineChat(chat) && canRate(m);
  if (!running && m.text) h += '<div class="msg-actions"><button class="mini ghost" data-act="copy-msg" data-id="' + m.id + '">' + ic('copy') + ' Copy</button>' +
    (m.output ? '' : '<button class="mini ghost only-narrow" data-act="open-ws">' + ic(chat.mode === 'code' ? 'eye' : 'panelR') + (chat.mode === 'code' ? ' Open preview' : ' Open workspace') + '</button>') +
    (rate ? rateHTML(m) : '') + '</div>';
  if (rate && m.text && m.feedback && m.feedback.r === 'down') h += rateWhyHTML(m);
  return h + '</div>';
}
function pausedHTML(m) {
  if (m.paused.code === 'integrity') return integrityStopHTML(m);
  if (m.paused.code === 'guardrail') return guardStopHTML(m.paused.message, m.paused.partial ? 'The answer so far is kept.' : 'Nothing was sent to the AI.');
  const p = m.paused, title = PAUSE_TITLES[p.code] || 'stopped';
  const when = p.resets_at ? resetText(p.resets_at) : '';
  const tip = p.code === 'quota_exceeded' || p.code === 'rate_limited'
    ? 'Switch to another model at the top, then press Continue. '
    : p.code === 'auth_failed' ? 'Check the key in Models and keys, or switch model, then press Continue. ' : '';
  return '<div class="paused"><div class="p-head">' + ic('alert') + '<b>Paused · ' + esc(title) + '</b></div>' +
    '<div class="p-msg">' + esc(p.message) + (when ? ' ' + esc(when) : '') + '</div>' +
    '<div class="p-tip">' + esc(tip) + (p.partial ? 'The answer so far is kept and will be continued.' : 'Nothing was lost.') + '</div>' +
    '<div class="p-actions"><button class="mini primary" data-act="resume" data-id="' + m.id + '">' + ic('play') + ' Continue</button>' +
    '<button class="mini" data-act="switch-model">Switch model</button>' +
    (p.code === 'auth_failed' || p.code === 'model_not_found' ? '<button class="mini" data-act="open-settings">' + ic('key') + ' Models and keys</button>' : '') +
    '</div></div>';
}
// Thumbs up or down on a finished answer. The server keeps only the rating, a short reason, the model and
// the mode, for the admin's Feedback page: never the question or the answer.
const RATE_WHY = [['wrong', 'Wrong or made up'], ['short', 'Too short'], ['format', 'Ignored the format'], ['slow', 'Too slow']];
function canRate(m) {
  if (!m.live || m.paused || m.error || m.streaming || !hooks.api || !hooks.api.rateAnswer || hooks.user.local) return false;
  return m.kind !== 'run' || !!(m.run && m.run.status === 'done');
}
function rateHTML(m) {
  const f = m.feedback || {};
  const b = (r, icon, label) => '<button class="mini ghost rate-btn' + (f.r === r ? ' on ' + r : '') + '" data-act="rate" data-id="' + m.id + '" data-r="' + r + '" aria-pressed="' + (f.r === r) + '" title="' + label + '" aria-label="' + label + '">' + ic(icon) + '</button>';
  return '<span class="rate" role="group" aria-label="Rate this answer">' + b('up', 'thumbUp', 'Good answer') + b('down', 'thumbDown', 'Bad answer') + '</span>';
}
function rateWhyHTML(m) {
  const why = m.feedback.why;
  return '<div class="rate-why" role="group" aria-label="What went wrong?"><span>' + (why ? 'Thanks. This helps pick better models.' : 'What went wrong?') + '</span>' +
    RATE_WHY.map(([k, label]) => '<button class="rw-chip' + (why === k ? ' on' : '') + '" data-act="rate-why" data-id="' + m.id + '" data-why="' + k + '" aria-pressed="' + (why === k) + '">' + label + '</button>').join('') + '</div>';
}
let rateQueue = Promise.resolve();
function sendRating(m) {
  const f = m.feedback, id = String(m.model || '');
  const source = id === 'forge:mock' ? 'mock' : id.startsWith('key:') ? 'byok' : id.startsWith('local') ? 'local' : 'platform';
  const body = f ? { rating: f.r, reason: f.r === 'down' ? f.why || null : null, source: source,
    model: String(m.modelLabel || getModel(m.model).name || '').slice(0, 200) } : null;
  const go = () => hooks.api.rateAnswer(m.id, body);
  // One at a time, in click order. A new answer may not be on the server yet: save the chat, then try again.
  rateQueue = rateQueue.then(() => go().catch(e => {
    if (e && e.status === 404 && hooks.flush) return hooks.flush().then(ok => (ok ? go() : null));
    throw e;
  })).catch(() => { /* offline: the rating stays on the answer in the chat */ });
}
function rateAnswer(chat, id, r) {
  const m = chat.messages.find(x => x.id === id); if (!m || !canRate(m)) return;
  m.feedback = m.feedback && m.feedback.r === r ? null : { r: r };
  if (!m.feedback) delete m.feedback;
  renderMsg(chat, m); scheduleSave(); sendRating(m);
  if (r === 'up' && m.feedback) toast('Thanks for the feedback');
}
function rateWhy(chat, id, why) {
  const m = chat.messages.find(x => x.id === id); if (!m || !m.feedback || m.feedback.r !== 'down') return;
  m.feedback = m.feedback.why === why ? { r: 'down' } : { r: 'down', why: why };
  renderMsg(chat, m); scheduleSave(); sendRating(m);
}
function renderMessages() {
  const chat = cur(), box = $('#messages');
  box.innerHTML = chat.messages.length ? chat.messages.map(m => msgHTML(chat, m)).join('') : chat.mode === 'code' && chat.ws.order.length && !chat.readOnly ? haveHTML(chat) : emptyHTML(chatKind(chat));
  box.scrollTop = box.scrollHeight;
}
const pendingMsgs = new Map();
let msgRaf = false;
function renderMsg(chat, m) {
  if (AG.open) agentsSoon();
  if (!isCur(chat)) return;
  pendingMsgs.set(m.id, [chat, m]);
  if (msgRaf) return;
  msgRaf = true;
  requestAnimationFrame(() => {
    msgRaf = false;
    const box = $('#messages');
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    pendingMsgs.forEach(([c, mm]) => {
      if (!isCur(c)) return;
      const el = document.getElementById('m-' + mm.id), typing = el && el.querySelector('#rcNoteText');
      const keep = typing && { v: typing.value, f: document.activeElement === typing, a: typing.selectionStart, b: typing.selectionEnd };
      if (el) el.outerHTML = msgHTML(c, mm);
      else { if ($('.empty', box)) box.innerHTML = ''; box.insertAdjacentHTML('beforeend', msgHTML(c, mm)); }
      const again = keep && document.getElementById('rcNoteText');
      if (again) { again.value = keep.v; if (keep.f) { again.focus(); again.setSelectionRange(keep.a, keep.b); } }
    });
    pendingMsgs.clear();
    if (near) box.scrollTop = box.scrollHeight;
  });
}

// ---------------------------------------------------------------- rendering: workspace
const TABS = {
  code: [['editor', 'Code', 'code'], ['preview', 'Preview', 'eye'], ['run', 'Run', 'terminal']],
  agent: [['slides', 'Slides', 'slides'], ['document', 'Document', 'doc'], ['sheet', 'Sheet', 'table'], ['sources', 'Sources', 'globe']]
};
// The Sources tab shows only when web search is set up (plan section 11) or a chat has sources.
// In Agent mode only the kinds of result this chat has made show (all of them before the first one).
const tabsFor = chat => {
  if (isPaper(chat)) return [['document', 'Paper', 'doc']].concat(catalog.tex ? [['pdf', 'PDF', 'file']] : [], (chat.ws.slides || []).length ? [['slides', 'Slides', 'slides']] : [], [['sources', 'References', 'book']]);
  const ws = chat.ws, all = TABS[chat.mode].filter(t => (t[0] !== 'sources' || catalog.search || ws.sources.length) && !(chat.readOnly && t[0] === 'run'));
  if (chat.mode !== 'agent') return all;
  const has = { slides: ws.slides.length > 0, document: !!ws.doc, sheet: !!ws.sheet, sources: ws.sources.length > 0 };
  const made = all.filter(t => has[t[0]]);
  return made.some(t => t[0] !== 'sources') ? made : all;
};
function openPane() { if (window.innerWidth <= 1000) $('#content').classList.add('wsfocus'); else $('#content').classList.remove('nows'); }
function setTab(chat, tab) { chat.ws.tab = tab; if (isCur(chat)) renderWorkspace(); }
function refresh(chat, tab) { if (!isCur(chat)) return; if (chat.ws.tab === tab) renderWorkspace(); else renderTabs(); }
function renderTabs() {
  const chat = cur(), ws = chat.ws;
  const counts = { editor: allPaths(ws).length, slides: ws.slides.length, sources: ws.sources.length };
  $('#wsTabs').innerHTML = tabsFor(chat).map(([id, label, icon]) =>
    '<button class="ws-tab ' + (ws.tab === id ? 'on' : '') + '" data-act="tab" data-tab="' + id + '">' + ic(icon) + label + (counts[id] ? '<span class="cnt">' + counts[id] + '</span>' : '') + '</button>').join('') +
    '<span class="spacer"></span>' + (chat.running ? '<span class="working"><span class="spin"></span>Agent working…</span>' : '<span class="ws-title">' + (chat.mode === 'code' ? 'Project' : 'Outputs') + '</span>');
}
const emptyPane = (icon, title, text) => '<div class="ws-empty">' + ic(icon) + '<div class="h">' + title + '</div><div>' + text + '</div></div>';
function renderWorkspace() {
  const chat = cur(), ws = chat.ws;
  const shown = tabsFor(chat);
  if (!shown.some(t => t[0] === ws.tab)) ws.tab = (shown[0] || TABS[chat.mode][0])[0];
  renderTabs();
  destroyEditor();
  const body = $('#wsBody');
  body.dataset.files = ''; body.dataset.file = '';
  ({ editor: renderEditor, run: renderRun, preview: renderPreview, slides: renderSlides, document: renderDoc, sheet: renderSheet, sources: renderSources, pdf: renderPdf })[ws.tab](body, chat);
}

// The code editor (CodeMirror, loaded on first use) with a file tree. Drafts show as they stream.
let edMod = null, edLoad = null, ED = null;
function loadEditorMod() { return edMod ? Promise.resolve(edMod) : (edLoad || (edLoad = import('./engine/editor.js').then(mod => (edMod = mod)))); }
function destroyEditor() { if (ED) { try { ED.api.destroy(); } catch (e) { /* already gone */ } ED = null; } }
function treeKey(p) { const parts = p.toLowerCase().split('/'); return parts.map((x, i) => (i < parts.length - 1 ? '0' : '1') + x).join('/'); }
// Folders open and close on click (closed ones are kept per project for this visit). A folder
// with a file the agent is writing stays open, so the user sees it being written.
const closedDirs = new Map();
const closedOf = chat => closedDirs.get(chat.id) || closedDirs.set(chat.id, new Set()).get(chat.id);
// The project's own folder name, shown at the top of the file list and used for the ZIP:
// "Make a calculator that works with the keyboard" -> "calculator". A folder opened in the
// desktop app keeps its real name.
function projectName(chat) {
  const t = String(chat.title || '').replace(/^Sample · /, '').trim();
  if (DK.enabled && DK.linked(chat)) return t || 'project';
  const short = t.toLowerCase().replace(/^(?:please\s+)?(?:make|build|create|write|design|develop|code|generate)\s+(?:me\s+)?/, '').replace(/^(?:an?|the|my)\s+/, '')
    .split(/\s+(?:that|which|with|for|using|where|so|to|in|on)\s+/)[0];
  return safeName(short, 'my-app').slice(0, 32).replace(/-+$/, '') || 'my-app';
}
function treeHTML(ws, paths, closed, root) {
  const sorted = paths.slice().sort((a, b) => (treeKey(a) < treeKey(b) ? -1 : 1));
  const writing = Object.keys(ws.drafts || {});
  const isClosed = d => closed && closed.has(d) && !writing.some(w => w.startsWith(d + '/'));
  const dirRow = (d, label, depth, shut, cls) => '<button class="ft-dir' + (cls || '') + (shut ? ' shut' : '') + '" style="--d:' + depth + '" data-act="ftdir" data-d="' + esc(d) + '" aria-expanded="' + !shut + '" title="' + (shut ? 'Show' : 'Hide') + ' the files in ' + esc(label) + '">' +
    '<span class="ft-chev">' + ic('chevR') + '</span>' + ic('folder') + '<span>' + esc(label) + '</span></button>';
  // The project folder itself (key "/"), with everything inside it.
  const o = root ? 1 : 0;
  let h = '', open = [];
  if (root) {
    const shut = closed && closed.has('/') && !writing.length;
    h += dirRow('/', root, 0, shut, ' ft-root');
    if (shut) return h;
  }
  sorted.forEach(p => {
    const parts = p.split('/'), dirs = parts.slice(0, -1);
    let k = 0;
    while (k < open.length && k < dirs.length && open[k] === dirs.slice(0, k + 1).join('/')) k++;
    open = open.slice(0, k);
    for (; k < dirs.length; k++) {
      const d = dirs.slice(0, k + 1).join('/');
      if (open.some(isClosed)) break;
      open.push(d);
      h += dirRow(d, dirs[k], k + o, isClosed(d));
    }
    if (open.some(isClosed) || open.length < dirs.length) return;
    const badge = ws.drafts[p] != null ? '<span class="ft-badge live">writing</span>' : (ws.changed || []).includes(p) ? '<span class="ft-dot" title="Changed by the agent"></span>' : '';
    h += '<button class="ft-file ' + (p === ws.active ? 'on' : '') + '" style="--d:' + (dirs.length + o) + '" data-act="file" data-f="' + esc(p) + '" title="' + esc(p) + '">' + ic('file') + '<span class="ft-n">' + esc(parts[parts.length - 1]) + '</span>' + badge + '</button>';
  });
  return h;
}
const edPathHTML = ws => esc(ws.active || '') + (ws.drafts[ws.active] != null ? ' <em>· writing…</em>' : '');
function renderEditor(body, chat) {
  destroyEditor();
  const ws = chat.ws, paths = allPaths(ws);
  if (!paths.length) { body.innerHTML = emptyPane('code', 'No files yet', 'When the agent writes code, the files show up here as they are written. You can edit them too.'); return; }
  if (!paths.includes(ws.active)) ws.active = paths.find(p => /(^|\/)(App\.jsx|index\.html|main\.py)$/.test(p)) || paths[0];
  const path = ws.active, draft = ws.drafts[path] != null;
  body.dataset.files = paths.join('|'); body.dataset.file = path;
  body.innerHTML = '<div class="toolbar"><span class="ed-path" title="' + esc(path) + '">' + edPathHTML(ws) + '</span>' +
    '<select class="ft-select" data-change="file" aria-label="File">' + paths.map(p => '<option' + (p === path ? ' selected' : '') + '>' + esc(p) + '</option>').join('') + '</select>' +
    '<span class="spacer"></span>' + (chat.readOnly ? '<span class="ro-tag">' + ic('eye') + ' View only</span>' : '<button class="mini" data-act="copy-file" title="Copy this file" aria-label="Copy this file">' + ic('copy') + '</button>' +
    '<button class="mini" data-act="dl-zip" title="Download the project as a ZIP">' + ic('download') + ' ZIP</button>' +
    (mineChat(chat) ? '<button class="mini gh-mini" data-act="github" title="Push to GitHub" aria-label="Push to GitHub">' + ic('github') + '</button>' : '')) +
    '<button class="mini primary" data-act="run" title="Show it in the preview (Ctrl+Enter)">' + ic('play') + ' Run</button></div>' +
    '<div class="code-split"><nav class="ftree" id="ftree" aria-label="Files">' + treeHTML(ws, paths, closedOf(chat), projectName(chat)) + '</nav><div class="cm-host" id="cmHost"><div class="cm-loading">Loading the editor…</div></div></div>';
  const host = $('#cmHost');
  loadEditorMod().then(mod => {
    if (!host.isConnected || ED) return;
    host.innerHTML = '';
    const api = mod.createEditor(host, {
      doc: fileText(ws, path), path: path, readOnly: !!chat.running || !!chat.readOnly || lockedByOther(chat) || ws.drafts[path] != null,
      onChange: t => { if (ws.drafts[path] != null || chat.running || chat.readOnly || lockedByOther(chat)) return; ws.files[path] = t; scheduleSave(); },
      onRun: () => runPreview(chat),
      onSave: () => { saveState(); toast('Saved'); },
      ask: { icon: ic('sparkles'), can: () => chat.mode === 'code' && !chat.readOnly && ws.drafts[path] == null, onAsk: s => askAbout(chat, path, s) }
    });
    ED = { api: api, chatId: chat.id, path: path, host: host };
    if (ws.drafts[path] != null) api.setDoc(fileText(ws, path), true);
  }).catch(e => { host.innerHTML = '<div class="cm-loading">The editor could not load: ' + esc((e && e.message) || e) + '</div>'; });
}
let edPending = false;
function liveEditor(chat) {
  if (!isCur(chat) || edPending) return;
  edPending = true;
  requestAnimationFrame(() => {
    edPending = false;
    if (!isCur(chat)) return;
    const ws = chat.ws, body = $('#wsBody');
    if (ws.tab !== 'editor') { renderTabs(); return; }
    const paths = allPaths(ws);
    if (body.dataset.files !== paths.join('|') || body.dataset.file !== ws.active || !$('#cmHost')) { renderWorkspace(); return; }
    const tree = $('#ftree'); if (tree) tree.innerHTML = treeHTML(ws, paths, closedOf(chat), projectName(chat));
    const ep = $('.ed-path'); if (ep) ep.innerHTML = edPathHTML(ws);
    if (ED && ED.host.isConnected) {
      const draft = ws.drafts[ws.active] != null;
      ED.api.setDoc(fileText(ws, ws.active), draft);
      ED.api.setReadOnly(!!chat.running || !!chat.readOnly || lockedByOther(chat) || draft);
    }
  });
}
function runPreview(chat) {
  if (!findEntry(chat.ws.files)) { toast('There is no index.html to show yet'); return; }
  chat.ws.previewKey++;
  setTab(chat, 'preview'); scheduleSave();
}

// The browser preview (plan section 9.3): sandboxed, without allow-same-origin. Errors come back by postMessage.
let pvSeq = 0;
// What the app saved in the preview (its localStorage and the sample backend's data), kept on this device for
// the project so a reload keeps it; the Clear button starts it fresh. Capped, so one app can't fill the browser's storage.
const PV_STORE_MAX = 150000;
const hasPvData = ws => !!(ws.pvStore && Object.keys(ws.pvStore).some(k => ws.pvStore[k] && Object.keys(ws.pvStore[k]).length));
function keepPvData(chat, key, value) {
  const ws = chat.ws, next = Object.assign({}, ws.pvStore || {}, { [key]: value });
  let size = 0;
  try { size = JSON.stringify(next).length; } catch (e) { return; }
  if (size > PV_STORE_MAX) { if (!PV.toldBig) { PV.toldBig = true; toast('The app saved too much data to keep between reloads'); } return; }
  ws.pvStore = next;
  const b = $('#pvClear'); if (b) b.hidden = !hasPvData(ws);
  scheduleSave();
}
// The preview's packages come inline from Forge's page (engine/vendor.js); one not ready in 20 seconds is
// loaded by the page itself. The screenshot library goes in the same way when it is ready.
function previewOpts(ws) {
  return { packages: urls => inlinePackages(urls, 20000), saved: ws.pvStore || null, shotLib: inlinedPackage(SHOT_LIB) || SHOT_LIB };
}
/** Download what a project's preview needs before it is first shown (once per package in a visit). */
const pvAsked = new Set();
function prefetchPreview(ws) {
  if (!ws || !ws.files) return;
  const urls = packageUrls(ws.files).concat([SHOT_LIB]).filter(u => !pvAsked.has(u));
  urls.forEach(u => pvAsked.add(u));
  if (urls.length) prefetchPackages(urls);
}
function renderPreview(body, chat) {
  const ws = chat.ws, entry = findEntry(ws.files);
  ws.pvErrors = []; ws.pvMock = false; ws.pvWatched = false; PV.ready = false; PV.started = false; PV.building = false;
  if (!entry) {
    body.innerHTML = emptyPane('eye', 'Nothing to preview yet', ws.order.length ? 'This project has no index.html, so there is no page to show here.' + (chat.readOnly ? '' : ' The Run tab shows how to run it on your computer.') : 'Ask the agent to build an app and its frontend runs here.');
    return;
  }
  body.innerHTML = '<div class="browser"><div class="addr">' +
    '<button class="icon-btn sm" data-act="pv-refresh" title="Reload" aria-label="Reload">' + ic('refresh') + '</button>' +
    '<div class="url">' + ic('lock') + '<span>' + esc(entry) + '</span><span class="pv-kind" id="pvKind"></span></div>' +
    '<button class="icon-btn sm ' + (ws.device !== 'mobile' ? 'on' : '') + '" data-act="pv-device" data-d="desktop" title="Desktop view" aria-label="Desktop view">' + ic('monitor') + '</button>' +
    '<button class="icon-btn sm ' + (ws.device === 'mobile' ? 'on' : '') + '" data-act="pv-device" data-d="mobile" title="Phone view" aria-label="Phone view">' + ic('phone') + '</button>' +
    '<button class="icon-btn sm" data-act="pv-comment" title="Comment on the page: take a screenshot and pin what to change" aria-label="Comment on the page">' + ic('note') + '</button>' +
    '<button class="icon-btn sm" data-act="pv-open" title="Open in a new tab" aria-label="Open in a new tab">' + ic('external') + '</button>' +
    '<button class="icon-btn sm" data-act="pv-clear" id="pvClear" title="Clear the data the app saved here, so it starts fresh" aria-label="Clear the app\'s saved data"' + (hasPvData(ws) ? '' : ' hidden') + '>' + ic('trash') + '</button>' +
    '<button class="icon-btn sm" data-act="dl-zip" title="Download the project as a ZIP" aria-label="Download ZIP">' + ic('download') + '</button></div>' +
    '<div class="frame-wrap ' + (ws.device === 'mobile' ? 'mobile' : '') + '" id="frameWrap"><iframe id="pv" title="App preview" sandbox="allow-scripts allow-forms allow-modals allow-popups"></iframe></div>' +
    '<div class="pv-bar" id="pvBar" hidden></div></div>';
  // Not a white frame while the page is built. The first React preview downloads React once (engine/vendor.js).
  const pkgs = packageUrls(ws.files), fresh = pkgs.some(u => !inlinedPackage(u));
  $('#pv').srcdoc = fresh ? loadingPage('Getting React ready for the preview. This happens once, then previews start at once.') : LOADING_PAGE;
  const seq = ++pvSeq;
  PV.building = true;
  bundlePreview(ws.files, previewOpts(ws)).catch(e => ({ kind: 'error', html: loadingPage('The preview could not be built: ' + ((e && e.message) || e)) })).then(r => {
    const old = $('#pv');
    if (seq !== pvSeq) return;
    PV.building = false; PV.bundled = r.kind === 'bundled';
    if (!old) return;
    const k = $('#pvKind');
    if (k) k.textContent = r.kind === 'bundled' ? '· compiled in your browser' : r.backend ? '· frontend only' : '';
    // The page goes into a fresh frame, written once: a second srcdoc in the same frame can leave
    // Chrome painting the preview white although the app is running in it.
    const f = old.cloneNode(false);
    f.removeAttribute('srcdoc');
    f.srcdoc = r.html;
    old.replaceWith(f);
  });
}
function onPreviewMessage(e) {
  const d = e.data, f = $('#pv');
  if (!d || d.forgePreview !== 1) return;
  for (const [id, b] of BGPV) if (e.source === b.frame.contentWindow) { onBgMessage(id, b, d); return; }
  if (!f || e.source !== f.contentWindow) return;
  const chat = cur(), ws = chat.ws;
  if (d.type === 'ready') { PV.ready = true; return; }
  if (d.type === 'started') { PV.started = true; return; }
  if (d.type === 'watched') { ws.pvWatched = true; return; }
  // The app drew after the watcher took it for blank (a slow start): that error was wrong.
  if (d.type === 'recovered') { PV.started = true; ws.pvErrors = ws.pvErrors.filter(x => !/^The page is blank/.test(x.text)); updatePvBar(chat); return; }
  // What the tester's checks add to the app is not kept: the next reload starts from the person's own data.
  if ((d.type === 'store' || d.type === 'mockdb') && PV.testing) return;
  if (d.type === 'store') { if (d.area === 'local' || d.area === 'session') keepPvData(chat, d.area, d.data && typeof d.data === 'object' ? d.data : {}); return; }
  if (d.type === 'mockdb') { if (d.db && typeof d.db === 'object') keepPvData(chat, 'mock', { db: d.db, seq: +d.seq || 1 }); return; }
  if (d.type === 'shot') return;   // takeShot() listens for its own answer
  if (d.type === 'audit') { ws.pvAudit = Array.isArray(d.issues) ? d.issues.slice(0, 12).map(x => String(x).slice(0, 500)) : []; return; }
  if (d.type === 'mock') { ws.pvMock = true; updatePvBar(chat); return; }
  const item = previewItem(d, ws.pvErrors);
  if (!item) return;
  ws.pvErrors.push(item);
  if (ws.pvErrors.length > 60) ws.pvErrors.shift();
  updatePvBar(chat);
}
/** An error or a failed request the preview reported, as { kind, text }, or null. */
function previewItem(d, have) {
  let item = null;
  if (d.type === 'nodata') {
    const key = String(d.key || '').slice(0, 120), text = 'The preview has no sample answer for GET ' + String(d.path || '').slice(0, 200) + ', so the app shows an error or zeros there. Add that answer to backend/sample-data.json under the key "' + key + '" (the preview serves it as it is), or work it out in the frontend from lists the app already loads.';
    if (!have.some(x => x.text === text)) item = { kind: 'error', text: text };
  }
  if (d.type === 'error') item = { kind: 'error', text: String(d.message || 'Error').slice(0, 600) + (d.line ? ' (line ' + d.line + ')' : '') };
  else if (d.type === 'console') item = { kind: 'error', text: 'console.error: ' + String(d.message || '').slice(0, 600) };
  else if (d.type === 'request') {
    const url = String(d.url || '');
    if (isBackendRequest(url)) item = { kind: 'backend', text: url };
    else if (!/^https?:\/\/esm\.sh\//.test(url)) item = { kind: 'error', text: 'Could not load ' + url.slice(0, 300) + (d.status ? ' (HTTP ' + d.status + ')' : '') };
  }
  return item;
}

// A project's checks while it is not on screen (the Agents view runs several at once): the same page in a
// hidden frame of its own, without pop-ups or alert boxes, and nothing it saves is kept.
const BGPV = new Map();   // chat id -> { frame, ready, started, bundled, watched, audit, errors }
function checkFrame(ctx) {
  const chat = ctx.chat;
  if (ctx.pvBg) { const b = BGPV.get(chat.id); return b && b.frame.isConnected && b.frame.contentWindow ? b.frame : null; }
  const f = $('#pv');
  return isCur(chat) && chat.ws.tab === 'preview' && f && f.contentWindow ? f : null;
}
function dropBg(id) { const b = BGPV.get(id); if (b) { b.frame.remove(); BGPV.delete(id); } }
function onBgMessage(id, b, d) {
  if (d.type === 'ready') b.ready = true;
  else if (d.type === 'started') b.started = true;
  else if (d.type === 'watched') b.watched = true;
  else if (d.type === 'recovered') { b.started = true; b.errors = b.errors.filter(x => !/^The page is blank/.test(x.text)); }
  else if (d.type === 'audit') b.audit = Array.isArray(d.issues) ? d.issues.slice(0, 12).map(x => String(x).slice(0, 500)) : [];
  else if (!['store', 'mockdb', 'shot', 'mock', 'outline', 'test'].includes(d.type)) {
    const item = previewItem(d, b.errors);
    if (item && b.errors.length < 60) b.errors.push(item);
  }
}
/** Load the project in its hidden frame and wait until the page has been looked at (or for its audit). */
async function bgOpen(ctx, audit) {
  const chat = ctx.chat, ws = chat.ws;
  if (!findEntry(ws.files)) return null;
  dropBg(chat.id);
  ctx.pvBg = true;
  const b = { frame: document.createElement('iframe'), ready: false, started: false, bundled: false, watched: false, audit: null, errors: [] };
  b.frame.className = 'bg-preview';
  b.frame.title = 'Checking ' + chat.title + ' out of sight';
  b.frame.setAttribute('sandbox', 'allow-scripts allow-forms');
  b.frame.setAttribute('aria-hidden', 'true');
  b.frame.tabIndex = -1;
  BGPV.set(chat.id, b);
  const r = await bundlePreview(ws.files, previewOpts(ws)).catch(e => ({ kind: 'error', html: loadingPage('The preview could not be built: ' + ((e && e.message) || e)) }));
  if (BGPV.get(chat.id) !== b || ctx.cancelled) return null;
  b.bundled = r.kind === 'bundled';
  b.frame.srcdoc = r.html;
  document.body.appendChild(b.frame);
  const t0 = Date.now();
  let readyAt = 0;
  for (;;) {
    await ctx.wait(150);
    if (BGPV.get(chat.id) !== b) return null;
    if (audit ? b.audit : b.watched) { await ctx.wait(150); break; }
    if (b.ready && !readyAt) readyAt = Date.now();
    if (readyAt && Date.now() - readyAt > (b.bundled && !b.started ? 46000 : audit ? 12000 : 9000)) break;
    if (!readyAt && Date.now() - t0 > 30000) break;
  }
  return b;
}
async function bgErrors(ctx) {
  const b = await bgOpen(ctx, false);
  return b ? Array.from(new Set(b.errors.filter(e => e.kind === 'error').map(e => e.text))).slice(0, 8) : null;
}
function updatePvBar(chat) {
  const bar = $('#pvBar');
  if (!bar || !isCur(chat)) return;
  const ws = chat.ws, errs = previewErrorTexts(ws), backend = ws.pvErrors.filter(x => x.kind === 'backend');
  if (!errs.length && !backend.length && !ws.pvMock) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.innerHTML = (errs.length ? '<div class="pv-row err">' + ic('alert') + '<b>' + plural(errs.length, 'error') + '</b><span class="pv-first" title="' + esc(errs[0]) + '">' + esc(errs[0].split('\n')[0]) + '</span><span class="spacer"></span>' +
      (chat.running ? '' : '<button class="mini primary" data-act="pv-fix">' + ic('wrench') + ' Fix with AI</button>') + '</div>' : '') +
    (backend.length ? '<div class="pv-row info">' + ic('globe') + '<span>The backend does not run in the browser preview, so ' + plural(backend.length, 'call') + ' to it failed here. That is expected: run the app on your computer to try ' + (backend.length === 1 ? 'it' : 'them') + '.</span><button class="mini ghost" data-act="open-tab" data-tab="run">How to run</button></div>'
      : ws.pvMock ? '<div class="pv-row info">' + ic('globe') + '<span>Sample data: the backend does not run in the browser preview, so Forge answers its calls with data kept in this tab. Run the app on your computer to use the real database.</span><button class="mini ghost" data-act="open-tab" data-tab="run">How to run</button></div>' : '');
}
// Open in a new tab: a wrapper page on this site holds the app in a sandboxed iframe (never a blob URL).
function openPreviewTab(chat) {
  if (!findEntry(chat.ws.files)) { toast('There is no index.html to show yet'); return; }
  const w = window.open('/preview.html', '_blank');
  if (!w) { toast('Your browser blocked the new tab'); return; }
  let ready = false, html = null;
  const finish = () => { window.removeEventListener('message', onMsg); clearTimeout(timer); };
  const deliver = () => { if (ready && html != null) { w.postMessage({ forgePreviewHtml: html, title: chat.title }, location.origin); finish(); } };
  const onMsg = e => { if (e.source === w && e.origin === location.origin && e.data && e.data.forgeWrapperReady) { ready = true; deliver(); } };
  const timer = setTimeout(finish, 20000);
  window.addEventListener('message', onMsg);
  bundlePreview(chat.ws.files, previewOpts(chat.ws)).then(r => { html = r.html; deliver(); }, () => finish());
}

// The Run tab: how to run the project on a computer, the checks, and a box to paste an error.
let runGuide = [];
function readmeCommands(readme) {
  const out = [], re = /^#{2,4}[ \t]+(.+)\n+(?:[^\n#`][^\n]*\n+)*?```[^\n]*\n([\s\S]*?)```/gm;
  let m;
  while ((m = re.exec(readme)) && out.length < 4) out.push({ title: m[1].trim(), code: m[2].replace(/\n+$/, '') });
  return out;
}
function renderRun(body, chat) {
  const ws = chat.ws;
  if (!ws.order.length) { body.innerHTML = emptyPane('terminal', 'Nothing to run yet', 'When the agent has built a project, this tab shows how to run it on your computer.'); return; }
  runGuide = readmeCommands(ws.files['README.md'] || '');
  const tpl = ws.template && TEMPLATE_NAMES[ws.template], backend = hasBackend(ws.files), checks = ws.checks;
  const tag = tpl ? '<span class="rp-tag">' + ic('layers') + esc(tpl) + '</span>' : '';
  // In the desktop app the first card runs the commands in the project folder (desktop-ui.js).
  let h = '<div class="runpane">' + (DK.enabled ? DK.runCardHTML(chat, runGuide, tag) : webRunCard(ws, tag, backend));
  h += '<section class="rp-card"><div class="rp-h"><h4>Checks</h4><button class="mini ghost" data-act="run-checks">' + ic('refresh') + ' Check again</button></div>' +
    (!checks ? '<p class="rp-muted">Not checked yet.</p>'
      : checks.problems.length ? '<ul class="rp-problems">' + checks.problems.map(p => '<li>' + ic('alert') + '<span>' + (p.file ? '<code>' + esc(p.file) + '</code> ' : '') + esc(p.message) + '</span></li>').join('') + '</ul>' +
        (chat.running ? '' : '<div class="rp-actions"><button class="mini primary" data-act="fix-checks">' + ic('wrench') + ' Fix with AI</button></div>')
      : '<p class="rp-ok">' + ic('check') + 'All checks passed: imports, packages, ports, .env.example, README commands' + (hasKit(ws.files) ? ' and CSS class names' : '') + '.</p>') + '</section>';
  h += '<section class="rp-card"><div class="rp-h"><h4>Got an error?</h4></div><p>Paste the error from your terminal or browser console. Forge finds the cause and fixes the files.</p>' +
    '<textarea id="pasteErr" class="rp-paste" rows="5" spellcheck="false" placeholder="Paste the error here" aria-label="Error to fix"></textarea>' +
    '<div class="rp-actions"><button class="mini primary" data-act="fix-pasted"' + (chat.running ? ' disabled' : '') + '>' + ic('wrench') + ' Fix it</button></div></section></div>';
  body.innerHTML = h;
}

// On the web: the download gets start.cmd and start.sh (engine/starter.js), which set the project up and run it.
// The README's own steps stay under "Or run the steps yourself".
function webRunCard(ws, tag, backend) {
  const plan = startPlan(ws.files);
  const steps = runGuide.map((g, i) => '<div class="rp-os"><div class="rp-os-h"><span>' + esc(g.title) + '</span><button class="mini ghost" data-act="copy-cmd" data-i="' + i + '">' + ic('copy') + ' Copy</button></div><pre class="rp-cmd">' + esc(g.code) + '</pre></div>').join('');
  const dl = '<div class="rp-actions"><button class="mini primary" data-act="dl-zip">' + ic('download') + ' Download ZIP</button></div>';
  if (!plan) return '<section class="rp-card"><div class="rp-h"><h4>Run it on your computer</h4>' + tag + '</div>' +
    '<p>' + (backend ? 'The Preview tab shows the frontend only. To run the whole app with its backend and database, download the project and run these commands in a terminal, in the project folder.' : 'Download the project, then follow these steps.') + '</p>' + dl +
    (steps || '<p class="rp-muted">' + (findEntry(ws.files) && !backend ? 'Open index.html in your browser. Nothing to install.' : 'See README.md for how to run it.') + '</p>') +
    '<p class="rp-muted">' + ic('monitor') + 'In the Forge desktop app, Forge runs these commands for you.</p></section>';
  runGuide = runGuide.concat({ title: 'Mac or Linux', code: 'sh start.sh' });
  const sh = runGuide.length - 1;
  return '<section class="rp-card"><div class="rp-h"><h4>Run it on your computer</h4>' + tag + '</div>' +
    '<p>' + (backend ? 'The Preview tab shows the frontend only. To run the whole app with its backend and database, use the start file in the download. '
      : 'The download has a start file. ') + 'It sets up what the app needs the first time, then runs the app and opens it in your browser.</p>' +
    '<ol class="rp-steps"><li><b>Download the project</b> and unzip it.' + dl + '</li>' +
    '<li><b>Windows:</b> double-click <code>start.cmd</code> in the folder. If Windows warns that the file came from the internet, choose <i>More info</i>, then <i>Run anyway</i>.</li>' +
    '<li><b>Mac or Linux:</b> open a terminal in the folder and run:<div class="rp-os"><div class="rp-os-h"><span></span><button class="mini ghost" data-act="copy-cmd" data-i="' + sh + '">' + ic('copy') + ' Copy</button></div><pre class="rp-cmd">sh start.sh</pre></div></li></ol>' +
    '<p class="rp-muted">' + ic('box') + (startNeeds(plan) ? 'You need ' + esc(startNeeds(plan)) + '. If something is missing, the start file says what to install and where to get it.'
      : 'Nothing to install. If Python is on the computer, the start file serves the page with it; if not, it opens the page directly.') + '</p>' +
    (steps ? '<details class="rp-more"><summary>Or run the steps yourself</summary>' + steps + '</details>' : '') +
    '<p class="rp-muted">' + ic('monitor') + 'In the Forge desktop app, Forge runs the app for you.</p></section>';
}

function renderSlides(body, chat) {
  const ws = chat.ws;
  if (!ws.slides.length) { body.innerHTML = emptyPane('slides', 'No slides yet', 'Ask for a deck, for example "Make a pitch deck on the EV market in India".'); return; }
  const n = ws.slides.length, i = Math.min(Math.max(ws.slideIdx, 0), n - 1);
  ws.slideIdx = i;
  body.innerHTML = '<div class="toolbar"><span class="tb-title">' + esc(ws.slidesTitle || 'Slides') + '</span><span class="spacer"></span>' +
    '<button class="mini" data-act="present">' + ic('max') + ' Present</button><button class="mini" data-act="dl-pptx">' + ic('download') + ' PowerPoint</button><button class="mini" data-act="pdf-slides">' + ic('download') + ' PDF</button><button class="mini ghost" data-act="dl-slides" title="Download as a web page">HTML</button></div>' +
    '<div class="slides-view"><div class="stage">' + slideHTML(ws.slides[i], i, n) + '</div>' +
    '<div class="slide-nav"><button class="icon-btn" data-act="slide-prev" aria-label="Previous slide">' + ic('chevL') + '</button><span>' + (i + 1) + ' / ' + n + '</span><button class="icon-btn" data-act="slide-next" aria-label="Next slide">' + ic('chevR') + '</button></div>' +
    '<div class="thumbs">' + ws.slides.map((s, k) => '<div class="thumb ' + (k === i ? 'on' : '') + '" data-act="slide" data-i="' + k + '" title="Slide ' + (k + 1) + '">' + slideHTML(s, k, n) + '</div>').join('') + '</div></div>';
  const on = $('.thumb.on', body); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function docTitle(doc) { const m = /^#\s+(.+)$/m.exec(doc || ''); return m ? m[1].replace(/\*\*/g, '') : 'Document'; }
function renderDoc(body, chat) {
  const ws = chat.ws;
  if (!ws.doc) { body.innerHTML = emptyPane('doc', 'No document yet', 'Ask for a report, a brief or any write-up and it appears here.'); return; }
  // In Paper mode the PDF is the venue's own (the PDF tab); elsewhere the browser's print window makes one.
  // A check report or a poster's text shown here (ws.docOther) isn't the paper, so its PDF is the print window's.
  const pm = isPaper(chat) && catalog.tex && !ws.docWriting && !ws.docOther ? pdfMsg(chat) : null;
  body.innerHTML = '<div class="toolbar"><span class="tb-title">' + esc(docTitle(ws.doc)) + '</span><span class="spacer"></span>' +
    '<button class="mini" data-act="copy-doc">' + ic('copy') + ' Copy</button><button class="mini" data-act="dl-md">' + ic('download') + ' Markdown</button><button class="mini" data-act="dl-doc">' + ic('download') + ' Word</button>' +
    (pm ? '<button class="mini" data-act="paper-pdf-view" data-id="' + pm.id + '">' + ic('eye') + ' PDF</button>' : '<button class="mini" data-act="pdf-doc">' + ic('download') + ' PDF</button>') + '</div>' +
    '<div class="doc-view" id="docView"><article class="paper docpage">' + withCursor(docPageHTML(ws.doc + (ws.docWriting ? CUR : ''))) + '</article></div>';
  if (ws.docWriting) { const v = $('#docView'); v.scrollTop = v.scrollHeight; }
}

const FORMULAS = {
  left: r => numOr0(r[1]) - numOr0(r[2]),
  status: r => numOr0(r[2]) > numOr0(r[1]) ? 'Over budget' : 'On track'
};
const calcVal = (sh, r, c) => { const f = FORMULAS[sh.cols[c].f]; return f ? f(sh.rows[r]) : ''; };
function fmtCell(v, col) {
  if (typeof v !== 'number') return String(v);
  const s = Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const sym = (col && col.sym) || '$';
  return col && col.fmt === 'money' ? (v < 0 ? '-' : '') + sym + s : (v < 0 ? '-' : '') + s;
}
function renderSheet(body, chat) {
  const sh = chat.ws.sheet;
  if (!sh) { body.innerHTML = emptyPane('table', 'No spreadsheet yet', 'Ask for a budget, a tracker or any table and you can edit it here.'); return; }
  const letters = i => String.fromCharCode(65 + i);
  let h = '<div class="toolbar"><span class="tb-title">' + esc(sh.title) + '</span><span class="spacer"></span>' +
    '<button class="mini" data-act="add-row">' + ic('plus') + ' Add row</button><button class="mini" data-act="g-sheet-ws">' + ic('table') + ' Google Sheets</button>' +
    (sh.google ? '<a class="mini ghost" href="' + esc(sh.google) + '" target="_blank" rel="noopener">' + ic('external') + ' Open in Google</a>' : '') +
    '<button class="mini" data-act="dl-xlsx">' + ic('download') + ' Excel</button><button class="mini ghost" data-act="dl-csv">CSV</button></div>' +
    '<div class="sheet-view"><div class="sheet-wrap"><table class="sheet"><thead><tr><th class="rowh"></th>' +
    sh.cols.map((c, ci) => '<th>' + letters(ci) + ' · ' + esc(c.name) + '</th>').join('') + '</tr></thead><tbody>';
  sh.rows.forEach((row, r) => {
    h += '<tr><td class="rowh">' + (r + 2) + '</td>' + sh.cols.map((c, ci) => c.type === 'calc'
      ? '<td class="calc" data-calc="' + r + ',' + ci + '"></td>'
      : '<td class="' + (c.type === 'num' ? 'num' : '') + '"><input data-cell="' + r + ',' + ci + '"' + (chat.readOnly ? ' readonly' : '') + ' value="' + esc(row[ci] == null ? '' : row[ci]) + '" aria-label="' + esc(c.name) + ' row ' + (r + 2) + '"></td>').join('') + '</tr>';
  });
  h += '<tr class="total"><td class="rowh">Σ</td>' + sh.cols.map((c, ci) => ci === 0 ? '<td>Total</td>' : (c.type === 'num' || c.fmt === 'money') ? '<td class="calc" data-total="' + ci + '"></td>' : '<td></td>').join('') + '</tr>';
  h += '</tbody></table></div>' + (sh.chart ? '<div class="chart-card" id="sheetChart"></div>' : '') + '</div>';
  body.innerHTML = h;
  updateSheet(chat);
}
function updateSheet(chat) {
  const sh = chat.ws.sheet; if (!sh) return;
  $$('#wsBody [data-calc]').forEach(td => {
    const rc = td.dataset.calc.split(',').map(Number), col = sh.cols[rc[1]], v = calcVal(sh, rc[0], rc[1]);
    td.textContent = fmtCell(v, col);
    td.classList.toggle('neg', (col.f === 'left' && v < 0) || v === 'Over budget');
    td.classList.toggle('pos', (col.f === 'left' && v >= 0) || v === 'On track');
  });
  $$('#wsBody [data-total]').forEach(td => {
    const c = +td.dataset.total, col = sh.cols[c];
    let sum = 0;
    sh.rows.forEach((row, r) => { const v = col.type === 'calc' ? calcVal(sh, r, c) : numOr0(row[c]); if (typeof v === 'number') sum += v; });
    td.textContent = fmtCell(sum, col);
    td.classList.toggle('neg', col.f === 'left' && sum < 0);
  });
  const ch = $('#sheetChart'); if (ch) ch.innerHTML = sheetChart(sh);
}
function sheetChart(sh) {
  const ch = sh.chart; if (!ch || ch.value == null || !sh.cols[ch.value]) return '';
  const hasRef = ch.ref != null && sh.cols[ch.ref];
  const rows = sh.rows.map(r => ({ label: String(r[ch.label] == null ? '' : r[ch.label]), v: numOr0(r[ch.value]), ref: hasRef ? numOr0(r[ch.ref]) : null }));
  const max = Math.max.apply(null, [1].concat(rows.map(r => Math.max(r.v, r.ref || 0))));
  const vcol = sh.cols[ch.value];
  return '<div class="chart-title">' + esc(vcol.name) + (hasRef ? ' compared with ' + esc(sh.cols[ch.ref].name) : '') + '</div>' +
    rows.map(r => '<div class="hbar"><span class="hl" title="' + esc(r.label) + '">' + esc(r.label || '—') + '</span><div class="track"><div class="fill ' + (hasRef && r.v > r.ref ? 'over' : '') + '" style="width:' + (Math.max(0, r.v) / max * 100).toFixed(1) + '%"></div>' +
      (hasRef ? '<div class="budgetline" style="left:calc(' + (r.ref / max * 100).toFixed(1) + '% - 1px)"></div>' : '') + '</div><span class="hv">' + fmtCell(r.v, vcol) + '</span></div>').join('') +
    (hasRef ? '<div class="legend"><span><i class="lg-fill"></i>' + esc(vcol.name) + '</span><span><i class="lg-line"></i>' + esc(sh.cols[ch.ref].name) + '</span><span><i class="lg-over"></i>Over budget</span></div>' : '');
}
// For the .xlsx download: calculated columns become real Excel formulas.
// The sheet with its worked-out columns as formulas; `first` is the row of the first data row (Excel: below a
// title block; Google Sheets: 2, under the header).
function sheetForExport(sh, first) {
  const formula = (c, r) => (c.f === 'left' ? 'B' + r + '-C' + r : c.f === 'status' ? 'IF(C' + r + '>B' + r + ',"Over budget","On track")' : null);
  return { title: sh.title, cols: sh.cols, chart: sh.chart,
    rows: sh.rows.map((row, r) => sh.cols.map((c, ci) => (c.type === 'calc' ? { v: calcVal(sh, r, ci), f: formula(c, r + (first || XLSX_FIRST_ROW)) } : row[ci]))) };
}
function sheetCSV(sh) {
  const q = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [sh.cols.map(c => q(c.name)).join(',')];
  sh.rows.forEach((row, r) => lines.push(sh.cols.map((c, ci) => q(c.type === 'calc' ? calcVal(sh, r, ci) : row[ci])).join(',')));
  return lines.join('\n');
}
function renderSources(body, chat) {
  const ws = chat.ws;
  if (isPaper(chat)) { renderReferences(body, chat); return; }
  if (!ws.sources.length) { body.innerHTML = emptyPane('globe', 'No sources yet', catalog.search ? 'When the agent searches the web, the pages it used are listed here.' : 'Web search is not set up on this server.'); return; }
  const sample = !ws.sources.some(x => x.u);
  body.innerHTML = '<div class="toolbar"><span class="tb-title">' + plural(ws.sources.length, 'source') + '</span><span class="spacer"></span><span class="ws-title">' + (sample ? 'Sample sources' : 'From the web search for the last answer') + '</span></div>' +
    '<div class="src-list">' + ws.sources.map((x, i) => '<div class="src"><div class="fav">' + (i + 1) + '</div><div><div class="st">' + (x.u ? '<a href="' + esc(x.u) + '" target="_blank" rel="noopener noreferrer">' + esc(x.t) + '</a>' : esc(x.t)) + '</div><div class="sd">' + esc(x.d) + '</div><div class="ss">' + esc(x.s) + '</div></div></div>').join('') + '</div>';
}

// ---------------------------------------------------------------- actions
function toast(t, ms) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), ms || 1800); }
function download(name, content, type) {
  const blob = new Blob([content], { type: type || 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  toast('Downloaded ' + name);
}
function exportFile(fn, name) {
  toast('Preparing ' + name + '…');
  fn().then(() => toast('Downloaded ' + name)).catch(e => { if (typeof console !== 'undefined') console.error(e); toast('Could not make ' + name + ': ' + ((e && e.message) || e)); });
}
function downloadProject(chat) {
  const ws = chat.ws;
  if (!ws.order.length) { toast('No files yet'); return; }
  const name = projectName(chat);
  // The ZIP gets start.cmd and start.sh: one command that sets the project up and runs it.
  const z = withStarter(ws.files, name);
  exportFile(() => downloadZip(z.files, name, z.exec), name + '.zip');
}
function copyText(t) {
  const done = () => toast('Copied');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => fallbackCopy(t, done));
  else fallbackCopy(t, done);
}
function fallbackCopy(t, done) {
  const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { toast('Copy failed'); }
  ta.remove();
}
function switchChat(id) { seen(id); if (AG.open) closeAgents(); if (S.cur === id) return; S.cur = id; renderAll(); scheduleSave(); if (isTeamChat(cur())) liveTick(); }
function newChat(mode) {
  const c = cur();
  if (c && !c.messages.length && !c.running) { if (mode && chatKind(c) !== mode) { c.mode = modeOf(mode); c.ws = newWS(mode); } renderAll(); $('#input').focus(); return; }
  const n = createChat(mode || (c ? chatKind(c) : 'agent'));
  S.cur = n.id; renderAll(); scheduleSave(); $('#input').focus();
}
function deleteChat(id) {
  const i = S.chats.findIndex(c => c.id === id); if (i < 0) return;
  const c = S.chats[i];
  if (c.running) c.running.cancel();
  S.chats.splice(i, 1);
  // Deleting the one on screen opens the next one of the same kind (or a new one), so you stay in Agent, Paper or Code.
  if (S.cur === id) { const k = chatKind(c), next = S.chats.find(x => chatKind(x) === k && mineChat(x)) || createChat(k); S.cur = next.id; }
  renderAll(); scheduleSave(); toast(chatKind(c) === 'code' ? 'Project deleted' : isPaper(c) ? 'Paper deleted' : 'Chat deleted');
}
// Switching mode goes to an empty chat of that mode if there is one (and drops the empty one you
// leave), so going back and forth doesn't pile up empty chats.
const isBlank = x => !x.messages.length && !x.running && !(x.ws && x.ws.order && x.ws.order.length);
function setMode(mode) {
  const c = cur();
  if (chatKind(c) === mode) return;
  const target = S.chats.find(x => x !== c && chatKind(x) === mode && isBlank(x));
  if (target) {
    if (isBlank(c)) S.chats.splice(S.chats.indexOf(c), 1);
    S.cur = target.id; renderAll(); scheduleSave(); return;
  }
  if (isBlank(c)) { c.mode = modeOf(mode); c.ws = newWS(mode); renderAll(); scheduleSave(); return; }
  newChat(mode);
  toast('Started a new ' + (mode === 'code' ? 'project in Code' : mode === 'paper' ? 'paper in Paper' : 'chat in Agent') + ' mode');
}
function applyTheme(t) {
  S.theme = t;
  document.documentElement.setAttribute('data-theme', t);
  $('#themeBtn').innerHTML = ic(t === 'dark' ? 'sun' : 'moon');
  $('#sideTheme').innerHTML = ic(t === 'dark' ? 'sun' : 'moon') + (t === 'dark' ? 'Light mode' : 'Dark mode');
  writeJSON('forge.theme', t);
}
function toggleWorkspace() {
  const c = $('#content');
  if (window.innerWidth <= 1000) c.classList.toggle('wsfocus'); else c.classList.toggle('nows');
}
// ---------------------------------------------------------------- Models and keys dialog
const keyForm = { provider: 'openai', busy: false, tab: 'cloud' };
let savedValues = {};   // provider id -> non-secret saved fields (never keys)
async function loadSavedValues() {
  try {
    const rows = await hooks.api.listKeys();
    savedValues = {};
    rows.forEach(r => { savedValues[r.provider] = r.values || {}; });
    if ($('#settingsModal').classList.contains('open')) fillSavedValues();
  } catch (e) { /* offline */ }
}
function fillSavedValues() {
  const vals = savedValues[keyForm.provider] || {};
  $$('#keysBody [data-field]').forEach(inp => { if (inp.type !== 'password' && !inp.value && vals[inp.dataset.field]) inp.value = vals[inp.dataset.field]; });
}
function keysTabFor() { const m = S.modelId || ''; return m.indexOf('key:') === 0 || m.indexOf('pc:') === 0 ? 'keys' : m === 'local' || m === 'local:server' ? 'local' : 'cloud'; }
function openSettings(tab) {
  keyForm.tab = tab || keysTabFor();
  $('#settingsModal').classList.add('open');
  renderKeys();
  loadCatalog().then(loadSavedValues);
}
function closeSettings() { $('#settingsModal').classList.remove('open'); }
function fieldHTML(f) {
  const id = 'kf-' + f.name;
  return '<div class="field"><label for="' + id + '">' + esc(f.label) + (f.required ? '' : ' <span class="opt">optional</span>') + '</label>' +
    '<div class="row"><input type="' + (f.secret ? 'password' : 'text') + '" id="' + id + '" data-field="' + esc(f.name) + '" placeholder="' + esc(f.placeholder || '') + '" autocomplete="off" spellcheck="false">' +
    (f.secret ? '<button class="btn" data-act="show-key" data-for="' + id + '">Show</button>' : '') + '</div></div>';
}
function renderKeys() {
  const pl = catalog.platform, saved = catalog.providers.filter(p => p.saved), q = pl.quota;
  const provs = keyProviders(), nSaved = saved.length + (DK.enabled ? DK.pcCount() : 0);
  if (!providerInfo(keyForm.provider) && provs.length) keyForm.provider = provs[0].id;
  const tab = keyForm.tab || 'cloud';
  const tabs = [
    ['cloud', 'cloud', 'Forge Cloud', catalog.loaded && !pl.available ? 'Not set up yet' : (q ? (q.left == null ? 'No daily limit' : q.left + ' of ' + q.limit + ' left today') : 'Free every day')],
    ['keys', 'key', 'My keys', !allowKeys() && !DK.enabled ? 'Turned off here' : nSaved ? nSaved + ' saved' : 'Your own account'],
    ['local', 'monitor', 'Local', !allowLocal() ? 'Turned off here' : 'Ollama · ' + settings.ollamaModel]
  ];
  tabs.push(['tools', 'wrench', 'Tools', catalog.noAccount || !(hooks.api && hooks.api.mcpServers) ? 'Needs an account' : catalog.allow_mcp === false ? 'Turned off here'
    : MCP.servers.length ? plural(MCP.servers.length, 'server') + ' connected' : 'Online MCP servers']);
  if (hooks.changePassword && !catalog.noAccount) tabs.push(['account', 'lock', 'Account', hooks.user.email]);
  const nav = '<nav class="kd-nav" role="tablist" aria-label="Where the AI runs">' + tabs.map(([id, icon, name, sub]) =>
    '<button class="kd-tab' + (tab === id ? ' on' : '') + '" role="tab" aria-selected="' + (tab === id) + '" data-act="keys-tab" data-tab="' + id + '">' +
    '<span class="kd-ic">' + ic(icon) + '</span><span><b>' + name + '</b><small>' + esc(sub) + '</small></span></button>').join('') +
    '<div class="kd-note">' + ic('shield') + '<span>' + (DK.enabled ? 'Keys stay on this PC in Windows Credential Manager' + (provs.length && provs[0].pcOnly ? '' : ', or encrypted on the Forge server') + '. Forge never shows them again.'
      : 'Keys are encrypted on the Forge server and never sent back to your browser.') + '</span></div></nav>';
  const off = name => '<div><h4>' + name + '</h4></div><div class="kd-warn">The admin of this Forge server turned this off. Use Forge Cloud instead.</div>';
  if (tab === 'keys' && saved.length) loadKeyUsage();
  const pane = tab === 'tools' ? toolsPaneHTML() : tab === 'keys' ? (!allowKeys() && !DK.enabled ? off('My keys') : keysPaneHTML(saved)) : tab === 'local' ? (allowLocal() ? localPaneHTML() : off('Local')) : tab === 'account' ? accountPaneHTML() : cloudPaneHTML(pl);
  $('#keysBody').innerHTML = nav + '<div class="kd-pane" role="tabpanel">' + pane + '</div>';
  const more = $('#kMore');
  if (more) more.addEventListener('change', () => { if (more.value) { keyForm.provider = more.value; renderKeys(); } });
  fillSavedValues();
  const pw = $('#pwForm');
  if (pw) pw.addEventListener('submit', changePassword);
  $$('[data-key-add]').forEach(inp => {
    inp.addEventListener('focus', () => loadKeyModels(inp.dataset.keyAdd));
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addKeyModel(inp); } });
    inp.addEventListener('change', () => { if (inp.value.trim()) addKeyModel(inp); });
  });
  const kq = $('#kmQ');
  if (kq) kq.addEventListener('input', () => { keyForm.kmQ = kq.value; const p = providerInfo($('#kmBox').dataset.pid); if (p) $('#kmList').innerHTML = kmListHTML(p); });
  const kb = $('#kmBox');
  if (kb) { loadKeyModels(kb.dataset.pid); const sel = $('#kmList .km-item.on'); if (sel) sel.scrollIntoView({ block: 'nearest' }); }
}
function cloudPaneHTML(pl) {
  const q = pl.quota, on = getModel().mode === 'platform';
  let h = '<div><h4>Forge Cloud</h4><p>Models run by this Forge server, free for you, with a limit for each person. It starts with the primary model your admin chose. If that one is busy or out of quota, Forge moves to the fallbacks on its own.</p></div>';
  if (catalog.loaded && !pl.available) return h + '<div class="kd-warn">Forge Cloud is not set up on this server yet. Use My keys or Local for now.</div>';
  if (q) {
    const bar = (left, limit) => '<div class="kd-bar"><i style="width:' + (limit ? Math.max(0, Math.min(100, Math.round(left / limit * 100))) : 0) + '%"></i></div>';
    h += q.left == null ? '<div class="kd-card"><div class="kd-quota"><b>No daily prompt limit</b><small>' + q.used + ' used today</small></div></div>'
      : '<div class="kd-card"><div class="kd-quota"><b>' + q.left + ' <span>of ' + q.limit + ' prompts left today</span></b>' +
        '<small>' + esc(q.resets_at ? resetText(q.resets_at) : 'Resets at midnight UTC.') + '</small></div>' + bar(q.left, q.limit) + '</div>';
    const cs = costState();
    if (cs) h += '<div class="kd-card"><div class="kd-quota"><b>' + usd(cs.used) + ' <span>of ' + usd(cs.limit) + ' used today</span></b>' +
      '<small' + (cs.level ? ' class="hint-' + cs.level + '"' : '') + '>' + esc(cs.level ? costText(cs) : 'Estimated cost. You get a warning at 80%; Forge Cloud stops at ' + Math.round(cs.stopAt * 100) + '%.') + '</small></div>' +
      bar(Math.max(0, cs.limit - cs.used), cs.limit) + '</div>';
    [[q.tokens_day, 'tokens left today'], [q.tokens_month, 'tokens left this month']].forEach(([t, label]) => {
      if (t && t.left != null) h += '<div class="kd-card"><div class="kd-quota"><b>' + fmtTok(t.left) + ' <span>of ' + fmtTok(t.limit) + ' ' + label + '</span></b></div>' + bar(t.left, t.limit) + '</div>';
    });
  }
  if (pl.notice) h += '<div class="kd-warn">' + esc(pl.notice) + '</div>';
  if (pl.models && pl.models.length) {
    h += '<div class="kd-sec">Primary model, then fallbacks</div><div class="kd-card kd-list">' + pl.models.map((m, i) =>
      '<div class="kd-row"><span class="dot" style="background:' + SOURCE_COLORS.forge + '"></span><span class="kd-n">' + esc(m.name) + '</span>' +
      '<span class="spacer"></span><code>' + esc(m.provider || '') + '</code><span class="pill' + (i ? '' : ' live') + '">' + (i ? 'Fallback ' + i : 'Primary') + '</span></div>').join('') + '</div>';
  }
  h += '<div class="row-end"><button class="btn' + (on ? '' : ' primary') + '" data-act="use-model" data-id="forge:auto"' + (on ? ' disabled' : '') + '>' +
    (on ? ic('check') + 'In use' : 'Use Forge Cloud') + '</button></div>';
  return h;
}
function accountPaneHTML() {
  return '<div><h4>Account</h4><p>Signed in as <b>' + esc(hooks.user.email) + '</b>. Changing your password signs you out on your other devices.</p></div>' +
    '<form class="kd-card kd-form" id="pwForm" novalidate>' +
    '<input type="email" autocomplete="username" value="' + esc(hooks.user.email) + '" hidden>' +
    '<div class="field"><label for="pwCur">Current password</label><div class="row"><input type="password" id="pwCur" autocomplete="current-password"></div></div>' +
    '<div class="field"><label for="pwNew">New password</label><div class="row"><input type="password" id="pwNew" autocomplete="new-password" placeholder="At least 8 characters"></div></div>' +
    '<div class="field"><label for="pwNew2">New password again</label><div class="row"><input type="password" id="pwNew2" autocomplete="new-password"></div></div>' +
    '<div class="kd-err" id="pwErr" role="alert"></div>' +
    '<div class="row-end"><button class="btn primary" type="submit" id="pwSave">Change password</button></div></form>';
}
async function changePassword(e) {
  e.preventDefault();
  const cur = $('#pwCur').value, a = $('#pwNew').value, b = $('#pwNew2').value, err = $('#pwErr'), btn = $('#pwSave');
  err.textContent = '';
  if (!cur) { err.textContent = 'Enter your current password.'; $('#pwCur').focus(); return; }
  if (a.length < 8) { err.textContent = 'Use a new password with at least 8 characters.'; $('#pwNew').focus(); return; }
  if (a !== b) { err.textContent = 'The two new passwords don\'t match.'; $('#pwNew2').focus(); return; }
  btn.disabled = true;
  try {
    await hooks.changePassword(cur, a);
    $('#pwForm').reset();
    toast('Password changed');
  } catch (x) { err.textContent = (x && x.message) || 'Couldn\'t change the password.'; }
  btn.disabled = false;
}
function keysPaneHTML(saved) {
  const prov = providerInfo(keyForm.provider);
  const provs = keyProviders(), pcRows = DK.enabled ? DK.pcSavedHTML(S.modelId) : '';
  const pcOnly = provs.length && provs[0].pcOnly;
  let h = '<div><h4>My keys</h4><p>' + (pcOnly ? 'Use your own account with OpenAI, Anthropic, Gemini and more. The key stays on this PC. No Forge limit: you pay your provider directly.'
    : 'Use your own account with OpenAI, Anthropic, Gemini and 40 more, or your own server. No Forge limit: you pay your provider directly.') + '</p></div>';
  if (saved.length) h += myModelsHTML();
  if (saved.length || pcRows) {
    h += '<div class="kd-sec">Saved keys</div><div class="kd-saved">' + pcRows + saved.map(p => {
      const on = (S.modelId || '').indexOf('key:' + p.id + ':') === 0;
      return '<div class="kd-key' + (on ? ' on' : '') + '"><div class="kk-name"><b>' + esc(p.name) + '</b><code>' + (p.last4 ? 'key ••••' + esc(p.last4) : 'saved') + '</code></div>' +
        '<input type="text" list="dl-' + esc(p.id) + '" data-key-add="' + esc(p.id) + '" placeholder="Add a model, for example ' + esc(p.model_placeholder || byokModelFor(p)) + '" spellcheck="false" aria-label="Add a ' + esc(p.name) + ' model">' +
        '<datalist id="dl-' + esc(p.id) + '">' + modelOptions(p) + '</datalist>' +
        (canListKey(p) ? '<button class="btn" data-act="test-key" data-id="' + esc(p.id) + '" title="Check the key and the model">Test</button>' : '') +
        '<button class="btn' + (on ? '' : ' primary') + '" data-act="use-key" data-id="' + esc(p.id) + '">' + (on ? 'In use' : 'Use') + '</button>' +
        '<button class="btn ghost danger" data-act="del-key" data-id="' + esc(p.id) + '" title="Remove this key" aria-label="Remove the ' + esc(p.name) + ' key">' + ic('trash') + '</button>' +
        '<div class="kk-use" data-use="' + esc(p.id) + '">' + useRowHTML(p) + '</div></div>';
    }).join('') + '</div>';
  }
  if (!provs.length) {
    return h + '<div class="kd-card muted">' + (catalog.noAccount ? 'Keys saved on the Forge server need an account: sign in from the sidebar. Without one, add your own AI server and its key under Local.'
      : catalog.loaded ? 'No providers.' : 'Loading providers… This needs a connection to the Forge server.') + '</div>';
  }
  const isSaved = p => p.saved || (DK.enabled && DK.pcSaved(p.id));
  const chip = p => '<button class="kd-chip' + (p.id === keyForm.provider ? ' on' : '') + '" data-act="pick-provider" data-id="' + esc(p.id) + '"' + (isSaved(p) ? ' title="Key saved"' : '') + '>' +
    (isSaved(p) ? '<span class="dot"></span>' : '') + esc(p.name) + (startsFree(p.id) ? '<small class="kd-free">free</small>' : '') + '</button>';
  const more = provs.filter(p => p.section === 'more');
  const inMore = more.some(p => p.id === keyForm.provider);
  h += '<div class="kd-sec">' + (saved.length || pcRows ? 'Add or update a key' : 'Add a key') + '</div>' +
    (saved.length || pcRows ? '' : '<p class="kd-hint">New to API keys? Pick a provider and follow its steps. The ones marked free let you start without paying.</p>') +
    '<div class="kd-chips">' + provs.filter(p => p.section !== 'more').map(chip).join('') +
    (more.length ? '<span class="kd-more"><select id="kMore" aria-label="More providers"' + (inMore ? ' class="on"' : '') + '><option value="">More providers (' + more.length + ')</option>' +
      more.map(p => '<option value="' + esc(p.id) + '"' + (p.id === keyForm.provider ? ' selected' : '') + '>' + esc(p.name) + (p.saved ? ' · saved' : '') + '</option>').join('') + '</select></span>' : '') +
    '</div>';
  if (prov) {
    // Desktop app: the key can stay on this PC (only the key field then; the model is called from here).
    const onPc = DK.enabled && DK.keyWhere(prov) === 'pc';
    const here = onPc ? DK.pcSaved(prov.id) : prov.saved;
    h += '<div class="kd-form"><div class="kd-form-head"><b>' + esc(prov.name) + '</b>' + (isSaved(prov) ? '<span class="pill live">Key saved</span>' : '') + '</div>' +
      keyHelpHTML(prov, { open: !isSaved(prov), esc, icon: ic, desktop: DK.enabled }) +
      (onPc ? prov.fields.filter(f => f.name === 'api_key') : prov.fields).map(fieldHTML).join('') +
      '<div class="field"><label for="kModel">Model</label><input type="text" id="kModel" list="dl-new" value="' + esc(byokModelFor(prov)) + '" placeholder="' + esc(prov.model_placeholder) + '" spellcheck="false">' +
      '<datalist id="dl-new">' + modelOptions(prov) + '</datalist>' +
      (canListKey(prov) ? '<div class="km" id="kmBox" data-pid="' + esc(prov.id) + '">' + kmBoxHTML(prov) + '</div>'
        : '<small>' + esc((onPc ? '' : here ? '' : 'Save the key to see every model ' + prov.name + ' offers. ') + (prov.models.length ? 'Pick a suggestion or type a model id (not its display name).' : 'Type the model id.')) + '</small>') + '</div>' +
      (prov.note ? '<div class="note">' + esc(prov.note) + '</div>' : '') +
      (DK.enabled ? DK.keyWhereHTML(prov) : '') +
      (here ? '<small class="muted">Leave the key empty to keep the one you saved.</small>' : '') +
      '<div class="kd-status' + (keyForm.status && keyForm.status.pid === prov.id ? ' ' + keyForm.status.kind : '') + '" id="kdKey" role="status">' + (keyForm.status && keyForm.status.pid === prov.id ? esc(keyForm.status.text) : '') + '</div>' +
      '<div class="row-end">' + (canListKey(prov) ? '<button class="btn" data-act="test-key" data-id="' + esc(prov.id) + '"' + (keyForm.busy ? ' disabled' : '') + '>Test key</button>' : '') +
      '<button class="btn primary" data-act="save-key"' + (keyForm.busy ? ' disabled' : '') + '>' + (keyForm.busy ? 'Saving…' : (here ? 'Update key' : 'Save key')) + '</button></div></div>';
  }
  return h;
}
// The person's models across their keys: the first is the primary, then the fallbacks, in this order.
function myModelsHTML() {
  const mine = myModels();
  if (!mine.length) return '<div class="kd-sec">Your models</div><div class="kd-card muted">Add a model to one of your keys below. Add more and they become fallbacks: when one is out of quota or not answering, Forge moves to the next on its own.</div>';
  return '<div class="kd-sec">Your models · the primary, then fallbacks in this order</div><div class="kd-card kd-list kd-mine">' + mine.map((x, i) => {
    const p = providerInfo(x.p), info = p && p.models.find(m => m.id === x.m), id = 'key:' + x.p + ':' + x.m, on = S.modelId === id;
    return '<div class="kd-row' + (on ? ' on' : '') + '"><span class="dot" style="background:' + SOURCE_COLORS.key + '"></span>' +
      '<span class="kd-n" title="' + esc(x.m) + '">' + esc((info && info.name) || x.m) + '</span><span class="spacer"></span><code>' + esc(p ? p.name : x.p) + '</code>' +
      '<span class="pill' + (i ? '' : ' live') + '">' + (i ? 'Fallback ' + i : 'Primary') + '</span>' +
      (on ? '<span class="kd-inuse" title="In use">' + ic('check') + '</span>' : '<button class="mini ghost" data-act="use-model" data-id="' + esc(id) + '">Use</button>') +
      '<button class="mini ghost" data-act="mm-up" data-i="' + i + '" title="' + (i === 1 ? 'Make it the primary' : 'Move up') + '" aria-label="Move ' + esc(x.m) + ' up"' + (i ? '' : ' disabled') + '>' + ic('up') + '</button>' +
      '<button class="mini ghost" data-act="mm-del" data-i="' + i + '" title="Take it off the list" aria-label="Take ' + esc(x.m) + ' off the list">' + ic('x') + '</button></div>';
  }).join('') + '</div>' + (mine.length > 1 ? '' : '<p class="kd-hint">Add another model and it becomes a fallback: when this one is out of quota or not answering, Forge moves to it on its own.</p>');
}
// Move a model up the list, or take it off (the one in use passes to the next).
function moveMyModel(i, up) {
  const mine = myModels(), x = mine[i];
  if (!x) return;
  const all = settings.myModels.filter(y => y !== x);
  if (up) {
    const prev = mine[i - 1];
    if (!prev) return;
    all.splice(all.indexOf(prev), 0, x);
  } else if (S.modelId === 'key:' + x.p + ':' + x.m) {
    const next = mine.find(y => y !== x);
    S.modelId = next ? 'key:' + next.p + ':' + next.m : defaultModelId();
  }
  settings.myModels = all;
  saveMyModels(); fixModelChoice(); renderTop(); scheduleSave(); renderKeys();
}
function addKeyModel(inp) {
  const p = providerInfo(inp.dataset.keyAdd);
  const id = p ? resolveModel(p, inp.value) : inp.value.trim();
  if (!p || !id) return;
  const problem = modelProblem(p, id);
  if (problem) { toast(problem); return; }
  const first = !myModels().length;
  if (!addMyModel(p.id, id)) { toast(id + ' is already in your models'); inp.value = ''; return; }
  if (first || getModel().mode !== 'byok') S.modelId = 'key:' + p.id + ':' + id;
  fixModelChoice(); renderTop(); scheduleSave(); renderKeys();
  toast(id + (first ? ' added and selected' : ' added as fallback ' + (myModels().length - 1)));
}
function localPaneHTML() {
  const on = S.modelId === 'local';
  return '<div><h4>Local model</h4><p>Runs on this computer with Ollama. Your prompts go straight from ' + (DK.enabled ? 'Forge' : 'this page') + ' to Ollama and never reach the Forge server.</p></div>' +
    '<div class="kd-card"><ol class="kd-steps">' +
      '<li><div>Install Ollama from ollama.com and open it.</div></li>' +
      '<li><div>Download a model<br><code>ollama pull ' + esc(settings.ollamaModel) + '</code></div></li>' +
      (DK.enabled ? '' : '<li><div>Let this page talk to it: start Ollama with OLLAMA_ORIGINS set to this site<br><code>OLLAMA_ORIGINS=' + esc(location.origin) + '</code></div></li>') +
    '</ol></div>' +
    '<div class="grid2"><div class="field"><label for="uOllama">Ollama URL</label><input type="text" id="uOllama" value="' + esc(settings.ollamaUrl) + '" spellcheck="false"></div>' +
    '<div class="field"><label for="mOllama">Model</label><input type="text" id="mOllama" value="' + esc(settings.ollamaModel) + '" spellcheck="false"></div></div>' +
    '<div class="kd-status" id="kdOllama" role="status"></div>' +
    '<div class="row-end"><button class="btn" data-act="test-ollama">Test connection</button><button class="btn" data-act="save-local">Save</button>' +
    '<button class="btn' + (on ? '' : ' primary') + '" data-act="use-model" data-id="local">' + (on ? ic('check') + 'In use' : 'Use local model') + '</button></div>' +
    (DK.enabled ? DK.serverPaneHTML(S.modelId === 'local:server') : '');
}
// ---- My keys: the provider's own model list (keys saved on the server) and the Test button.
// Providers list every chat model a key can use; the list is fetched with the person's own key on the
// server and kept for the session. A display name typed or pasted in ("NVIDIA: Nemotron …") becomes its id.
const keyModels = {};   // provider id -> { state: 'loading' | 'ok' | 'none' | 'error', models: [{id, name}], message }
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+\-]{0,127}$/;
const NAME_NOT_ID = v => '“' + v + '” looks like a model\'s name, not its id. Pick the model from the list, or type its id (for example openai/gpt-4o-mini).';
const isFree = m => /:free$/i.test(m.id) || /\(free\)/i.test(m.name || '');
function canListKey(p) { return !!(p && p.saved && hooks.api && hooks.api.keyModels && !(DK.enabled && DK.keyWhere(p) === 'pc')); }
function knownModels(p) { const km = keyModels[p.id]; return km && km.state === 'ok' && km.models.length ? km.models : null; }
function modelOptions(p) {
  const list = knownModels(p) || p.models.map(m => ({ id: m.id, name: m.name + (m.code ? ' · Recommended for code' : '') }));
  return list.map(m => '<option value="' + esc(m.id) + '">' + esc(m.name || '') + '</option>').join('');
}
function resolveModel(p, value) {
  const v = (value || '').trim();
  if (!v) return v;
  const all = (knownModels(p) || []).concat(p.models);
  if (all.some(m => m.id === v)) return v;
  const low = v.toLowerCase();
  const named = all.find(m => m.name && m.name.toLowerCase() === low);
  return named ? named.id : v;
}
function modelProblem(p, id) {
  if (!MODEL_ID_RE.test(id)) return NAME_NOT_ID(id);
  const known = knownModels(p);
  if (known && !known.some(m => m.id === id)) return '“' + id + '” isn\'t one of ' + p.name + '\'s chat models. Pick one from the list.';
  return null;
}
function setKeyStatus(pid, kind, text) {
  keyForm.status = { pid: pid, kind: kind, text: text };
  const el = $('#kdKey');
  if (el && keyForm.provider === pid) { el.className = 'kd-status' + (kind ? ' ' + kind : ''); el.textContent = text; }
}
async function loadKeyModels(pid, fresh) {
  const p = providerInfo(pid);
  if (!canListKey(p)) return null;
  const cur = keyModels[pid];
  if (cur && !fresh) return cur;     // after an error, only "Try again" asks again
  keyModels[pid] = { state: 'loading', models: [], message: '' };
  paintKeyModels(pid);
  try {
    const r = await hooks.api.keyModels(pid, fresh);
    keyModels[pid] = r.error ? { state: 'error', models: [], message: r.message } : !r.listed ? { state: 'none', models: [], message: r.message } : { state: 'ok', models: r.models || [], message: '' };
  } catch (e) {
    keyModels[pid] = { state: 'error', models: [], message: (e && e.message) || 'Couldn\'t get the model list.' };
  }
  paintKeyModels(pid);
  return keyModels[pid];
}
function paintKeyModels(pid) {
  const p = providerInfo(pid);
  if (!p) return;
  const dl = document.getElementById('dl-' + pid);
  if (dl) dl.innerHTML = modelOptions(p);
  const box = $('#kmBox');
  if (box && box.dataset.pid === pid) {
    const q = $('#kmQ'), hadFocus = q && document.activeElement === q;
    $('#dl-new').innerHTML = modelOptions(p);
    box.innerHTML = kmBoxHTML(p);
    const nq = $('#kmQ');
    if (nq) { nq.addEventListener('input', () => { keyForm.kmQ = nq.value; $('#kmList').innerHTML = kmListHTML(p); }); if (hadFocus) nq.focus(); }
  }
}
function kmBoxHTML(p) {
  const km = keyModels[p.id];
  if (!km || km.state === 'loading') return '<div class="km-msg"><span class="spin"></span>Getting the models your ' + esc(p.name) + ' key can use…</div>';
  if (km.state === 'error') return '<div class="km-msg bad">' + esc(km.message) + ' <button class="mini" data-act="km-retry" data-id="' + esc(p.id) + '">Try again</button></div>';
  if (km.state === 'none') return '<div class="km-msg">' + esc(km.message || p.name + ' doesn\'t publish a model list. Type the model id.') + '</div>';
  const free = km.models.filter(isFree).length;
  return '<div class="km-head"><input type="search" id="kmQ" class="km-q" value="' + esc(keyForm.kmQ || '') + '" placeholder="Search ' + km.models.length + ' models' + (free ? ' (type “free” for the ' + free + ' free ones)' : '') + '" spellcheck="false" aria-label="Search ' + esc(p.name) + ' models">' +
    '<button class="mini" data-act="km-retry" data-id="' + esc(p.id) + '" title="Ask ' + esc(p.name) + ' again">' + ic('refresh') + '</button></div>' +
    '<div class="km-list" id="kmList" role="listbox" aria-label="' + esc(p.name) + ' models">' + kmListHTML(p) + '</div>' +
    '<small>Click a model to add it to your models and use it. Add more for fallbacks. Only chat models are listed.</small>';
}
function kmListHTML(p) {
  const km = keyModels[p.id];
  const q = (keyForm.kmQ || '').trim().toLowerCase();
  const mine = new Set(myModels().filter(x => x.p === p.id).map(x => x.m));
  const list = km.models.filter(m => !q || (m.id + ' ' + (m.name || '') + (isFree(m) ? ' free' : '')).toLowerCase().indexOf(q) >= 0);
  if (!list.length) return '<div class="km-msg">No model matches “' + esc(keyForm.kmQ) + '”.</div>';
  return list.map(m => '<button class="km-item' + (mine.has(m.id) ? ' on' : '') + '" role="option" aria-selected="' + mine.has(m.id) + '" data-act="km-pick" data-id="' + esc(p.id) + '" data-model="' + esc(m.id) + '">' +
    '<span class="km-n">' + esc(m.name || m.id) + '</span>' + (isFree(m) ? '<span class="km-free">Free</span>' : '') + (m.name ? '<code>' + esc(m.id) + '</code>' : '') +
    (mine.has(m.id) ? ic('check') : '') + '</button>').join('');
}
function pickKeyModel(pid, id) {
  const p = providerInfo(pid);
  if (!p || !id) return;
  const values = {};
  $$('#keysBody [data-field]').forEach(inp => { const v = inp.value.trim(); if (v) values[inp.dataset.field] = v; });
  const added = addMyModel(pid, id);
  S.modelId = 'key:' + pid + ':' + id; fixModelChoice(); renderTop(); scheduleSave();
  const n = myModels().length;
  keyForm.status = { pid: pid, kind: 'ok', text: id + (added ? ' is added to your models and selected.' : ' is selected.') + (n > 1 ? ' Your other ' + plural(n - 1, 'model') + ' are fallbacks.' : ' Your answers now use it.') };
  renderKeysKeepingInput(values, id);
  toast(getModel().name + ' is selected');
}
async function testKey(pid) {
  const p = providerInfo(pid);
  if (!p || !hooks.api.testKey) return;
  const row = document.querySelector('[data-key-add="' + pid + '"]');
  const raw = keyForm.provider === pid && $('#kModel') ? $('#kModel').value : (row && row.value.trim()) || byokModelFor(p);
  const model = resolveModel(p, raw);
  if (model && !MODEL_ID_RE.test(model)) { setKeyStatus(pid, 'bad', NAME_NOT_ID(model)); if (keyForm.provider !== pid) toast(NAME_NOT_ID(model)); return; }
  setKeyStatus(pid, '', 'Testing your ' + p.name + ' key…');
  try {
    const r = await hooks.api.testKey(pid, model);
    const kind = r.ok && r.model_ok !== false ? 'ok' : 'bad';
    setKeyStatus(pid, kind, r.detail);
    if (keyForm.provider !== pid) toast(r.detail);
    if (r.ok) { delete keyModels[pid]; loadKeyModels(pid); }    // the test refreshed the list on the server
  } catch (e) {
    setKeyStatus(pid, 'bad', (e && e.message) || 'Couldn\'t test the key.');
    if (keyForm.provider !== pid) toast((e && e.message) || 'Couldn\'t test the key.');
  }
}
async function saveKey() {
  const prov = providerInfo(keyForm.provider);
  if (!prov || keyForm.busy) return;
  const values = {};
  $$('#keysBody [data-field]').forEach(inp => { const v = inp.value.trim(); if (v) values[inp.dataset.field] = v; });
  let model = resolveModel(prov, $('#kModel').value);
  const onPcKey = DK.enabled && DK.keyWhere(prov) === 'pc';
  // Keys saved on the server are saved even with a missing or wrong model: the provider's list comes next.
  if (onPcKey || !hooks.api.keyModels) {
    if (!model) { toast('Enter a model id'); $('#kModel').focus(); return; }
    if (!MODEL_ID_RE.test(model)) { setKeyStatus(prov.id, 'bad', NAME_NOT_ID(model)); $('#kModel').focus(); return; }
  }
  if (onPcKey) {
    // Kept on this PC: Windows Credential Manager, then a quick check with the provider.
    if (!values.api_key && !DK.pcSaved(prov.id)) { toast('Enter the API key'); const k = $('#keysBody [data-field="api_key"]'); if (k) k.focus(); return; }
    keyForm.busy = true; renderKeysKeepingInput(values, model);
    let saved = false;
    try {
      S.modelId = await DK.savePcKey(prov.id, values.api_key, model); saved = true;
      fixModelChoice(); renderTop(); scheduleSave();
      toast(prov.name + ' key saved on this PC. ' + model + ' is selected');
    } catch (e) {
      toast(e && e.message ? e.message : 'Couldn\'t save the key');
    } finally {
      keyForm.busy = false;
      renderKeysKeepingInput(values, model);
    }
    if (saved) DK.testPcKey(prov.id);
    return;
  }
  keyForm.busy = true; renderKeysKeepingInput(values, model);
  try {
    await hooks.api.saveKey(prov.id, values);
    await loadCatalog();
    await loadSavedValues();
    delete keyModels[prov.id];                 // a new key can see other models
    const km = await loadKeyModels(prov.id);
    const p = providerInfo(prov.id) || prov;
    model = resolveModel(p, model);            // a display name found in the provider's list becomes its id
    const problem = model ? modelProblem(p, model) : (km && km.state === 'ok' ? 'Pick a model from the list.' : 'Type the model id to use.');
    if (problem) {
      setKeyStatus(prov.id, 'bad', 'Key saved. ' + problem);
      toast(prov.name + ' key saved. Now pick a model');
    } else {
      addMyModel(prov.id, model);
      S.modelId = 'key:' + prov.id + ':' + model; fixModelChoice(); renderTop(); scheduleSave();
      setKeyStatus(prov.id, km && km.state === 'error' ? 'bad' : 'ok', 'Key saved. ' + model + ' is selected.' + (km && km.state === 'error' ? ' But ' + prov.name + ' said: ' + km.message : ''));
      toast(prov.name + ' key saved. ' + model + ' is selected');
    }
  } catch (e) {
    toast(e && e.message ? e.message : 'Couldn\'t save the key');
  } finally {
    keyForm.busy = false;
    renderKeysKeepingInput(values, model);
  }
}
function renderKeysKeepingInput(values, model) {
  renderKeys();
  Object.keys(values).forEach(k => { const el = $('#keysBody [data-field="' + k + '"]'); if (el && el.type !== 'password') el.value = values[k]; });
  if ($('#kModel')) $('#kModel').value = model;
}
async function deleteKey(id) {
  const prov = providerInfo(id);
  if (!confirm('Remove your ' + (prov ? prov.name : id) + ' key from Forge?')) return;
  try {
    await hooks.api.deleteKey(id); toast('Key removed');
    settings.myModels = settings.myModels.filter(x => x.p !== id); saveMyModels();
  } catch (e) { toast(e.message || 'Couldn\'t remove the key'); }
  await loadCatalog();
}
function saveLocalSettings() {
  settings.ollamaUrl = ($('#uOllama').value || '').trim().replace(/\/+$/, '') || DEFAULTS.ollamaUrl;
  settings.ollamaModel = ($('#mOllama').value || '').trim() || DEFAULTS.ollamaModel;
  saveSettings(); renderTop();
}
function ollamaStatus(cls, msg) {
  const el = $('#kdOllama');
  if (el) { el.className = 'kd-status ' + cls; el.textContent = msg; } else toast(msg);
}
async function testOllama() {
  saveLocalSettings();
  if (DK.enabled) { const r = await DK.testLocal(settings.ollamaUrl, settings.ollamaModel); ollamaStatus(r.cls, r.msg); return; }
  try {
    const r = await fetch(settings.ollamaUrl + '/api/tags');
    if (!r.ok) throw new Error('status ' + r.status);
    const names = ((await r.json()).models || []).map(m => m.name);
    const has = names.some(n => n === settings.ollamaModel || n === settings.ollamaModel + ':latest');
    const msg = names.length ? 'Ollama is running. ' + (has ? settings.ollamaModel + ' is installed.' : 'Install the model with: ollama pull ' + settings.ollamaModel) : 'Ollama is running but has no models yet. Run: ollama pull ' + settings.ollamaModel;
    ollamaStatus(has ? 'ok' : '', msg);
  } catch (e) {
    ollamaStatus('bad', 'Couldn\'t reach Ollama at ' + settings.ollamaUrl + '. Is it running, with OLLAMA_ORIGINS set?');
  }
}
function openPresent() { const ws = cur().ws; if (!ws.slides.length) return; $('#present').classList.add('open'); renderPresent(); }
function renderPresent() { const ws = cur().ws; $('#presentStage').innerHTML = slideHTML(ws.slides[ws.slideIdx], ws.slideIdx, ws.slides.length); }
function moveSlide(d) {
  const chat = cur(), ws = chat.ws; if (!ws.slides.length) return;
  ws.slideIdx = Math.min(ws.slides.length - 1, Math.max(0, ws.slideIdx + d));
  if ($('#present').classList.contains('open')) renderPresent();
  if (ws.tab === 'slides') renderWorkspace();
}
function autosize() {
  const ta = $('#input');
  if (!ta.value || !ta.offsetWidth) { ta.style.height = ''; return; }
  ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px';
}

function onClick(e) {
  if (!e.target.closest('#picker') && $('#menu').classList.contains('open')) openModelMenu(false);
  if (!e.target.closest('#acctBtn') && acctOpen()) openAcct(false);
  if (!e.target.closest('#bellBtn') && !e.target.closest('#bellPop') && !$('#bellPop').hidden) openBell(false);
  if (!e.target.closest('#rowMenu') && !e.target.closest('[data-act="row-menu"]')) closeRowMenu();
  if (e.target.id === 'shareModal') { closeShare(); return; }
  const t = e.target.closest('[data-act]');
  if (window.innerWidth < 760 && !$('#app').classList.contains('nosb')) {
    const a = t ? t.dataset.act : '';
    if ((!e.target.closest('.sidebar') && a !== 'sb-toggle' && a !== 'row-rename' && a !== 'row-delete') || a === 'chat' || a === 'new-chat' || a === 'agents' || a === 'import') $('#app').classList.add('nosb');
  }
  if (!t) { if (e.target.id === 'settingsModal') closeSettings(); return; }
  const act = t.dataset.act, chat = cur(), ws = chat.ws;
  if (chat && chat.readOnly && (RO_BLOCKED.has(act) || act.startsWith('dk-') || (chat.mode === 'code' && RO_CODE_BLOCKED.has(act)))) { toast('This is shared with you to view only.'); return; }
  if (DK.enabled && act.startsWith('dk-')) { if (act === 'dk-open-folder') deskOpenFolder(); else DK.onAction(act, t, chat); return; }
  switch (act) {
    case 'send': if (chat.running) chat.running.cancel(); else send($('#input').value); break;
    case 'sug': $('#input').value = t.dataset.text; send(t.dataset.text); break;
    case 'a2-act': a2Act(chat, t); break;
    case 'a2-choice': { const f = a2Find(chat, t); if (f && A2.toggleChoice(f.m.a2ui, f.sid, t.dataset.bind, t.dataset.v, t.dataset.one === '1')) { renderMsg(chat, f.m); scheduleSave(); } break; }
    case 'a2-tab': { const f = a2Find(chat, t); if (f) { const s = f.m.a2ui.s[f.sid]; s.ui = s.ui || {}; s.ui.tab = Object.assign({}, s.ui.tab, { [t.dataset.key]: +t.dataset.i }); renderMsg(chat, f.m); scheduleSave(); } break; }
    case 'new-chat': $('#content').classList.remove('wsfocus'); newChat(t.dataset.mode); break;
    case 'chat': $('#content').classList.remove('wsfocus'); switchChat(t.dataset.id); break;
    case 'del-chat': e.stopPropagation(); if (mineChat(S.chats.find(c => c.id === t.dataset.id) || {})) deleteChat(t.dataset.id); break;
    case 'keep-chat': e.stopPropagation(); keepChat(t.dataset.id); break;
    case 'shared': $('#content').classList.remove('wsfocus'); openShared(t.dataset.id); break;
    case 'share': openShare(); break;
    case 'import': openImport(); break;
    case 'agents': if (AG.open) closeAgents(); else openAgents(); break;
    case 'agents-close': closeAgents(); break;
    case 'ag-open': $('#content').classList.remove('wsfocus'); switchChat(t.dataset.id); closeAgents(); break;
    case 'ag-stop': { const c = S.chats.find(x => x.id === t.dataset.id); if (c && c.running) c.running.cancel(); break; }
    case 'ag-continue': { const c = S.chats.find(x => x.id === t.dataset.id); if (c && !c.running && t.dataset.msg) resume(t.dataset.msg, c); break; }
    case 'ag-approve': { const c = S.chats.find(x => x.id === t.dataset.id); if (c && !c.running && t.dataset.msg) approveRun(c, t.dataset.msg); break; }
    case 'ref-x': { const list = (REFS.get(chat.id) || []).slice(); list.splice(+t.dataset.i, 1); REFS.set(chat.id, list); renderRefs(chat); updateComposer(); $('#input').focus(); break; }
    case 'open-ref': showLines(chat, t.dataset.path, +t.dataset.start, +t.dataset.end); break;
    case 'github': openGitHub(); break;
    case 'gh-connect': e.preventDefault(); GH.back = modalKind === 'import' ? 'import' : ''; if (modalKind !== 'github') openGitHub('connect'); else { GH.view = 'connect'; renderGitHub(); } break;
    case 'gh-disconnect': ghForget().then(() => { GH.auth = null; GH.status = ''; renderGitHub(); toast('GitHub is disconnected on this device'); }); break;
    case 'gh-change': ghReadForm(); GH.change = true; renderGitHub(); break;
    case 'gh-push': ghPush(false); break;
    case 'gh-confirm': ghPush(true); break;
    case 'gh-back': GH.confirm = null; GH.result = null; GH.status = ''; renderGitHub(); break;
    case 'share-team': shareTeamToggle(t.dataset.id); break;
    case 'acct': openAcct(); break;
    case 'search': openPalette(); break;
    case 'bell': openBell(); break;
    case 'row-menu': openRowMenu(t, t.dataset.id); break;
    case 'row-rename': closeRowMenu(); renameRow(t.dataset.id); break;
    case 'row-share': closeRowMenu(); openShare(t.dataset.id); break;
    case 'row-delete': closeRowMenu(); deleteChat(t.dataset.id); break;
    case 'bell-open': bellOpen(t.dataset.id); break;
    case 'teams': openTeams({ kind: 'list' }); break;
    case 'team-open': e.stopPropagation(); openTeams({ kind: 'team', id: t.dataset.id }); break;
    case 'team-copy': copyText(t.dataset.link); break;
    case 'team-newcode': teamNewCode(); break;
    case 'team-joinrole': teamJoinRole(t.dataset.role); break;
    case 'team-kick': teamKick(t.dataset.user, t.dataset.email); break;
    case 'team-leave': teamLeave(); break;
    case 'team-delete': teamDelete(); break;
    case 'team-item': openTeamItem(t.dataset.id); break;
    case 'team-unshare': e.stopPropagation(); teamUnshare(t.dataset.id); break;
    case 'team-join': teamJoin(t.dataset.code); break;
    case 'team-refresh': refreshTeamChat(cur(), true); break;
    case 'team-cancel': teamCancel(); break;
    case 'close-share': closeShare(); break;
    case 'paper-sources': openPaperSources(); break;
    case 'paper-check-open': openPaperCheck(); break;
    case 'pc-run': pcRun(); break;
    case 'ps-lookup': { const t = $('#psPaste').value; if (!PS.busy) psLookup(PK.refsFromText(t, 60)); break; }
    case 'ps-drop-ref': psRemove('refs', t.dataset.i); break;
    case 'ps-drop-bad': psRemove('flagged', t.dataset.i); break;
    case 'ps-drop-note': psRemove('notes', t.dataset.i); break;
    case 'share-remove': shareRemove(t.dataset.email); break;
    case 'share-copy': copyShareLink(); break;
    case 'mode': setMode(t.dataset.mode); break;
    case 'picker': openModelMenu(); break;
    case 'pick-model': S.modelId = t.dataset.id; openModelMenu(false); renderTop(); renderMessages(); scheduleSave(); break;
    case 'theme': applyTheme(S.theme === 'dark' ? 'light' : 'dark'); break;
    case 'sign-out':
      S.chats.forEach(c => { if (c.running) c.running.cancel(); });
      saveState();
      hooks.signOut();
      break;
    case 'sb-toggle': $('#app').classList.toggle('nosb'); break;
    case 'ws-toggle': toggleWorkspace(); break;
    case 'open-ws': $('#content').classList.add('wsfocus'); if (chat.mode === 'code' && findEntry(ws.files)) setTab(chat, 'preview'); break;
    case 'open-tab': openPane(); setTab(chat, t.dataset.tab); scheduleSave(); break;
    case 'open-file': if (ws.files[t.dataset.f] != null || ws.drafts[t.dataset.f] != null) { ws.active = t.dataset.f; openPane(); setTab(chat, 'editor'); } else toast('That file is not in the project'); break;
    case 'run-approve': approveRun(chat, t.dataset.id); break;
    case 'run-edit': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.run && m.run.status === 'planning' && !chat.running) { m.run.editing = true; renderMsg(chat, m); } break; }
    case 'run-cancel-edit': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.run) { m.run.editing = false; renderMsg(chat, m); } break; }
    case 'run-save-plan': savePlanEdit(chat, t.dataset.id); break;
    case 'run-revise': revisePlan(chat, t.dataset.id); break;
    case 'shot-open': openShot(chat, t.dataset.id); break;
    case 'pv-comment': commentOnPreview(chat); break;
    case 'sv-close': closeShot(); break;
    case 'sv-x': SV.pins.splice(+t.dataset.i, 1); renderShot(); break;
    case 'sv-send': sendShot(); break;
    case 'rc-note': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.run) { NOTING = { msg: m.id, i: +t.dataset.i }; renderMsg(chat, m); requestAnimationFrame(() => requestAnimationFrame(() => { const el = $('#rcNoteText'); if (el) { el.focus(); el.select(); } })); } break; }
    case 'rc-note-x': saveNote(chat, t.dataset.id, +t.dataset.i, ''); break;
    case 'u-edit': startEditMsg(chat, t.dataset.id); break;
    case 'u-edit-cancel': cancelEditMsg(chat); break;
    case 'rc-note-cancel': { const f = $('#rcNoteForm'); NOTING = null; const m = f && chat.messages.find(x => x.id === f.dataset.id); if (m) renderMsg(chat, m); break; }
    case 'open-sample': {
      // The empty chat the link was shown in is replaced by the sample, so it doesn't pile up in the list.
      const empty = chat && !chat.messages.length && !chat.running ? chat.id : null;
      addSample(t.dataset.mode, t.dataset.text).then(c => {
        if (empty) { const i = S.chats.findIndex(x => x.id === empty); if (i >= 0) S.chats.splice(i, 1); }
        S.cur = c.id; renderAll(); scheduleSave();
      });
      break;
    }
    case 'dl-zip': downloadProject(chat); break;
    case 'pv-fix': { const errs = previewErrorTexts(ws); if (errs.length) send('Fix the ' + plural(errs.length, 'error') + ' in the preview', { request: previewPrompt(errs) }); break; }
    case 'run-checks': ws.checks = { at: Date.now(), problems: runChecks(ws.files) }; renderWorkspace(); scheduleSave(); break;
    case 'fix-checks': if (ws.checks && ws.checks.problems.length) send('Fix the ' + plural(ws.checks.problems.length, 'problem') + ' the checks found', { request: checksPrompt(ws.checks.problems) }); break;
    case 'fix-pasted': { const v = (($('#pasteErr') || {}).value || '').trim(); if (!v) { toast('Paste an error first'); break; } send('Fix this error:\n' + v.slice(0, 1500), { request: pastedErrorPrompt(v) }); break; }
    case 'copy-cmd': { const g = runGuide[+t.dataset.i]; if (g) copyText(g.code); break; }
    case 'dl-pptx': if (ws.slides.length) exportFile(() => exportPptx(ws.slides, ws.slidesTitle || 'Slides'), safeName(ws.slidesTitle, 'slides') + '.pptx'); break;
    case 'dl-xlsx': if (ws.sheet) exportFile(() => exportXlsx(sheetForExport(ws.sheet)), safeName(ws.sheet.title, 'spreadsheet') + '.xlsx'); break;
    case 'guardrails': toggleGuardPop(t); break;
    case 'open-settings': if (t.dataset.provider) keyForm.provider = t.dataset.provider; $('#menu').classList.remove('open'); openSettings(t.dataset.provider ? 'keys' : t.dataset.tab); break;
    case 'keys-tab': keyForm.tab = t.dataset.tab; renderKeys(); if (t.dataset.tab === 'tools') loadMcp().then(() => { if (keyForm.tab === 'tools' && $('#settingsModal').classList.contains('open')) renderKeys(); }); break;
    case 'mcp-add': mcpAdd(); break;
    case 'mcp-toggle': mcpChange(t.dataset.id, s => ({ enabled: !s.enabled })); break;
    case 'mcp-always': mcpChange(t.dataset.id, s => ({ allowed: (s.allowed || []).includes(t.dataset.tool) ? s.allowed.filter(x => x !== t.dataset.tool) : (s.allowed || []).concat(t.dataset.tool) })); break;
    case 'mcp-refresh': mcpRefresh(t.dataset.id); break;
    case 'mcp-remove': mcpRemove(t.dataset.id); break;
    case 'mcp-open': MCP.open[t.dataset.id] = !MCP.open[t.dataset.id]; renderKeys(); break;
    case 'tool-allow': case 'tool-always': case 'tool-deny': toolAnswer(chat, t); break;
    case 'pick-provider': keyForm.provider = t.dataset.id; keyForm.kmQ = ''; renderKeys(); { const f = $('#keysBody [data-field]'); if (f) f.focus(); } break;
    case 'use-model': if (t.dataset.id === 'local') saveLocalSettings(); S.modelId = t.dataset.id; fixModelChoice(); renderTop(); scheduleSave(); closeSettings(); toast(getModel().name + ' is selected'); break;
    case 'close-settings': closeSettings(); break;
    case 'save-key': saveKey(); break;
    case 'test-key': testKey(t.dataset.id); break;
    case 'km-pick': pickKeyModel(t.dataset.id, t.dataset.model); break;
    case 'km-retry': loadKeyModels(t.dataset.id, true); break;
    case 'del-key': deleteKey(t.dataset.id); break;
    case 'use-key': { const p = providerInfo(t.dataset.id); const mid = p && byokModelFor(p); if (mid) { addMyModel(p.id, mid); S.modelId = 'key:' + p.id + ':' + mid; fixModelChoice(); renderTop(); scheduleSave(); closeSettings(); toast(getModel().name + ' is selected'); } break; }
    case 'mm-up': moveMyModel(+t.dataset.i, true); break;
    case 'mm-del': moveMyModel(+t.dataset.i, false); break;
    case 'save-local': saveLocalSettings(); toast('Saved'); break;
    case 'test-ollama': testOllama(); break;
    case 'resume': resume(t.dataset.id); break;
    case 'paper-gate': paperGateChoice(t.dataset.id, t.dataset.choice); break;
    case 'paper-overleaf': openInOverleaf(t.dataset.id); break;
    case 'poster-overleaf': openInOverleaf(t.dataset.id, true); break;
    case 'poster-pdf': posterPdf(t.dataset.id); break;
    case 'poster-tex': { const m = cur().messages.find(x => x.id === t.dataset.id), f = posterFiles(m); if (f) download('poster.tex', new Blob([f['poster.tex']], { type: 'text/x-tex' }), 'text/x-tex'); break; }
    case 'paper-extra': paperExtra(t.dataset.id, t.dataset.type); break;
    case 'paper-pdf-view': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m) viewPaperPdf(chat, m); break; }
    case 'paper-pdf-dl': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m) downloadPaperPdf(chat, m); break; }
    case 'paper-pdf-again': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m) makePaperPdf(chat, m, true); break; }
    case 'switch-model': openModelMenu(true); break;
    case 'show-key': { const inp = $('#' + t.dataset.for); const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; t.textContent = show ? 'Hide' : 'Show'; break; }
    case 'toggle-steps': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m) { m.collapsed = !m.collapsed; renderMsg(chat, m); scheduleSave(); } break; }
    case 'rate': rateAnswer(chat, t.dataset.id, t.dataset.r); break;
    case 'rate-why': rateWhy(chat, t.dataset.id, t.dataset.why); break;
    case 'copy-msg': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m) copyText(m.text); break; }
    case 'open-editor':
      if (window.innerWidth <= 1000) $('#content').classList.add('wsfocus'); else $('#content').classList.remove('nows');
      setTab(chat, 'editor'); break;
    case 'tab': setTab(chat, t.dataset.tab); scheduleSave(); break;
    case 'file': ws.active = t.dataset.f; renderWorkspace(); break;
    case 'ftdir': {
      const set = closedOf(chat), d = t.dataset.d;
      if (set.has(d)) set.delete(d); else set.add(d);
      const tree = $('#ftree'); if (tree) tree.innerHTML = treeHTML(ws, allPaths(ws), set, projectName(chat));
      break;
    }
    case 'run': runPreview(chat); break;
    case 'copy-file': copyText(fileText(ws, ws.active)); break;
    case 'pv-refresh': ws.previewKey++; renderWorkspace(); break;
    case 'pv-clear': ws.pvStore = null; ws.previewKey++; scheduleSave(); renderWorkspace(); toast('The app starts fresh, with no saved data'); break;
    case 'pv-device': ws.device = t.dataset.d; $('#frameWrap').classList.toggle('mobile', ws.device === 'mobile'); $$('[data-act="pv-device"]').forEach(b => b.classList.toggle('on', b.dataset.d === ws.device)); scheduleSave(); break;
    case 'pv-open': openPreviewTab(chat); break;
    case 'slide': ws.slideIdx = +t.dataset.i; renderWorkspace(); break;
    case 'slide-prev': moveSlide(-1); break;
    case 'slide-next': moveSlide(1); break;
    case 'present': openPresent(); break;
    case 'present-next': moveSlide(1); break;
    case 'present-close': $('#present').classList.remove('open'); break;
    case 'dl-slides': download('slides.html', slidesDocument(ws.slides, ws.slidesTitle || 'Slides'), 'text/html;charset=utf-8'); break;
    case 'copy-doc': copyText(ws.doc); break;
    case 'dl-md': download('document.md', ws.doc, 'text/markdown;charset=utf-8'); break;
    case 'pdf-doc': if (ws.doc) printPdf(docDocument(ws.doc)); break;
    case 'pdf-slides': if (ws.slides.length) printPdf(slidesDocument(ws.slides, ws.slidesTitle || 'Slides')); break;
    case 'out-open': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.output) openOutput(chat, m); break; }
    case 'out-dl': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.output) downloadOutput(chat, m, t.dataset.fmt); break; }
    case 'g-sheet': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.output && m.output.kind === 'sheet') googleSheet(chat, outputOf(chat, m).sheet, t, m); break; }
    case 'g-sheet-ws': if (ws.sheet) googleSheet(chat, ws.sheet, t, null); break;
    case 'g-form': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.form) googleForm(chat, m, t); break; }
    case 'g-script': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.form) formScriptDialog(m.form); break; }
    case 'g-copy-form': { const m = chat.messages.find(x => x.id === t.dataset.id); if (m && m.form) copyText(GF.asText(m.form)); break; }
    case 'g-copy-script': if (gDlg.script) copyText(gDlg.script); break;
    case 'g-dl-xlsx': if (gDlg.sheet) { const sh = gDlg.sheet; exportFile(() => exportXlsx(sheetForExport(sh)), safeName(sh.title, 'spreadsheet') + '.xlsx'); } break;
    case 'g-fallback': { const f = gDlg.fallback; closeShare(); if (f) f(); break; }
    case 'dl-doc': if (ws.doc) exportFile(() => exportDocx(ws.doc, docTitle(ws.doc)), safeName(docTitle(ws.doc), 'document') + '.docx'); break;
    case 'dl-csv': if (ws.sheet) download('spreadsheet.csv', sheetCSV(ws.sheet), 'text/csv;charset=utf-8'); break;
    case 'add-row': if (ws.sheet) { ws.sheet.rows.push(ws.sheet.cols.map(c => c.type === 'num' ? 0 : '')); renderWorkspace(); scheduleSave(); } break;
  }
}

function onKey(e) {
  const presentOpen = $('#present').classList.contains('open');
  if (e.key === 'Escape' && $('#guardPop')) { closeGuardPop(true); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape' && !$('#bellPop').hidden) { openBell(false); $('#bellBtn').focus(); return; }
  if (e.key === 'Escape' && acctOpen()) { openAcct(false); $('#acctBtn').focus(); return; }
  if (e.key === 'Escape') {
    if (presentOpen) $('#present').classList.remove('open');
    else if ($('#settingsModal').classList.contains('open')) closeSettings();
    if ($('#menu').classList.contains('open')) { openModelMenu(false); $('#pickerBtn').focus(); }
    return;
  }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
  if ((presentOpen || (!typing && cur().ws.tab === 'slides')) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || (presentOpen && e.key === ' '))) {
    e.preventDefault(); moveSlide(e.key === 'ArrowLeft' ? -1 : 1);
  }
  if (e.key === 'Enter' && e.target && e.target.classList && e.target.classList.contains('sug')) send(e.target.dataset.text);
  if (e.key === 'Enter' && e.target && e.target.dataset && e.target.dataset.act === 'open-sample') e.target.click();
}

// ---------------------------------------------------------------- desktop app
// Forge for Windows: project folders, Git checkpoints and Undo, running commands, local AI
// and updates live in desktop-ui.js. In a browser it returns { enabled: false }.
function deskUI() {
  return createDesktopUI({
    esc: esc, ic: ic, toast: t => toast(t), user: hooks.user, cur: cur, chats: () => S.chats,
    rerunTab: chat => { if (isCur(chat) && chat.ws.tab === 'run') renderWorkspace(); },
    filesChanged: chat => { chat.ws.drafts = {}; if (isCur(chat)) renderWorkspace(); scheduleSave(); checkpointLater(chat, null); },
    fixError: text => {
      if (cur().running) { toast('Wait until the agent has finished'); return; }
      send('Fix this error:\n' + text.slice(0, 1500), { request: pastedErrorPrompt(text) });
    },
    msgChanged: (chat, m) => { const mm = m || (chat.running && chat.running.msg); if (mm) renderMsg(chat, mm); if (m) scheduleSave(); },
    showRun: chat => { if (isCur(chat) && chat.ws.tab !== 'run') setTab(chat, 'run'); },
    draftForgeMd: chat => deskDraftForgeMd(chat),
    modelsChanged: () => { fixModelChoice(); renderTop(); if ($('#settingsModal').classList.contains('open')) renderKeys(); },
    useModel: id => { S.modelId = id; fixModelChoice(); renderTop(); scheduleSave(); closeSettings(); toast(getModel().name + ' is selected'); }
  });
}
// FORGE.md for an opened folder (plan 9.5): the AI drafts it, the user saves it (desktop-ui.js).
function deskDraftForgeMd(chat) {
  if (chat.running || !isCur(chat)) return;
  const model = getModel();
  const am = { id: uid(), role: 'ai', kind: 'forgemd', model: model.id, modelLabel: modelLabel(model), live: true, steps: [], text: '', time: '' };
  chat.messages.push(am);
  launch(chat, am, new Ctx(chat, am, model, false), runForgeMd);
}
async function runForgeMd(ctx) {
  const chat = ctx.chat, m = ctx.msg;
  m.kind = 'forgemd'; m.text = ''; m.forge = null;
  const s1 = addStep(ctx, { label: 'Reading the project', detail: 'manifests, scripts, folders, .env.example and the code map' });
  const prompt = await DK.agent.forgeMdPrompt(chat);
  ctx.check();
  endStep(ctx, s1);
  const s2 = addStep(ctx, { label: 'Drafting FORGE.md', detail: 'Waiting for ' + sourceName(ctx.model) });
  m.streaming = true;
  const res = await streamModel(ctx, {
    system: DK.agent.forgeSystem, prompt: prompt,
    onOpen: () => { s2.detail = 'Thinking · ' + (ctx.modelLabel || ctx.model.name); renderMsg(chat, m); },
    onModel: label => { if (/^Thinking · /.test(s2.detail || '')) s2.detail = 'Thinking · ' + label; },
    onInfo: (label, detail) => { s2.detail = label + (detail ? ' · ' + detail : ''); renderMsg(chat, m); },
    onDelta: t => { m.text = t; renderMsg(chat, m); }
  });
  m.streaming = false; m.text = res.text;
  const draft = DK.agent.forgeDraftFrom(res.text);
  if (!draft || !draft.trim()) throw new Error('The answer had no complete FORGE.md in it. Try again, or switch model.');
  m.forge = { draft: draft, status: 'draft' };
  s2.detail = plural(lineCount(draft), 'line') + ' · waiting for you to save it';
  endStep(ctx, s2);
}
// "Open folder": an existing project on this computer becomes a Code chat linked to its folder.
async function deskOpenFolder() {
  let res;
  try { res = await DK.importFolder(); } catch (e) { toast('Couldn\'t open the folder: ' + e.message); return; }
  if (!res) return;
  const was = cur(), empty = was && !was.messages.length && !was.running && !was.ws.order.length ? was.id : null;
  const c = createChat('code'), paths = Object.keys(res.files).sort();
  c.title = res.title;
  c.ws.files = res.files; c.ws.order = paths;
  c.ws.active = ['README.md', 'index.html', 'src/App.jsx', 'src/App.tsx', 'src/main.js', 'main.py', 'app.py'].find(p => res.files[p] != null) || paths[0] || null;
  c.ws.tab = 'editor';
  DK.link(c, res.projectId);
  if (empty) { const i = S.chats.findIndex(x => x.id === empty); if (i >= 0) S.chats.splice(i, 1); }
  S.cur = c.id; renderAll(); openPane(); scheduleSave();
  toast('Opened ' + res.title + ' · ' + plural(paths.length, 'file') + (res.warning ? '. ' + res.warning : ''));
  if (res.files['FORGE.md'] == null && paths.length) deskDraftForgeMd(c);
}

// ---------------------------------------------------------------- agents
// The Agents view: every project and chat Forge is working on, what each is doing now, and the ones waiting
// for the person. Tasks started here run in the background while the person works on something else.
// On the website they run in this tab (closing it stops them, so Forge asks first); in the Windows app,
// while the app is open. A Web Lock is held while anything runs, which keeps a hidden tab or a minimized
// window from being frozen (Tauri's advice for WebView2, where background throttling can't be turned off).
const AG = { open: false, unseen: new Set(), timer: null, tick: null, release: null, draft: '', target: '', auto: true, err: '' };
const AG_ICON = { working: 'refresh', needs: 'alert', stopped: 'stop', done: 'check' };
function openAgents() {
  AG.open = true;
  $('#content').hidden = true; $('#agents').hidden = false;
  $('#sideAgents').classList.add('on');
  renderAgents();
  clearInterval(AG.tick); AG.tick = setInterval(() => { if (AG.open && S.chats.some(c => c.running)) renderAgentList(); }, 1000);
  const t = $('#agText'); if (t) t.focus();
}
function closeAgents() {
  if (!AG.open) return;
  const t = $('#agText'); if (t) AG.draft = t.value;
  AG.open = false; clearInterval(AG.tick);
  $('#agents').hidden = true; $('#content').hidden = false;
  $('#sideAgents').classList.remove('on');
}
function agentsSoon() { if (!AG.timer) AG.timer = setTimeout(() => { AG.timer = null; if (AG.open) renderAgentList(); }, 300); }
// Something started or stopped: the count on the sidebar row, the lock, and the view.
function agentsChanged() {
  const g = groupTasks(S.chats), el = $('#agCount');
  const needs = g.needs.length, working = g.working.length;
  if (el) {
    el.hidden = !needs && !working;
    el.className = 'ag-count' + (needs ? ' needs' : '');
    el.textContent = needs ? String(needs) : String(working);
    el.title = (working ? working + ' working' : '') + (working && needs ? ' · ' : '') + (needs ? needs + ' waiting for you' : '');
  }
  const busy = working > 0;
  if (busy && !AG.release && navigator.locks && navigator.locks.request) {
    const held = new Promise(r => { AG.release = r; });
    navigator.locks.request('forge-agents-working', () => held).catch(() => {});
  } else if (!busy && AG.release) { AG.release(); AG.release = null; }
  document.title = (AG.unseen.size && document.hidden ? '(' + AG.unseen.size + ') ' : '') + document.title.replace(/^\(\d+\) /, '');
  if (AG.open) agentsSoon();
}
// A task ended (done, paused, failed or waiting for approval): if the person was elsewhere, say so.
function agentsDone(chat) {
  const away = !isCur(chat) || document.hidden || AG.open;
  if (away) {
    AG.unseen.add(chat.id);
    const t = taskState(chat, false);
    if (t && !document.hidden) toast((chat.title === 'New chat' ? 'A task' : chat.title) + ': ' + (t.state === 'done' ? 'finished' : t.state === 'needs' ? (t.why === 'plan' ? 'the plan is ready' : 'needs you') : 'stopped'), 3500);
  }
  agentsChanged();
}
function seen(id) { if (AG.unseen.delete(id)) agentsChanged(); }
function agentsStart() {
  const text = ($('#agText').value || '').trim(), sel = $('#agTarget').value, auto = $('#agAuto').checked;
  AG.target = sel; AG.auto = auto;
  if (!text) { AG.err = 'Describe what to build or change first.'; renderAgents(); return; }
  let chat = sel ? S.chats.find(c => c.id === sel) : null;
  if (sel && (!chat || chat.readOnly)) { AG.err = 'That project is not here any more.'; renderAgents(); return; }
  if (chat && chat.running) { AG.err = 'Forge is already working on ' + chat.title + '. Pick another project, or wait until it finishes.'; renderAgents(); return; }
  if (!chat) chat = createChat('code');
  AG.err = ''; AG.draft = ''; $('#agText').value = '';
  send(text, { autoBuild: auto, quiet: true }, chat);
  renderHistory(); renderAgents();
  toast('Started: ' + (chat.title === 'New chat' ? clip(text, 40) : chat.title));
}
const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
function agCard(item) {
  const c = item.chat, t = item.task, last = [...c.messages].reverse().find(m => m.role === 'ai');
  const kind = chatKind(c), title = c.title === 'New chat' ? (kind === 'code' ? 'New project' : 'New chat') : c.title;
  const ctx = c.running, secs = ctx && ctx.startedAt ? fmtDur(Date.now() - ctx.startedAt) : (last && last.time) || '';
  const pill = t.state === 'working' ? 'Working' + (secs ? ' · ' + secs : '') : t.state === 'needs' ? (t.why === 'plan' ? 'Plan to approve' : t.why === 'paused' ? 'Paused' : 'Needs you')
    : t.state === 'stopped' ? 'Stopped' : 'Done' + (secs ? ' · ' + secs : '');
  const acts = [];
  if (t.state === 'working') acts.push('<button class="mini" data-act="ag-stop" data-id="' + c.id + '">' + ic('stop') + ' Stop</button>');
  if (t.state === 'needs' && t.why === 'plan' && last) acts.push('<button class="mini primary" data-act="ag-approve" data-id="' + c.id + '" data-msg="' + last.id + '">' + ic('check') + ' Approve and build</button>');
  if ((t.state === 'needs' && t.why !== 'plan') || t.state === 'stopped') { if (last) acts.push('<button class="mini primary" data-act="ag-continue" data-id="' + c.id + '" data-msg="' + last.id + '">' + ic('play') + ' Continue</button>'); }
  acts.push('<button class="mini" data-act="ag-open" data-id="' + c.id + '">' + ic('external') + ' Open</button>');
  const thumb = last && last.shot && !c.running ? shotURL(c, last) : '';
  return '<div class="ag-card st-' + t.state + (AG.unseen.has(c.id) ? ' new' : '') + '">' +
    (thumb ? '<button class="ag-shot" data-act="ag-open" data-id="' + c.id + '" title="Open ' + esc(title) + '"><img src="' + thumb + '" alt=""></button>' : '') +
    '<div class="ag-top"><span class="ag-ic">' + (t.state === 'working' ? '<span class="spin"></span>' : ic(AG_ICON[t.state])) + '</span>' +
      '<b class="ag-title" title="' + esc(title) + '">' + esc(title) + '</b><span class="ag-pill">' + esc(pill) + '</span></div>' +
    '<div class="ag-now">' + esc(t.text) + '</div>' +
    '<div class="ag-meta">' + ic(kind === 'code' ? 'code' : kind === 'paper' ? 'book' : 'sparkles') + '<span>' + (kind === 'code' ? 'Code' : kind === 'paper' ? 'Paper' : 'Agent') + '</span>' +
      (t.prog ? '<span>· ' + (t.state === 'working' ? 'Step ' + Math.min(t.prog.done + 1, t.prog.total) + ' of ' + t.prog.total + (t.prog.title ? ': ' + esc(clip(t.prog.title, 60)) : '')
        : t.prog.done + ' of ' + plural(t.prog.total, 'step') + ' done') + '</span>' : '') +
      (last && last.modelLabel ? '<span>· ' + esc(last.modelLabel) + '</span>' : '') + '</div>' +
    (t.prog ? '<div class="ag-bar"><i style="width:' + Math.round(100 * t.prog.done / t.prog.total) + '%"></i></div>' : '') +
    '<div class="ag-acts">' + acts.join('') + '</div></div>';
}
// The form is drawn when the view opens or a task starts; the list below it refreshes while tasks run.
function renderAgentList() {
  const box = $('#agList');
  if (!box || !AG.open) return;
  const g = groupTasks(S.chats);
  const sec = (label, list, empty) => '<section class="ag-sec"><h3>' + label + (list.length ? ' <span>' + list.length + '</span>' : '') + '</h3>' +
    (list.length ? '<div class="ag-grid">' + list.map(agCard).join('') + '</div>' : '<p class="ag-empty">' + empty + '</p>') + '</section>';
  box.innerHTML = sec('Waiting for you', g.needs, 'Nothing is waiting for you.') +
    sec('Working', g.working, 'Nothing is running. Start a task above, or send a message in any project.') +
    (g.recent.length ? sec('Finished today', g.recent, '') : '');
}
function renderAgents() {
  const box = $('#agents');
  if (!box || !AG.open) return;
  const typing = $('#agText'); if (typing) AG.draft = typing.value;
  const focus = document.activeElement && document.activeElement.id;
  const projects = S.chats.filter(c => c.mode === 'code' && !c.readOnly && mineChat(c) && c.ws.order.length);
  box.innerHTML = '<div class="ag-wrap">' +
    '<div class="ag-head"><div><h2>Agents</h2><p>' + (DK.enabled ? 'Forge works on several projects at once while the app is open, even minimized.' : 'Forge works on several projects at once while this tab is open. Closing the tab stops them.') +
      ' Start a task here and carry on with something else.</p></div><button class="icon-btn" data-act="agents-close" title="Close" aria-label="Close Agents">' + ic('x') + '</button></div>' +
    '<form class="ag-new" id="agNewForm"><textarea class="input" id="agText" rows="2" placeholder="Describe an app to build, or a change to one of your projects…" aria-label="New task">' + esc(AG.draft) + '</textarea>' +
      '<div class="ag-new-row"><select class="input" id="agTarget" aria-label="Project"><option value="">New project</option>' +
        projects.map(c => '<option value="' + c.id + '"' + (AG.target === c.id ? ' selected' : '') + (c.running ? ' disabled' : '') + '>' + esc(c.title) + (c.running ? ' (working)' : '') + '</option>').join('') + '</select>' +
        '<label class="gh-check" title="A new project starts with a plan. Forge can build it without waiting for you to approve it."><input type="checkbox" id="agAuto"' + (AG.auto ? ' checked' : '') + '>Build right away</label>' +
        '<span class="spacer"></span><span class="ag-model">' + esc(modelLabel(getModel())) + '</span><button class="btn primary" type="submit">' + ic('play') + 'Start</button></div>' +
      (AG.err ? '<div class="share-err">' + esc(AG.err) + '</div>' : '') + '</form><div id="agList"></div></div>';
  renderAgentList();
  if (focus === 'agText') { const t = $('#agText'); t.focus(); t.selectionStart = t.selectionEnd = t.value.length; }
}

// ---------------------------------------------------------------- screenshots
// A screenshot of the finished app goes with each build or change that has a preview (kept in this browser,
// engine/shots.js). The person can pin comments on it, or on a fresh screenshot of the preview; each comment
// says which element it is on, so any model can act on it, and they go back as one change.
const SHOT = { url: new Map(), data: new Map(), loading: new Set() };   // message id → data URL ('' = not here)
function shotURL(chat, m) {
  const url = SHOT.url.get(m.id);
  if (url !== undefined) return url;
  if (!SHOT.loading.has(m.id)) {
    SHOT.loading.add(m.id);
    getShot(m.id).then(s => { SHOT.url.set(m.id, s ? s.url : ''); if (s) SHOT.data.set(m.id, s); renderMsg(chat, m); });
  }
  return '';
}
function shotHTML(chat, m, user) {
  const url = shotURL(chat, m);
  if (!url) return '';
  const s = m.shot, pins = user && s.pins ? s.pins.map((p, i) => '<span class="shot-pin" style="left:' + (100 * p.x / s.w).toFixed(2) + '%;top:' + (100 * p.y / s.h).toFixed(2) + '%">' + (i + 1) + '</span>').join('') : '';
  const can = !user && !chat.readOnly && mineChat(chat);
  return '<figure class="shot-card' + (user ? ' u' : '') + '"><button class="shot-img" data-act="shot-open" data-id="' + m.id + '" title="' + (user ? 'See the comments' : 'Open the screenshot') + '"><span class="shot-in"><img src="' + url + '" alt="Screenshot of the preview">' + pins + '</span></button>' +
    (user ? '' : '<figcaption>' + ic('eye') + '<span>The app after this ' + (m.kind === 'run' ? 'build' : 'change') + '</span>' + (can ? '<button class="mini" data-act="shot-open" data-id="' + m.id + '">' + ic('note') + ' Comment on it</button>' : '') + '</figcaption>') + '</figure>';
}
// The end of a build or change: a screenshot of the result, from the preview on screen or one out of sight.
async function keepResultShot(ctx) {
  const chat = ctx.chat, m = ctx.msg;
  if (ctx.cancelled || chat.readOnly || !findEntry(chat.ws.files)) return;
  const st = addStep(ctx, { label: 'Taking a screenshot of the result', detail: '' });
  try {
    if (!checkFrame(ctx)) await bgOpen(ctx, false);
    ctx.check();
    const shot = await Promise.race([takeShot(ctx), new Promise(r => setTimeout(() => r(null), 20000))]);
    ctx.check();
    if (!shot) { st.detail = 'Skipped: the preview did not give one'; endStep(ctx, st); return; }
    SHOT.url.set(m.id, shot.url); SHOT.data.set(m.id, shot);
    m.shot = { w: shot.width, h: shot.height };
    putShot(m.id, shot);
    st.detail = 'Below. Click it to comment on what to change';
    endStep(ctx, st);
  } catch (e) {
    if (e === CANCEL || ctx.cancelled) { if (st.status === 'running') endStep(ctx, st, 'stopped'); throw e; }
    st.detail = 'Skipped'; endStep(ctx, st);
  }
}
// The viewer: { chat, msg (null for a fresh screenshot), shot, pins: [{ x, y, text }], view (only looking) }
let SV = null;
async function openShot(chat, id) {
  const m = chat.messages.find(x => x.id === id);
  if (!m || !m.shot) return;
  const s = SHOT.data.get(id) || await getShot(id);
  if (!s) { toast('This screenshot is kept only in the browser that took it.'); return; }
  const view = m.role === 'user' || chat.readOnly || !mineChat(chat);
  SV = { chat: chat, msg: id, shot: s, view: view, pins: m.role === 'user' && m.shot.pins ? m.shot.pins.map(p => Object.assign({}, p)) : [] };
  showShot();
}
async function commentOnPreview(chat) {
  if (!chat || chat.readOnly || !mineChat(chat)) return;
  const f = checkFrame({ chat: chat, pvBg: false });
  if (!f) { toast('Open the preview first.'); return; }
  toast('Taking a screenshot of the preview…', 2500);
  const shot = await Promise.race([takeShot({ chat: chat, pvBg: false }), new Promise(r => setTimeout(() => r(null), 20000))]);
  if (!shot) { toast('The preview did not give a screenshot. Reload it and try again.'); return; }
  SV = { chat: chat, msg: null, shot: shot, view: false, pins: [] };
  showShot();
}
function showShot() {
  const box = $('#shotView');
  box.hidden = false; document.body.classList.add('sv-open');
  renderShot();
  const close = box.querySelector('[data-act="sv-close"]'); if (close) close.focus();
}
function closeShot() { SV = null; const box = $('#shotView'); box.hidden = true; box.innerHTML = ''; document.body.classList.remove('sv-open'); }
function renderShot() {
  if (!SV) return;
  const s = SV.shot, busy = !!SV.chat.running, n = SV.pins.filter(p => p.text && p.text.trim()).length;
  const pin = (p, i) => '<span class="shot-pin" style="left:' + (100 * p.x / s.width).toFixed(2) + '%;top:' + (100 * p.y / s.height).toFixed(2) + '%">' + (i + 1) + '</span>';
  const row = (p, i) => '<li class="sv-row"><span class="shot-pin static">' + (i + 1) + '</span><div><div class="sv-where">' + esc(describePin(p, s)) + '</div>' +
    (SV.view ? '<div class="sv-text">' + esc(p.text || '') + '</div>' : '<textarea class="input" rows="2" data-i="' + i + '" placeholder="What should change here?">' + esc(p.text || '') + '</textarea>') + '</div>' +
    (SV.view ? '' : '<button class="icon-btn sm" data-act="sv-x" data-i="' + i + '" title="Remove this comment" aria-label="Remove comment ' + (i + 1) + '">' + ic('x') + '</button>') + '</li>';
  $('#shotView').innerHTML = '<div class="sv-box"><div class="sv-head"><div><h3 id="svTitle">' + (SV.view ? 'Screenshot' : 'Comment on the screenshot') + '</h3><p>' +
      (SV.view ? (SV.pins.length ? 'The comments sent with it.' : 'How the app looked.') : 'Click anything on the page to pin a comment on it. Forge gets each comment with the element under it.') + '</p></div>' +
      '<button class="icon-btn" data-act="sv-close" aria-label="Close">' + ic('x') + '</button></div>' +
    '<div class="sv-body"><div class="sv-img"><div class="sv-in' + (SV.view ? '' : ' pinnable') + '" id="svIn" style="max-width:' + Math.round(Math.min(1100, Math.max(480, s.width * 1.2))) + 'px"><img src="' + s.url + '" alt="Screenshot of the preview" draggable="false">' + SV.pins.map(pin).join('') + '</div></div>' +
      '<aside class="sv-side">' + (SV.pins.length ? '<ol class="sv-list">' + SV.pins.map(row).join('') + '</ol>' : '<p class="ag-empty">' + (SV.view ? 'No comments.' : 'No comments yet. Click on the screenshot where something should change.') + '</p>') +
      (SV.view ? '' : '<div class="sv-foot">' + (busy ? '<span class="rc-hint">Forge is working on this project. Send when it finishes.</span>' : '') +
        '<button class="btn primary" data-act="sv-send"' + (n && !busy ? '' : ' disabled') + '>' + ic('play') + (n ? 'Send ' + plural(n, 'comment') : 'Send') + '</button></div>') + '</aside></div></div>';
}
function sendShot() {
  if (!SV || SV.view) return;
  const chat = SV.chat, s = SV.shot, pins = SV.pins.filter(p => p.text && p.text.trim());
  if (!pins.length || chat.running) return;
  const text = pinsPrompt(pins, s);
  const shot = { url: s.url, width: s.width, height: s.height, map: s.map, pins: pins.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), text: p.text.trim().slice(0, 1000) })) };
  closeShot();
  if (!isCur(chat)) switchChat(chat.id);
  send(text, { quiet: true, shot: shot }, chat);
}
function initShotView() {
  const box = $('#shotView');
  box.addEventListener('click', e => {
    if (e.target === box) { closeShot(); return; }
    const inner = e.target.closest('#svIn');
    if (!inner || !SV || SV.view || e.target.closest('.shot-pin')) return;
    const img = inner.querySelector('img'), r = img.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = (e.clientX - r.left) / r.width * SV.shot.width, y = (e.clientY - r.top) / r.height * SV.shot.height;
    if (SV.pins.length >= 12) { toast('Up to 12 comments on one screenshot.'); return; }
    SV.pins.push({ x: x, y: y, text: '' });
    renderShot();
    const ta = box.querySelectorAll('.sv-list textarea'); if (ta.length) ta[ta.length - 1].focus();
  });
  box.addEventListener('input', e => {
    const ta = e.target.closest('textarea[data-i]');
    if (!ta || !SV) return;
    SV.pins[+ta.dataset.i].text = ta.value;
    const n = SV.pins.filter(p => p.text && p.text.trim()).length, b = box.querySelector('[data-act="sv-send"]');
    if (b) { b.disabled = !n || !!SV.chat.running; b.lastChild.textContent = n ? 'Send ' + plural(n, 'comment') : 'Send'; }
  });
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeShot(); } });
}

// ---------------------------------------------------------------- select code and ask
// Selected lines in the editor ("Ask Forge" or Ctrl+L) wait above the chat box until the next message,
// which carries them to the model as excerpts (engine/refs.js). Kept per chat for this visit only.
const REFS = new Map();
function refChip(r, act, i) {
  const tip = r.path + ', ' + (r.start === r.end ? 'line ' + r.start : 'lines ' + r.start + '–' + r.end) + (r.gone ? ' (changed since)' : '');
  return act === 'open-ref'
    ? '<button class="ref-chip" data-act="open-ref" data-path="' + esc(r.path) + '" data-start="' + r.start + '" data-end="' + r.end + '" title="Show ' + esc(tip) + '">' + ic('code') + '<span>' + esc(refLabel(r)) + '</span></button>'
    : '<span class="ref-chip" title="' + esc(tip) + '">' + ic('code') + '<span>' + esc(refLabel(r)) + '</span><button type="button" data-act="ref-x" data-i="' + i + '" aria-label="Remove ' + esc(refLabel(r)) + '">' + ic('x') + '</button></span>';
}
function renderRefs(chat) {
  const box = $('#compRefs');
  if (!box) return;
  const list = chat && chat.mode === 'code' && !chat.readOnly ? REFS.get(chat.id) || [] : [];
  box.hidden = !list.length;
  box.innerHTML = list.map((r, i) => refChip(r, 'x', i)).join('');
}
function askAbout(chat, path, s) {
  const ref = makeRef(path, s.doc, s.from, s.to);
  if (!ref || !isCur(chat)) return;
  REFS.set(chat.id, addRef(REFS.get(chat.id), ref));
  renderRefs(chat); updateComposer();
  if (window.innerWidth <= 1000) $('#content').classList.remove('wsfocus');   // a narrow screen shows one side at a time (openPane)
  const input = $('#input'); input.focus();
}
// A reference in a sent message: open its file and select the lines (where the code is now, if it moved).
function showLines(chat, path, start, end) {
  const ws = chat.ws;
  if (ws.files[path] == null) { toast(path + ' is no longer in the project.'); return; }
  const m = chat.messages.find(x => x.refs && x.refs.some(r => r.path === path && r.start === start && r.end === end));
  const ref = m ? relocate(m.refs.find(r => r.path === path && r.start === start && r.end === end), ws.files[path]) : { start: start, end: end };
  ws.active = path; ws.tab = 'editor';
  openPane(); renderTabs(); renderWorkspace();
  loadEditorMod().then(() => setTimeout(() => { if (ED && ED.chatId === chat.id && ED.path === path) ED.api.selectLines(ref.start, ref.end); }, 0));
  if (ref.gone) toast('That code has changed since. This shows the lines where it was.');
}

// ---------------------------------------------------------------- import a project, push to GitHub
// Import: a ZIP file or a GitHub repository becomes a new Code project (engine/importer.js, engine/github.js).
// Push: the project goes to GitHub as one new commit. The GitHub token stays on this device (the browser's
// storage, or Windows Credential Manager in the Windows app): the app talks to api.github.com itself, and
// Forge's server never sees the token.
const GH_STORE = 'forge.github', GH_LOGIN = 'forge.github.login';
const GH = { auth: null, view: '', back: '', busy: false, status: '', err: false, chatId: null, change: false, target: 'new', name: '', priv: true, repo: '', branch: '', message: '', confirm: null, result: null, job: 0 };
function ghOpts() {
  // Local checks only: a stand-in GitHub on this computer (tests/fake-github.mjs), never on the real site.
  try {
    const b = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && localStorage.getItem('forge.githubApi');
    if (b) return { base: b, raw: b + '/raw' };
  } catch (e) { /* no storage */ }
  return {};
}
async function ghAuth() {
  try {
    if (DK.enabled && DK.ghToken) {
      const token = await DK.ghToken.get();
      return token ? { token: token, login: localStorage.getItem(GH_LOGIN) || '' } : null;
    }
    const v = JSON.parse(localStorage.getItem(GH_STORE) || 'null');
    return v && v.token ? v : null;
  } catch (e) { return null; }
}
async function ghKeep(v) {
  if (DK.enabled && DK.ghToken) { await DK.ghToken.set(v.token); localStorage.setItem(GH_LOGIN, v.login); return; }
  localStorage.setItem(GH_STORE, JSON.stringify({ token: v.token, login: v.login }));
}
async function ghForget() {
  if (DK.enabled && DK.ghToken) await DK.ghToken.del().catch(() => {});
  try { localStorage.removeItem(GH_STORE); localStorage.removeItem(GH_LOGIN); } catch (e) { /* no storage */ }
}
const ghLink = (url, text) => (DK.enabled ? '<button type="button" class="kk-link" data-act="dk-open-url" data-url="' + esc(url) + '">' + text + '</button>' : '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + text + '</a>');
const ghBtnLink = (url, text, primary) => (DK.enabled ? '<button class="btn' + (primary ? ' primary' : '') + '" data-act="dk-open-url" data-url="' + esc(url) + '">' + text + '</button>'
  : '<a class="btn' + (primary ? ' primary' : '') + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + text + '</a>');
function renderGhBtn(chat) {
  const b = $('#ghBtn');
  if (b) b.hidden = !chat || chat.mode !== 'code' || !!chat.readOnly || !mineChat(chat) || !chat.ws.order.length;
}
function ghStatus(text, err) {
  GH.status = text || ''; GH.err = !!err;
  const el = $('#ghStatus') || $('#impStatus');
  if (el) { el.textContent = GH.status; el.classList.toggle('err', GH.err); }
}
function ghSetBusy(on) {
  GH.busy = on;
  $$('#shareBody button, #shareBody input, #shareBody textarea').forEach(el => { el.disabled = on; });
}

// ---- Import
async function openImport() {
  modalKind = 'import'; GH.status = ''; GH.err = false; GH.busy = false;
  $('#shareTitle').textContent = 'Import a project';
  $('#shareSub').textContent = 'Bring in code to keep building it with Forge.';
  GH.auth = await ghAuth();
  renderImport();
  $('#shareModal').classList.add('open');
  const i = $('#impUrl'); if (i) i.focus();
}
function renderImport() {
  if (modalKind !== 'import') return;
  $('#shareBody').innerHTML =
    '<div class="gh-sec"><h4>From GitHub</h4>' +
    '<form class="gh-row" id="impForm"><input class="input" id="impUrl" placeholder="github.com/owner/repo" aria-label="Link to a GitHub repository" autocomplete="off" spellcheck="false" required>' +
    '<button class="btn primary" type="submit">' + ic('github') + 'Import</button></form>' +
    '<p>' + (GH.auth ? 'Private repositories work too: you are connected as <b>@' + esc(GH.auth.login) + '</b>.' : 'Public repositories need nothing more. For a private one, <a href="#" data-act="gh-connect">connect GitHub</a> first.') +
    ' A link to a folder (…/tree/main/web) brings in just that folder.</p></div>' +
    '<div class="gh-sep"></div>' +
    '<div class="gh-sec"><h4>From a ZIP file</h4>' +
    '<label class="gh-drop" id="impDrop">' + ic('upload') + '<b>Choose a ZIP file</b><span>or drop it here · up to 50 MB</span><input type="file" id="impZip" accept=".zip,application/zip" hidden></label></div>' +
    '<p class="gh-note">Forge leaves out node_modules, build folders, images and other binary files, and secret files such as .env. A project keeps up to 500 files and 5 MB.' +
    (DK.enabled ? ' To keep images too, unzip it and use Open folder.' : '') + '</p>' +
    '<div class="gh-status' + (GH.err ? ' err' : '') + '" id="impStatus" role="status">' + esc(GH.status) + '</div>';
  const drop = $('#impDrop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) importZipFile(f); });
}
async function importZipFile(file) {
  if (GH.busy) return;
  if (!/\.zip$/i.test(file.name) && file.type !== 'application/zip') { ghStatus('That is not a ZIP file.', true); return; }
  if (file.size > 50e6) { ghStatus('That ZIP file is over 50 MB. Leave out node_modules and build folders, then zip it again.', true); return; }
  const job = ++GH.job;
  ghSetBusy(true); ghStatus('Reading ' + file.name + '…');
  try {
    const { default: JSZip } = await import('jszip');
    const r = await filesFromZip(await file.arrayBuffer(), JSZip, { onProgress: (d, n) => { if (job === GH.job) ghStatus('Reading files: ' + d + ' of ' + n); } });
    if (job !== GH.job || modalKind !== 'import') return;
    if (!Object.keys(r.files).length) throw new Error('Forge found no files it can use in it. ' + skippedNote(r.skipped));
    openImported({ title: file.name.replace(/\.zip$/i, '').replace(/[-_](main|master)$/i, ''), files: r.files, note: skippedNote(r.skipped) });
  } catch (e) {
    if (job !== GH.job) return;
    ghSetBusy(false); ghStatus((e && e.message) || String(e), true);
  }
}
async function importGitHub(input) {
  if (GH.busy) return;
  const target = parseRepo(input);
  if (!target) { ghStatus('That is not a link to a GitHub repository. Paste one like github.com/owner/repo.', true); return; }
  const job = ++GH.job;
  ghSetBusy(true); ghStatus('Reading ' + target.owner + '/' + target.repo + ' on GitHub…');
  try {
    const auth = await ghAuth();
    const r = await importRepo(ghClient(auth && auth.token, ghOpts()), target, { onProgress: (d, n) => { if (job === GH.job) ghStatus('Downloading files: ' + d + ' of ' + n); } });
    if (job !== GH.job || modalKind !== 'import') return;
    openImported({ title: r.title, files: r.files, note: skippedNote(r.skipped), link: r.link, from: target.owner + '/' + target.repo + (target.path ? '/' + target.path : '') });
  } catch (e) {
    if (job !== GH.job) return;
    ghSetBusy(false); ghStatus((e && e.message) || String(e), true);
  }
}
function openImported(o) {
  const was = cur(), empty = was && was.mode === 'code' && !was.messages.length && !was.running && !was.ws.order.length ? was.id : null;
  const c = createChat('code'), paths = Object.keys(o.files).sort();
  c.title = String(o.title || 'Imported project').slice(0, 80);
  c.ws.files = o.files; c.ws.order = paths; c.ws.active = firstFile(o.files); c.ws.tab = 'editor';
  if (o.link) c.ws.git = Object.assign({}, o.link, { msgs: 0 });
  if (empty) { const i = S.chats.findIndex(x => x.id === empty); if (i >= 0) S.chats.splice(i, 1); }
  GH.busy = false;
  closeShare();
  S.cur = c.id; renderAll(); openPane(); scheduleSave();
  toast('Imported ' + (o.from || c.title) + ' · ' + plural(paths.length, 'file') + (o.note ? '. ' + o.note : ''));
}

// ---- Push
async function openGitHub(view) {
  const chat = cur();
  const forPush = view !== 'connect';
  if (forPush && (!chat || chat.mode !== 'code' || chat.readOnly || !mineChat(chat))) return;
  modalKind = 'github';
  Object.assign(GH, { view: view || '', status: '', err: false, busy: false, result: null, confirm: null, change: false, chatId: forPush ? chat.id : null });
  GH.auth = await ghAuth();
  if (forPush) {
    const link = chat.ws.git;
    GH.name = repoName(chat.title === 'New chat' ? 'forge-project' : chat.title); GH.repo = ''; GH.branch = ''; GH.target = 'new'; GH.priv = true;
    GH.message = commitMessage(chat.messages.slice((link && link.msgs) || 0).filter(m => m.role === 'user').map(m => m.text), link ? 'Update from Forge' : 'First version, made with Forge');
  }
  $('#shareTitle').textContent = 'GitHub';
  $('#shareSub').textContent = !forPush ? 'Connect your GitHub account.' : chat.ws.git ? 'Send your changes to ' + chat.ws.git.owner + '/' + chat.ws.git.repo + '.' : 'Put this project in a GitHub repository.';
  renderGitHub();
  $('#shareModal').classList.add('open');
  const t = $('#ghToken'); if (t) t.focus();
}
function ghReadForm() {
  const v = id => { const el = $('#' + id); return el ? el.value : null; };
  if (v('ghName') != null) GH.name = v('ghName');
  if (v('ghRepo') != null) GH.repo = v('ghRepo');
  if (v('ghBranch') != null) GH.branch = v('ghBranch');
  if (v('ghMsg') != null) GH.message = v('ghMsg');
  const pr = $('#ghPriv'); if (pr) GH.priv = pr.checked;
}
function renderGitHub() {
  if (modalKind !== 'github') return;
  const chat = S.chats.find(c => c.id === GH.chatId);
  let h;
  if (!GH.auth || GH.view === 'connect' || !chat) h = ghConnectHTML();
  else if (GH.result) h = ghResultHTML(GH.result);
  else if (GH.confirm) h = ghConfirmHTML(GH.confirm);
  else h = ghWhoHTML() + ghPushHTML(chat);
  $('#shareBody').innerHTML = h + '<div class="gh-status' + (GH.err ? ' err' : '') + '" id="ghStatus" role="status">' + esc(GH.status) + '</div>';
}
function ghConnectHTML() {
  return '<div class="gh-sec"><p>Forge uses a token from your GitHub account. It stays on this device' + (DK.enabled ? ', in Windows Credential Manager,' : '') +
    ' and is never sent to Forge\'s server.</p>' +
    '<p>1. ' + ghLink('https://github.com/settings/personal-access-tokens/new', 'Create a fine-grained token') + ' on GitHub.<br>' +
    '2. Repository access: <b>All repositories</b>, or only the ones Forge may use.<br>' +
    '3. Permissions: <b>Contents</b>: Read and write. To let Forge make new repositories, also <b>Administration</b>: Read and write.<br>' +
    '4. Generate it and paste it here.</p>' +
    '<p>A ' + ghLink('https://github.com/settings/tokens/new?scopes=repo&description=Forge', 'classic token with the repo scope') + ' works too.</p>' +
    '<form class="gh-row" id="ghTokenForm"><input class="input" type="password" id="ghToken" placeholder="github_pat_… or ghp_…" aria-label="GitHub token" autocomplete="off" spellcheck="false" required>' +
    '<button class="btn primary" type="submit">Connect</button></form></div>';
}
function ghWhoHTML() {
  return '<div class="gh-who">' + ic('github') + '<span>Connected as <b>@' + esc(GH.auth.login || 'you') + '</b></span><span class="spacer"></span><button class="mini" data-act="gh-disconnect">Disconnect</button></div>';
}
function ghPushHTML(chat) {
  const link = chat.ws.git && !GH.change ? chat.ws.git : null;
  let h = '';
  if (link) {
    h += '<div class="gh-linked">' + ic('github') + ghLink(repoUrl(link, link.branch), esc(link.owner + '/' + link.repo + (link.root ? '/' + link.root : ''))) +
      '<span>· ' + esc(link.branch) + '</span><span class="spacer"></span><button class="mini" data-act="gh-change">Change</button></div>';
  } else {
    h += '<div class="gh-choice" role="radiogroup" aria-label="Where to push">' +
      '<label class="' + (GH.target === 'new' ? 'on' : '') + '"><input type="radio" name="ghTarget" value="new"' + (GH.target === 'new' ? ' checked' : '') + '>New repository</label>' +
      '<label class="' + (GH.target === 'existing' ? 'on' : '') + '"><input type="radio" name="ghTarget" value="existing"' + (GH.target === 'existing' ? ' checked' : '') + '>Existing repository</label></div>';
    h += GH.target === 'new'
      ? '<div class="gh-row"><input class="input" id="ghName" value="' + esc(GH.name) + '" aria-label="Name of the new repository" spellcheck="false"></div>' +
        '<label class="gh-check"><input type="checkbox" id="ghPriv"' + (GH.priv ? ' checked' : '') + '>Private: only you and people you add can see it</label>'
      : '<div class="gh-row"><input class="input" id="ghRepo" value="' + esc(GH.repo) + '" placeholder="owner/repo or a github.com link" aria-label="Repository" spellcheck="false"></div>' +
        '<div class="gh-row"><input class="input" id="ghBranch" value="' + esc(GH.branch) + '" placeholder="Branch (blank: its main branch)" aria-label="Branch" spellcheck="false"></div>';
  }
  h += '<div class="gh-sec"><h4>What changed</h4><textarea class="input gh-msg" id="ghMsg" aria-label="Commit message">' + esc(GH.message) + '</textarea></div>' +
    '<div class="gh-row"><span class="spacer" style="flex:1"></span><button class="btn primary" data-act="gh-push"' + (chat.running ? ' disabled title="Wait until Forge finishes"' : '') + '>' + ic('upload') + 'Push</button></div>' +
    '<p class="gh-note">' + (chat.running ? 'Forge is still working on this project: push when it is done. ' : '') +
      'Forge adds one commit and never rewrites history. It never pushes .env or other secret files, and it only deletes files it had and you deleted.</p>';
  return h;
}
function ghConfirmHTML(c) {
  const list = c.plan.replaced.slice(0, 5).map(p => '<b>' + esc(p) + '</b>').join(', ') + (c.plan.replaced.length > 5 ? ' and ' + (c.plan.replaced.length - 5) + ' more' : '');
  return '<div class="gh-warn">' + esc(c.plan.r.owner + '/' + c.plan.r.repo) + ' already has ' + plural(c.plan.replaced.length, 'file') + ' with the same name as this project\'s: ' + list +
    '. Pushing replaces ' + (c.plan.replaced.length === 1 ? 'it' : 'them') + ' in a new commit; GitHub keeps the old ' + (c.plan.replaced.length === 1 ? 'version' : 'versions') + ' in the history. Nothing is deleted.</div>' +
    '<div class="gh-row"><button class="btn" data-act="gh-back">Back</button><span class="spacer" style="flex:1"></span><button class="btn primary" data-act="gh-confirm">Replace and push</button></div>';
}
function ghResultHTML(r) {
  const where = '<b>' + esc(r.link.owner + '/' + r.link.repo) + '</b> on <b>' + esc(r.branch) + '</b>';
  const pulled = Object.keys(r.pulled.files).length + r.pulled.deleted.length;
  let text;
  if (r.mode === 'same') text = 'GitHub already has this version of the project, so there was nothing to push.';
  else if (r.mode === 'branch') text = 'GitHub has newer changes to the same ' + (r.conflicts.length === 1 ? 'file' : 'files') + ' (' + r.conflicts.slice(0, 4).map(esc).join(', ') + '), so Forge didn\'t overwrite them: it pushed your version to a new branch, ' +
    where + '. Open a pull request to compare the two and merge them. Your next pushes go to this branch.';
  else text = 'Pushed ' + plural(r.pushed, 'changed file') + (r.deleted ? ' and deleted ' + plural(r.deleted, 'file') : '') + ' to ' + where + '.';
  if (pulled) text += ' Forge also brought in ' + plural(pulled, 'change') + ' made on GitHub.';
  return '<div class="gh-done"><p>' + text + '</p><div class="gh-row">' +
    (r.compare ? ghBtnLink(r.compare, 'Open a pull request', true) : '') +
    ghBtnLink(r.url, 'View on GitHub', !r.compare) + '<span class="spacer" style="flex:1"></span><button class="btn" data-act="close-share">Done</button></div></div>';
}
async function ghConnect(token) {
  token = String(token || '').trim();
  if (!token || GH.busy) return;
  ghSetBusy(true); ghStatus('Checking the token with GitHub…');
  try {
    const u = await ghClient(token, ghOpts()).user();
    await ghKeep({ token: token, login: u.login });
    GH.auth = { token: token, login: u.login }; GH.view = ''; GH.busy = false; GH.status = ''; GH.err = false;
    toast('Connected to GitHub as @' + u.login);
    if (GH.back === 'import') { GH.back = ''; openImport(); return; }
    if (!GH.chatId) { closeShare(); return; }
    renderGitHub();
  } catch (e) {
    ghSetBusy(false); ghStatus((e && e.message) || String(e), true);
  }
}
async function ghPush(confirmed) {
  const chat = S.chats.find(c => c.id === GH.chatId);
  if (!chat || GH.busy || !GH.auth) return;
  if (chat.running) { ghStatus('Wait until Forge finishes working on this project, then push.', true); return; }
  if (!confirmed) ghReadForm();
  const ws = chat.ws, gh = ghClient(GH.auth.token, ghOpts());
  let owner = null;
  ghSetBusy(true);
  try {
    let plan = confirmed && GH.confirm ? GH.confirm.plan : null;
    if (!plan) {
      let repo, branch = null;
      if (ws.git && !GH.change) ({ owner, repo, branch } = ws.git);
      else if (GH.target === 'new') {
        const name = repoName(GH.name);
        ghStatus('Making ' + name + ' on GitHub…');
        let made;
        try { made = await gh.createRepo(name, GH.priv, 'Made with Forge'); } catch (e) {
          if (e.status === 422) throw new Error('You already have a repository called ' + name + '. Pick another name, or choose Existing repository.');
          if (e.status === 403 || e.status === 404) throw new Error('Your token can\'t make repositories. Make one at github.com/new and choose Existing repository, or give the token Administration: Read and write.');
          throw e;
        }
        owner = made.owner.login; repo = made.name; branch = made.default_branch || null;
        GH.target = 'existing'; GH.repo = owner + '/' + repo;   // a retry goes to the repository just made
      } else {
        const t = parseRepo(GH.repo);
        if (!t) throw new Error('Write the repository like owner/repo, or paste its github.com link.');
        owner = t.owner; repo = t.repo; branch = GH.branch.trim() || t.branch || null;
      }
      ghStatus('Comparing with GitHub…');
      plan = await planPush(gh, { owner: owner, repo: repo, branch: branch, link: ws.git, files: ws.files });
      if (!plan.linked && plan.replaced.length) {
        GH.confirm = { plan: plan }; GH.busy = false; GH.status = ''; GH.err = false; renderGitHub(); return;
      }
    }
    ghStatus(plan.mode === 'branch' ? 'GitHub changed the same files: pushing to a new branch…' : plan.mode === 'same' ? 'Checking…' : 'Pushing ' + plural(plan.changes.length + plan.deletes.length, 'change') + '…');
    const res = await applyPush(gh, plan, GH.message);
    // What GitHub changed and Forge didn't comes into the project.
    Object.keys(res.pulled.files).forEach(p => { ws.files[p] = res.pulled.files[p]; if (!ws.order.includes(p)) ws.order.push(p); });
    res.pulled.deleted.forEach(p => { delete ws.files[p]; ws.order = ws.order.filter(x => x !== p); if (ws.active === p) ws.active = firstFile(ws.files); });
    ws.git = Object.assign({}, res.link, { msgs: chat.messages.length });
    res.conflicts = plan.conflicts;
    Object.assign(GH, { result: res, confirm: null, change: false, busy: false, status: '', err: false });
    scheduleSave();
    if (isCur(chat)) renderWorkspace();
    renderGitHub();
  } catch (e) {
    GH.confirm = null; GH.busy = false;
    if (e && e.code === 'token') { GH.view = 'connect'; renderGitHub(); }
    else renderGitHub();
    let msg = (e && e.message) || String(e);
    // Someone else's repository (an imported public one, say): no token setting helps.
    if (e && e.code === 'no_push' && owner && owner.toLowerCase() !== String(GH.auth && GH.auth.login).toLowerCase())
      msg = 'This repository belongs to ' + owner + ', and your account can\'t push to it. Press Change and push to a new repository of your own, or fork it on GitHub and push to your fork.';
    ghStatus(msg, true);
  }
}

// ---------------------------------------------------------------- start-up
// Sample chats: played back without AI, labelled Sample.
const SAMPLE_MODEL = { id: 'sample', mode: 'sample', name: 'Sample', speed: 1 };
async function addSample(mode, text, secs) {
  const c = createChat(mode);
  c.title = 'Sample · ' + text;
  c.messages.push({ id: uid(), role: 'user', text: text });
  const am = { id: uid(), role: 'ai', model: 'sample', modelLabel: 'Sample', live: false, steps: [], text: '', time: secs || '' };
  c.messages.push(am);
  await runSim(new Ctx(c, am, SAMPLE_MODEL, true), text);
  return c;
}
async function seed() {
  await addSample('agent', 'Make a pitch deck on the EV market in India', '26s');
  await addSample('code', 'Build a to-do app with filters', '19s');
  const start = createChat('code');
  S.cur = start.id;
}
function loadState() {
  const saved = hooks.initial;
  if (!saved || !Array.isArray(saved.chats) || !saved.chats.length) return false;
  S.chats = saved.chats.map(c => {
    c.ws = Object.assign(newWS(c.mode), c.ws || {}, { drafts: {}, pvErrors: [] });
    if (!Array.isArray(c.ws.changed)) c.ws.changed = [];
    c.messages.forEach(m => {
      if (m.role !== 'ai') return;
      m.streaming = false;
      // A run still "running" when the app opens was cut off (section 8.4): show it as paused.
      if (m.run && m.run.status === 'running') {
        const at = Math.min(m.run.current, m.run.steps.length - 1) + 1;
        m.run.status = 'paused';
        m.run.paused = { code: 'interrupted', message: m.run.current >= m.run.steps.length ? 'The page was closed during the final checks.' : 'The page was closed while step ' + at + ' was running.' };
        m.run.steps.forEach(x => { if (x.status === 'running') x.status = 'todo'; });
        interruptedRuns.push(m.run);
      }
      (m.steps || []).forEach(s => { if (s.status === 'running') { s.status = 'stopped'; m.note = m.note || 'This run was interrupted when the page closed.'; } });
      if (((m.kind === 'paper' && m.paper && m.paper.stage !== 'done') || (m.kind === 'paper-check' && m.check && m.check.stage !== 'done')) && !m.error && !m.paused) {
        m.note = null;
        m.paused = { code: 'interrupted', message: 'The page was closed while the paper was being written. What was written is kept.' };
      }
    });
    return c;
  });
  S.modelId = saved.modelId === 'forge-test' ? 'forge:mock' : (saved.modelId || 'forge:auto');
  fixModelChoice();
  S.cur = S.chats.some(c => c.id === saved.cur) ? saved.cur : S.chats[0].id;
  return true;
}
async function init() {
  const st = document.createElement('style'); st.textContent = SLIDE_CSS + DOC_CSS; document.head.appendChild(st);
  $$('[data-i]').forEach(el => { el.outerHTML = ic(el.dataset.i); });
  let theme = readJSON('forge.theme', null);
  applyTheme(theme === 'light' ? 'light' : 'dark');
  DK = deskUI();   // before loadState(): the model menu needs the desktop's own server
  if (!loadState()) { await seed(); S.modelId = 'forge:auto'; fixModelChoice(); saveState(); }
  $('#sideUser').textContent = hooks.user.email;
  $('#sideUser').title = hooks.user.email;
  $('#acctBtn').setAttribute('aria-label', 'Settings and account: ' + hooks.user.email);
  $('#acctMenu').addEventListener('keydown', acctKey);
  $('#palQ').addEventListener('input', () => { PAL.sel = 0; renderPalette(); });
  $('#palQ').addEventListener('keydown', palKey);
  $('#palList').addEventListener('mousemove', e => { const it = e.target.closest('.pal-item'); if (it && +it.dataset.i !== PAL.sel) { PAL.sel = +it.dataset.i; $$('#palList .pal-item').forEach(x => { const on = +x.dataset.i === PAL.sel; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); }); } });
  $('#palList').addEventListener('click', e => { const it = e.target.closest('.pal-item'); if (it) palOpen(+it.dataset.i); });
  $('#palette').addEventListener('mousedown', e => { if (e.target.id === 'palette') closePalette(); });
  $('#rowMenu').addEventListener('keydown', rowMenuKey);
  $('#history').addEventListener('scroll', () => closeRowMenu());
  window.addEventListener('resize', () => closeRowMenu());
  pollBell(true);
  BELL.timer = setInterval(() => { if (!document.hidden) pollBell(); }, 60000);
  window.addEventListener('resize', () => { if (!$('#bellPop').hidden) placeBell(); });
  if (isMac) { $('#sideSearch').title = 'Search (⌘K)'; $('#sideSearch').setAttribute('aria-keyshortcuts', 'Meta+K'); }
  // The account at the bottom of the sidebar: an initial, the email, and badges for the role and saving.
  const who = hooks.user;
  const role = who.local ? ['local', 'This PC'] : who.role === 'admin' ? ['admin', 'Admin'] : ['plan', who.plan === 'pro' ? 'Pro' : 'Free'];
  $('#sideAvatar').innerHTML = who.local ? ic('monitor') : esc((who.email || '?').trim().charAt(0).toUpperCase());
  $('#sideAvatar').dataset.kind = role[0];
  $('#sideRole').textContent = role[1];
  $('#sideRole').dataset.kind = role[0];
  $('#sideRole').hidden = false;
  // The admin console is a web page on the Forge server; the desktop app links only to its own settings.
  if (hooks.user.role === 'admin' && !DK.enabled && $('#sideAdmin')) $('#sideAdmin').hidden = false;
  if (canTeams() && $('#sideTeams')) $('#sideTeams').hidden = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { pollBell(true); agentsChanged(); }
    if (document.visibilityState !== 'visible' || !catalog.loaded || Date.now() - (catalog.loadedAt || 0) <= 60000) return;
    loadCatalog().then(() => { loadShared(); loadTeams().then(teamPull); if (sharedOpen && S.cur === sharedOpen.id) openShared(sharedOpen.id); });
  });
  const linked = () => {
    const m = /^#share\/([0-9a-f-]{36})$/i.exec(location.hash); if (m && S.cur !== m[1]) openShared(m[1]);
    const j = /^#join\/([A-Za-z0-9-]{4,40})$/.exec(location.hash);
    if (j) { history.replaceState(null, '', location.pathname + location.search); openJoin(j[1]); }
  };
  window.addEventListener('hashchange', linked);
  // The edit box of a sent message: Enter runs it again, Shift+Enter is a new line, Escape cancels.
  document.addEventListener('keydown', e => {
    if (e.target.id !== 'uEditText') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelEditMsg(cur()); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); rerunEdited(cur(), e.target.form.dataset.id, e.target.value); }
  });
  // Fields on live-app cards keep their values in the card's data model.
  const a2Bind = e => { const el = e.target.closest && e.target.closest('[data-a2-bind]'); if (el) a2Field(cur(), el); };
  document.addEventListener('input', a2Bind);
  document.addEventListener('change', a2Bind);
  document.addEventListener('input', e => {
    if (e.target.id !== 'uEditText') return;
    if (EDITING) EDITING.text = e.target.value;
    e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 320) + 'px';
  });
  document.addEventListener('submit', e => {
    const id = e.target.id;
    if (id === 'shareForm') { e.preventDefault(); shareAdd($('#shareEmail').value); }
    else if (id === 'teamCreateForm') { e.preventDefault(); teamCreate($('#teamName').value); }
    else if (id === 'teamJoinForm') { e.preventDefault(); teamJoin($('#teamCode').value); }
    else if (id === 'teamRenameForm') { e.preventDefault(); teamRename($('#teamRename').value); }
    else if (id === 'impForm') { e.preventDefault(); importGitHub($('#impUrl').value); }
    else if (id === 'agNewForm') { e.preventDefault(); agentsStart(); }
    else if (id === 'rcNoteForm') { e.preventDefault(); saveNote(cur(), e.target.dataset.id, +e.target.dataset.i, $('#rcNoteText').value); }
    else if (id === 'uEditForm') { e.preventDefault(); rerunEdited(cur(), e.target.dataset.id, $('#uEditText').value); }
    else if (id === 'ghTokenForm') { e.preventDefault(); ghConnect($('#ghToken').value); }
  });
  document.addEventListener('change', e => {
    const sel = e.target.closest('[data-team-role]'); if (sel) teamSetRole(sel.dataset.user, sel.value, sel);
    if (e.target.id === 'impZip' && e.target.files && e.target.files[0]) importZipFile(e.target.files[0]);
    if (e.target.id === 'psFiles' && e.target.files.length) psAddFiles([...e.target.files]);
    if (e.target.id === 'pcFile' && e.target.files[0]) pcRead(e.target.files[0]);
    if (e.target.id === 'psNotes' && e.target.files.length) psAddNotes([...e.target.files]);
    if (e.target.id === 'psOnly') { const s = cur().ws.paperSources; if (s) { s.only = e.target.checked; scheduleSave(); } }
    if (e.target.name === 'ghTarget') { ghReadForm(); GH.target = e.target.value; renderGitHub(); }
  });
  if (DK.enabled) DK.init();
  let narrow = window.innerWidth < 760;
  if (narrow) $('#app').classList.add('nosb');
  window.addEventListener('resize', () => {
    const n = window.innerWidth < 760;
    if (n !== narrow) { narrow = n; $('#app').classList.toggle('nosb', n); }
  });

  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  const input = $('#input');
  input.addEventListener('input', () => { autosize(); showCompErr(''); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!cur().running) send(input.value); }
  });
  $('#wsBody').addEventListener('input', e => {
    const inp = e.target.closest('[data-cell]'); if (!inp) return;
    const chat = cur(), sh = chat.ws.sheet; if (!sh || chat.readOnly || lockedByOther(chat)) return;
    const rc = inp.dataset.cell.split(',').map(Number), col = sh.cols[rc[1]], v = inp.value;
    sh.rows[rc[0]][rc[1]] = col.type === 'num' ? (v.trim() === '' ? '' : numOr0(v)) : v;
    updateSheet(chat); scheduleSave();
  });
  $('#wsBody').addEventListener('change', e => {
    const sel = e.target.closest('[data-change="file"]');
    if (sel) { cur().ws.active = sel.value; renderWorkspace(); }
  });
  $('#compHint').addEventListener('change', e => {
    if (e.target.id !== 'paperVenue' && e.target.id !== 'paperStyle') return;
    const chat = cur(); if (chat.readOnly) return;
    if (e.target.id === 'paperStyle') { chat.ws.paperStyle = e.target.value; scheduleSave(); return; }
    chat.ws.paperVenue = e.target.value; scheduleSave(); updateComposer();
  });
  $('#messages').addEventListener('change', e => {
    const sel = e.target.closest('[data-change="run-template"]'); if (!sel) return;
    const chat = cur(), m = chat.messages.find(x => x.id === sel.dataset.id);
    if (!chat.readOnly && m && m.run && m.run.status === 'planning') { m.run.template = sel.value; scheduleSave(); }
  });
  window.addEventListener('message', onPreviewMessage);
  initShotView();
  window.addEventListener('beforeunload', e => {
    saveState();
    // On the website the work runs in this tab: closing it stops every task (the Windows app keeps its own window).
    if (!DK.enabled && S.chats.some(c => c.running)) { e.preventDefault(); e.returnValue = ''; }
  });
  interruptedRuns.forEach(r => serverRun(r, () => hooks.api.patchRun(r.id, { status: 'paused', paused_reason: 'interrupted', current_step: Math.min(r.current, 30) })));
  if (interruptedRuns.length) scheduleSave();
  renderAll();
  input.focus();
  loadCatalog().then(() => { loadShared(); linked(); loadTeams().then(teamPull); });
  watchLive();
  window.addEventListener('online', () => { loadCatalog(); });
}
init();
return { toast: (t, ms) => toast(t, ms), state: S };
}
