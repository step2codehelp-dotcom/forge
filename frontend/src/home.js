// Home page: icons, the Try and Download buttons, the mobile menu and small touches.
import { markSVG } from './brand.js';

const ICONS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  windows: '<path d="M3 5.5 10.5 4.4v7.1H3zM12 4.2 21 3v8.5h-9zM3 12.5h7.5v7.1L3 18.5zM12 12.5h9V21l-9-1.2z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14 9l2 2"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  terminal: '<path d="m4 17 6-6-6-6M12 19h8"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  pause: '<circle cx="12" cy="12" r="10"/><path d="M10 9v6M14 9v6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  cloud: '<path d="M17.5 19H7a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4.5 4.5 0 0 1-1.5 9z"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>'
};
const FILLED = new Set(['windows', 'play']);
document.querySelectorAll('[data-i]').forEach(el => {
  const name = el.dataset.i;
  el.outerHTML = '<svg class="i' + (FILLED.has(name) ? ' fill' : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
});
document.querySelectorAll('[data-mark]').forEach(el => { el.innerHTML = markSVG(); });

// ---------------------------------------------------------------- signed in already? the buttons open the app
let signedIn = false;
// The cached user is kept and removed with the session (the desktop app keeps the token itself
// in Windows Credential Manager, so it isn't in localStorage there).
try { signedIn = !!(localStorage.getItem('forge.refresh') || localStorage.getItem('forge.user')); } catch (e) { signedIn = false; }
if (signedIn) {
  document.querySelectorAll('a[data-try]').forEach(a => { a.href = '/app/'; });
  document.querySelectorAll('[data-try-label]').forEach(s => { s.textContent = 'Open the app'; });
  document.getElementById('navSignIn').hidden = true;
}

// ---------------------------------------------------------------- Download for Windows
// Set VITE_DESKTOP_DOWNLOAD_URL to the installer, for example
// https://github.com/OWNER/REPO/releases/latest/download/Forge-Setup.exe
const DOWNLOAD_URL = (import.meta.env.VITE_DESKTOP_DOWNLOAD_URL || '').trim();
const VERSION = (import.meta.env.VITE_DESKTOP_VERSION || '').trim();
const modal = document.getElementById('dlModal');
let lastFocus = null;
function openModal() {
  lastFocus = document.activeElement;
  modal.hidden = false;
  requestAnimationFrame(() => modal.classList.add('open'));
  modal.querySelector('a, button').focus();
}
function closeModal() {
  modal.classList.remove('open');
  setTimeout(() => { modal.hidden = true; }, 160);
  if (lastFocus) lastFocus.focus();
}
modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

document.querySelectorAll('[data-download]').forEach(a => {
  if (DOWNLOAD_URL) {
    a.href = DOWNLOAD_URL;
    a.setAttribute('download', '');
    a.rel = 'noopener';
  } else {
    a.addEventListener('click', e => { e.preventDefault(); openModal(); });
  }
});
if (DOWNLOAD_URL) {
  document.body.classList.add('dl-ready');
  const status = document.getElementById('dlStatus');
  if (status) status.textContent = VERSION ? 'Version ' + VERSION : 'Ready to download';
}
if (VERSION) document.getElementById('dlMeta').textContent = 'Version ' + VERSION + ' · Windows 10 and 11 · 64-bit · free during the beta';
if (!/Windows/i.test(navigator.userAgent)) {
  const os = document.getElementById('dlOs');
  os.hidden = false;
  os.textContent = /Android|iPhone|iPad/i.test(navigator.userAgent)
    ? 'The desktop app is for Windows PCs. On this device, use Forge in your browser.'
    : 'The desktop app is for Windows. Mac and Linux come later; the browser version works everywhere today.';
}

// ---------------------------------------------------------------- nav: mobile menu, rule on scroll
const nav = document.getElementById('nav');
const toggle = document.getElementById('navToggle');
toggle.addEventListener('click', () => {
  const open = nav.classList.toggle('menu-open');
  toggle.setAttribute('aria-expanded', String(open));
});
document.querySelectorAll('#navLinks a').forEach(a => a.addEventListener('click', () => {
  nav.classList.remove('menu-open'); toggle.setAttribute('aria-expanded', 'false');
}));
const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 8);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

// ---------------------------------------------------------------- copy buttons
document.querySelectorAll('[data-copy]').forEach(btn => btn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(btn.dataset.copy);
    btn.classList.add('copied');
    setTimeout(() => btn.classList.remove('copied'), 1400);
  } catch (e) { /* clipboard blocked: nothing to do */ }
}));

// ---------------------------------------------------------------- reveal on scroll
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.logos-row, .cell, .mode, .steps li, .table-card, .dl, .faq details').forEach(el => {
    el.classList.add('reveal'); io.observe(el);
  });
}

document.getElementById('year').textContent = new Date().getFullYear();
