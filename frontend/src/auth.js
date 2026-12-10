// Sign-in and create-account screen. Resolves with the signed-in user.
// Opens on "Create account" when the URL has ?mode=signup (the home page's Try buttons), unless the
// server's admin made sign-up invite-only: then only "Sign in" is offered.
import { markSVG } from './brand.js';
import { sparks } from './sparks.js';

const svg = (d, cls) => '<svg class="i ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
const I = {
  bolt: svg('<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>'),
  back: svg('<path d="M19 12H5M11 18l-6-6 6-6"/>'),
  eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg('<path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9M9.9 5.2A9.1 9.1 0 0 1 12 5c6.5 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20"/>'),
  code: svg('<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>'),
  layers: svg('<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>'),
  refresh: svg('<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>'),
  shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
  mail: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>'),
  lock: svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  alert: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>')
};

function strength(pw) {
  if (!pw) return { score: 0, label: '' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  if (pw.length < 8) score = 0;
  return { score: score, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score] };
}

// opts.noAccount (desktop app only): called when the user picks "Use Forge without an account".
export function showAuth(api, notice, opts) {
  const root = document.getElementById('auth');
  const noAccount = opts && opts.noAccount;
  root.innerHTML =
    '<div class="auth-shell">' +
      '<aside class="auth-side" aria-hidden="true">' +
        '<div class="auth-halo"><i></i><i></i><i></i></div><canvas class="auth-sparks"></canvas>' +
        '<a class="auth-brand" href="/" tabindex="-1"><span class="mark">' + markSVG() + '</span>Forge<span class="badge">Beta</span></a>' +
        '<div class="side-copy">' +
          '<h2>You describe it.<br>Forge <em>builds</em> it.</h2>' +
          '<p>Apps, slides and spreadsheets, written as real files and shown to you while they are being made.</p>' +
          '<ul class="side-list">' +
            '<li>' + I.code + '<div><b>Code with a live preview</b><span>Forge writes the files and runs them as it types.</span></div></li>' +
            '<li>' + I.layers + '<div><b>Any model</b><span>Free Forge Cloud, your own key, or local Ollama.</span></div></li>' +
            '<li>' + I.refresh + '<div><b>Never lose work to a limit</b><span>Answers pause, then continue with another model.</span></div></li>' +
            '<li>' + I.shield + '<div><b>Keys stay private</b><span>Encrypted on the server, never sent to the browser.</span></div></li>' +
          '</ul>' +
        '</div>' +
        '<div class="side-term">' +
          '<div class="st-bar"><i></i><i></i><i></i><span>forge · new project</span></div>' +
          '<div class="st-body"><div><span class="p">›</span> Build a landing page with a pricing table</div>' +
          '<div class="ok">✓ Writing index.html <em>· 212 lines</em></div><div class="ok">✓ Opening the live preview</div>' +
          '<div class="run"><span class="st-spin"></span>Polishing the layout…</div></div>' +
        '</div>' +
        '<p class="side-foot">Free during the beta · Forge Cloud prompts every day</p>' +
      '</aside>' +
      '<main class="auth-main">' +
        '<a class="auth-back" href="/">' + I.back + 'Back to home</a>' +
        '<div class="auth-card">' +
          '<a class="auth-brand small" href="/"><span class="mark">' + markSVG() + '</span>Forge<span class="badge">Beta</span></a>' +
          '<div class="auth-tabs" role="tablist" aria-label="Sign in or create an account">' +
            '<button type="button" role="tab" id="tabLogin" aria-controls="authForm">Sign in</button>' +
            '<button type="button" role="tab" id="tabRegister" aria-controls="authForm">Create account</button>' +
            '<span class="tab-ind" aria-hidden="true"></span>' +
          '</div>' +
          '<h1 id="authTitle"></h1>' +
          '<p class="auth-sub" id="authSub"></p>' +
          '<form id="authForm" novalidate>' +
            '<div class="afield"><label for="aEmail">Email</label>' +
              '<div class="ainput">' + I.mail + '<input id="aEmail" type="email" autocomplete="email" placeholder="you@company.com" required spellcheck="false"></div></div>' +
            '<div class="afield"><label for="aPass">Password</label>' +
              '<div class="ainput">' + I.lock + '<input id="aPass" type="password" autocomplete="current-password" placeholder="••••••••" required minlength="8">' +
              '<button type="button" class="peek" id="aPeek" aria-label="Show password">' + I.eye + '</button></div>' +
              '<div class="meter" id="aMeter" hidden><div class="bars"><i></i><i></i><i></i><i></i></div><span id="aMeterText">At least 8 characters</span></div>' +
            '</div>' +
            '<div class="auth-err" id="authErr" role="alert"></div>' +
            '<button class="auth-submit" type="submit" id="authSubmit"><span id="authSubmitText"></span></button>' +
          '</form>' +
          '<p class="auth-switch"><span id="authSwitchText"></span> <a href="#" id="authSwitch"></a></p>' +
          (noAccount ? '<div class="auth-local"><button type="button" id="authLocal">Use Forge without an account</button>' +
            '<p>Your chats and projects stay on this computer. Use Ollama, your own AI server, or your own key kept on this PC; Forge Cloud needs an account.</p></div>' : '') +
          '<p class="auth-legal">Forge is in beta. Please use test data only.</p>' +
          '<div class="auth-note" id="authNote" role="status"></div>' +
        '</div>' +
      '</main>' +
    '</div>';
  root.hidden = false;
  // Embers rising behind the brand side, as on the home page; stopped once the user is in.
  const stopSparks = sparks(root.querySelector('.auth-sparks'), { from: [0.05, 0.75], density: 0.9 });

  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let mode = params.get('mode') === 'signup' ? 'register' : 'login', busy = false, inviteOnly = false;
  if (notice) $('authNote').textContent = notice;

  function updateMeter() {
    const s = strength($('aPass').value);
    $('aMeter').dataset.score = String(s.score);
    $('aMeterText').textContent = $('aPass').value ? s.label + (s.score < 3 ? ' · try 12+ characters with numbers and symbols' : '') : 'At least 8 characters';
  }
  function setMode(m, focus) {
    if (inviteOnly) m = 'login';
    mode = m;
    const reg = m === 'register';
    root.querySelector('.auth-tabs').dataset.mode = m;
    $('tabLogin').setAttribute('aria-selected', String(!reg));
    $('tabRegister').setAttribute('aria-selected', String(reg));
    $('authTitle').textContent = reg ? 'Create your free account' : 'Welcome back';
    $('authSub').textContent = reg ? 'Start building in under a minute. No credit card needed.'
      : inviteOnly ? 'Accounts on this Forge are made by its admin. Ask them if you don\'t have one yet.' : 'Sign in to pick up your chats and projects.';
    $('authSubmitText').textContent = reg ? 'Create account' : 'Sign in';
    $('authSwitchText').textContent = reg ? 'Already have an account?' : 'New to Forge?';
    $('authSwitch').textContent = reg ? 'Sign in' : 'Create a free account';
    $('aPass').setAttribute('autocomplete', reg ? 'new-password' : 'current-password');
    $('aPass').placeholder = reg ? 'At least 8 characters' : '••••••••';
    $('aMeter').hidden = !reg;
    $('authErr').textContent = '';
    const url = new URL(location.href);
    if (reg) url.searchParams.set('mode', 'signup'); else url.searchParams.delete('mode');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    updateMeter();
    if (focus) ($('aEmail').value ? $('aPass') : $('aEmail')).focus();
  }

  return new Promise(resolve => {
    $('tabLogin').addEventListener('click', () => { if (!busy) setMode('login', true); });
    $('tabRegister').addEventListener('click', () => { if (!busy) setMode('register', true); });
    $('authSwitch').addEventListener('click', e => { e.preventDefault(); if (!busy) setMode(mode === 'login' ? 'register' : 'login', true); });
    $('aPeek').addEventListener('click', () => {
      const show = $('aPass').type === 'password';
      $('aPass').type = show ? 'text' : 'password';
      $('aPeek').innerHTML = show ? I.eyeOff : I.eye;
      $('aPeek').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    $('aPass').addEventListener('input', () => { updateMeter(); $('authErr').textContent = ''; });
    $('aEmail').addEventListener('input', () => { $('authErr').textContent = ''; });
    if (noAccount) $('authLocal').addEventListener('click', () => { if (!busy) noAccount(); });
    $('authForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const email = $('aEmail').value.trim(), password = $('aPass').value;
      const fail = (msg, el) => { $('authErr').innerHTML = I.alert + '<span></span>'; $('authErr').lastChild.textContent = msg; if (el) el.focus(); };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Enter a valid email address.', $('aEmail'));
      if (password.length < 8) return fail('Use a password with at least 8 characters.', $('aPass'));
      busy = true;
      $('authErr').textContent = '';
      $('authSubmit').disabled = true;
      $('authSubmit').classList.add('busy');
      $('authSubmitText').textContent = mode === 'register' ? 'Creating your account…' : 'Signing in…';
      const slow = setTimeout(() => { $('authNote').textContent = 'Waking up the server. On the free plan this can take up to a minute.'; }, 4000);
      try {
        const user = mode === 'register' ? await api.register(email, password) : await api.login(email, password);
        const url = new URL(location.href);
        url.searchParams.delete('mode');
        history.replaceState(null, '', url.pathname + url.search + url.hash);
        root.hidden = true;
        stopSparks();
        root.innerHTML = '';
        resolve(user);
      } catch (err) {
        $('authSubmit').disabled = false;
        $('authSubmit').classList.remove('busy');
        setMode(mode);
        fail(err.message || 'Something went wrong. Try again.');
      } finally {
        clearTimeout(slow);
        if ($('authNote') && !notice) $('authNote').textContent = '';
        busy = false;
      }
    });
    setMode(mode);
    $('aEmail').focus();
    // The server's settings: invite-only sign-up hides "Create account"; maintenance shows a note.
    if (api.config) api.config().then(c => {
      if (!c || !root.contains($('authForm'))) return;
      if (c.signup && c.signup !== 'open') {
        inviteOnly = true;
        root.querySelector('.auth-tabs').hidden = true;
        root.querySelector('.auth-switch').hidden = true;
        if (!busy) setMode('login');
      }
      if (c.maintenance && !notice) $('authNote').textContent = 'Forge is in maintenance: ' + (c.maintenance_message || 'new answers are paused for now.') + ' You can still sign in and read your chats.';
    }).catch(() => { /* offline or an older server: keep both options */ });
  });
}
