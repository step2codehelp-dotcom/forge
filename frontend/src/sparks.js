// Ember sparks rising off a forge, drawn on a <canvas>. Used by the home page and the sign-in screen.
//
// Each spark is born hot (white gold), cools through gold and orange to a dull red, and fades. Three
// depths: far sparks are small and slow, near ones large, soft and few. Every few seconds a burst
// flies up as if from a hammer strike. Sparks lean away from the pointer. The loop pauses when the
// canvas is off screen or the tab is hidden, and nothing runs for people who ask for reduced motion.

const HEAT = [ // temperature 1 (hot) → 0 (cold)
  [255, 247, 224], [252, 228, 170], [246, 200, 121], [250, 160, 86], [255, 118, 62], [214, 74, 40], [150, 46, 28]
];
const BUCKETS = 24;

function heatColor(t) {
  const x = (1 - Math.min(1, Math.max(0, t))) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(x)), f = x - i;
  return HEAT[i].map((c, k) => Math.round(c + (HEAT[i + 1][k] - c) * f));
}

// One soft glow sprite per temperature step, so a frame draws images instead of building gradients.
let SPRITES = null;
function sprites() {
  if (SPRITES) return SPRITES;
  SPRITES = [];
  for (let b = 0; b < BUCKETS; b++) {
    const [r, g, bl] = heatColor(b / (BUCKETS - 1));
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const grd = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(' + r + ',' + g + ',' + bl + ',1)');
    grd.addColorStop(0.18, 'rgba(' + r + ',' + g + ',' + bl + ',.55)');
    grd.addColorStop(0.45, 'rgba(' + r + ',' + g + ',' + bl + ',.12)');
    grd.addColorStop(1, 'rgba(' + r + ',' + g + ',' + bl + ',0)');
    x.fillStyle = grd; x.fillRect(0, 0, 64, 64);
    SPRITES.push({ c, rgb: r + ',' + g + ',' + bl });
  }
  return SPRITES;
}

const rand = (a, b) => a + Math.random() * (b - a);

/**
 * Starts sparks on a canvas that fills its parent.
 * opts.from: [x0, x1] the share of the width where sparks are born (default the middle 70%).
 * opts.density: sparks per 10,000 px² (default 1).
 * opts.bursts: false turns off the hammer-strike bursts.
 * Returns a function that stops it for good.
 */
export function sparks(canvas, opts) {
  const o = Object.assign({ from: [0.12, 0.88], density: 1, bursts: true }, opts || {});
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const S = sprites();
  const host = canvas.parentElement || canvas;
  let w = 0, h = 0, parts = [], want = 0, raf = 0, last = 0, t = 0, nextBurst = 2.5, visible = false, dead = false;
  const ptr = { x: -1e4, y: -1e4, on: false };

  function spawn(p, burst) {
    p = p || {};
    const layer = burst ? 1 : Math.random() < 0.62 ? 0 : Math.random() < 0.8 ? 1 : 2;
    p.layer = layer;
    p.burst = !!burst;
    if (burst) {
      p.x = burst.x; p.y = burst.y;
      const a = -Math.PI / 2 + rand(-0.75, 0.75), sp = rand(3.5, 8.5);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.r = rand(1, 1.9); p.max = rand(1, 2); p.heat = 1;
    } else {
      const fresh = p.x === undefined;   // the first fill spreads sparks over the whole canvas
      p.x = w * rand(o.from[0], o.from[1]);
      p.y = fresh ? rand(0, h) : h + rand(4, 40);
      p.vx = rand(-0.15, 0.15);
      p.vy = -[rand(0.25, 0.55), rand(0.55, 1.1), rand(0.9, 1.6)][layer];
      p.r = [rand(0.75, 1.25), rand(1.2, 2.1), rand(2.6, 4.2)][layer];
      p.max = [rand(9, 16), rand(6, 11), rand(4, 8)][layer];
      p.heat = rand(0.55, 1);
    }
    p.age = p.burst ? 0 : (p.y < h ? rand(0, p.max * 0.6) : 0);
    p.phase = rand(0, 6.28); p.wob = rand(0.6, 1.6); p.flick = rand(6, 14);
    return p;
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    want = Math.round(Math.min(200, Math.max(30, (w * h) / 10000 * 1.4 * o.density)));
    while (parts.filter(p => !p.burst).length < want) parts.push(spawn());
  }

  function burst() {
    const x = w * rand(0.28, 0.72), y = h * rand(0.7, 0.92), n = Math.round(rand(18, 32));
    for (let i = 0; i < n; i++) parts.push(spawn(null, { x, y }));
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now; t += dt;
    const k = dt * 60;   // speeds are in px per 1/60 s
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';

    if (o.bursts && t > nextBurst) { burst(); nextBurst = t + rand(4.5, 9); }
    let floating = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      const life = p.age / p.max;
      if (life >= 1 || p.y < -30 || p.x < -40 || p.x > w + 40) {
        if (p.burst || floating >= want) parts.splice(i, 1); else { spawn(p); floating++; }
        continue;
      }
      if (!p.burst) floating++;

      // air: a slow swirl plus a little updraft; bursts slow down and begin to drift
      const swirl = Math.sin(t * p.wob + p.phase + p.y * 0.012) * 0.06 * (p.layer + 1);
      if (p.burst) { p.vx *= Math.pow(0.955, k); p.vy = p.vy * Math.pow(0.955, k) - 0.02 * k; }
      p.vx += swirl * k * 0.25;
      p.vx *= Math.pow(0.985, k);
      if (ptr.on) {   // lean away from the pointer
        const dx = p.x - ptr.x, dy = p.y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < 22000) { const f = (1 - d2 / 22000) * 0.35 * k; const d = Math.sqrt(d2) || 1; p.vx += dx / d * f; p.vy += dy / d * f * 0.5; }
      }
      p.x += p.vx * k; p.y += p.vy * k;

      const heat = p.heat * (1 - life * 0.85);
      const fade = Math.min(1, life * 8) * (1 - Math.pow(life, 2.2));
      const flicker = 0.72 + 0.28 * Math.sin(t * p.flick + p.phase);
      const a = fade * flicker * [0.75, 1, 0.42][p.layer];
      if (a <= 0.01) continue;
      const s = S[Math.round(Math.min(1, Math.max(0, heat)) * (BUCKETS - 1))];

      // trail: a thin streak behind the spark, longer the faster it moves
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 0.35 && p.layer < 2) {
        const len = Math.min(26, sp * (p.burst ? 4 : 7));
        ctx.strokeStyle = 'rgba(' + s.rgb + ',' + (a * 0.5).toFixed(3) + ')';
        ctx.lineWidth = p.r * 0.9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x - p.vx / sp * len, p.y - p.vy / sp * len); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
      // glow, then a hot core
      const R = p.r * (p.layer === 2 ? 7 : 9);
      ctx.globalAlpha = Math.min(1, a * (p.layer === 2 ? 0.55 : 0.9));
      ctx.drawImage(s.c, p.x - R, p.y - R, R * 2, R * 2);
      ctx.globalAlpha = 1;
      if (p.layer < 2) {
        ctx.fillStyle = 'rgba(' + s.rgb + ',' + Math.min(1, a * 1.2).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.85, 0, 6.2832); ctx.fill();
      }
    }
    raf = requestAnimationFrame(frame);
  }

  const start = () => { if (!raf && !dead && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVis = () => (document.hidden ? stop() : start());
  const onMove = e => { const r = canvas.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; ptr.on = true; };
  const onLeave = () => { ptr.on = false; };

  resize();
  const ro = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvas); else window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', onVis);
  host.addEventListener('pointermove', onMove, { passive: true });
  host.addEventListener('pointerleave', onLeave);
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(([en]) => { visible = en.isIntersecting; visible ? start() : stop(); }) : null;
  if (io) io.observe(canvas); else { visible = true; start(); }

  return function destroy() {
    dead = true; stop();
    if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
    if (io) io.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    host.removeEventListener('pointermove', onMove);
    host.removeEventListener('pointerleave', onLeave);
  };
}
