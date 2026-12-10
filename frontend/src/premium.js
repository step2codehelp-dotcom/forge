// The home page ("Molten"). Everything the classic home page does (icons, the Try and Download
// buttons, the download modal, the mobile menu, copy buttons, the year) comes from home.js, which
// looks the same elements up by id. This file adds the motion: sparks, the app at work in the hero,
// the tilting product frame, card spotlights, counters, the lit-word manifesto and reveal on scroll.
import './home.js';
import { sparks } from './sparks.js';
import { playDemo } from './demo.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------------------------------------------------------------- reveal on scroll
if ('IntersectionObserver' in window && !reduce) {
  document.documentElement.classList.add('rv');
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { rootMargin: '0px 0px -10% 0px' });
  document.querySelectorAll('[data-reveal]').forEach(el => io.observe(el));
}

// ---------------------------------------------------------------- sparks rising off the forge (sparks.js)
document.querySelectorAll('[data-sparks]').forEach(c => sparks(c, { density: c.closest('.final') ? 0.8 : 1 }));

// ---------------------------------------------------------------- the app at work in the hero (demo.js)
const demo = document.querySelector('[data-demo]');
if (demo) playDemo(demo);

// ---------------------------------------------------------------- scroll-linked effects: product tilt, lit words
const frameEl = document.getElementById('frame');
const quote = document.querySelector('[data-words]');
let words = [];
if (quote && !reduce) {
  // Wrap each word in a span (inside <em> too), so the sentence can light up as it scrolls past.
  const wrap = node => {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(part => {
          if (!part) return;
          if (/^\s+$/.test(part)) { frag.append(part); return; }
          const s = document.createElement('span'); s.className = 'w'; s.textContent = part; frag.append(s);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1) wrap(n);
    });
  };
  wrap(quote);
  quote.classList.add('words');
  words = [...quote.querySelectorAll('.w')];
}

let ticking = false;
function onScroll() {
  ticking = false;
  const vh = window.innerHeight;
  if (frameEl) {
    const top = frameEl.getBoundingClientRect().top;
    const p = clamp((vh * 0.95 - top) / (vh * 0.7), 0, 1);
    frameEl.style.setProperty('--tilt', (16 * (1 - p)).toFixed(2) + 'deg');
    frameEl.style.setProperty('--sc', (0.95 + 0.05 * p).toFixed(4));
  }
  if (words.length) {
    const r = quote.getBoundingClientRect();
    const p = clamp((vh * 0.85 - r.top) / (r.height + vh * 0.3), 0, 1);
    const lit = Math.round(p * words.length);
    words.forEach((w, i) => w.classList.toggle('lit', i < lit));
  }
}
if (!reduce && (frameEl || words.length)) {
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();
}

// ---------------------------------------------------------------- card spotlight follows the pointer
document.querySelectorAll('[data-spot]').forEach(el => el.addEventListener('pointermove', e => {
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', (e.clientX - r.left) + 'px');
  el.style.setProperty('--my', (e.clientY - r.top) + 'px');
}));

// ---------------------------------------------------------------- numbers count up once
if (!reduce && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    io.unobserve(en.target);
    const el = en.target, end = Number(el.dataset.count), suffix = el.dataset.suffix || '';
    const t0 = performance.now(), dur = 1600;
    const step = now => {
      const t = clamp((now - t0) / dur, 0, 1);
      el.textContent = Math.round(end * (1 - Math.pow(1 - t, 3))) + suffix;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), { threshold: 0.6 });
  document.querySelectorAll('[data-count]').forEach(el => { el.textContent = '0' + (el.dataset.suffix || ''); io.observe(el); });
}
