// Sign-in and create-account screen. Resolves with the signed-in user.
// Opens on "Create account" when the URL has ?mode=signup (the home page's Try buttons), unless the
// server's admin made sign-up invite-only: then only "Sign in" is offered.
// "Forgot password?" sends a request to the Forge team, who answer with a temporary password from the admin
// console; showPasswordChange() then asks for a new password at the next sign-in.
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
  alert: svg('<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>'),
  check: svg('<circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/>')
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

// The brand side and the card around a sign-in screen. Returns stop() for the embers.
function renderShell(root, card) {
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
          card +
        '</div>' +
      '</main>' +
    '</div>';
  root.hidden = false;
  // Embers rising behind the brand side, as on the home page; stopped once the user is in.
  return sparks(root.querySelector('.auth-sparks'), { from: [0.05, 0.75], density: 0.9 });
}

const passwordInput = (id, label, autocomplete, placeholder, extra) =>
  '<div class="afield" id="' + id + 'Field"><div class="afield-head"><label for="' + id + '">' + label + '</label>' + (extra || '') + '</div>' +
  '<div class="ainput">' + I.lock + '<input id="' + id + '" type="password" autocomplete="' + autocomplete + '" placeholder="' + placeholder + '" required minlength="8">' +
  '<button type="button" class="peek" data-peek="' + id + '" aria-label="Show password">' + I.eye + '</button></div>';

function wirePeek(root) {
  root.querySelectorAll('[data-peek]').forEach(b => b.addEventListener('click', () => {
    const input = document.getElementById(b.dataset.peek);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.innerHTML = show ? I.eyeOff : I.eye;
    b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  }));
}

function showError(el, msg, focus) {
  el.innerHTML = I.alert + '<span></span>';
  el.lastChild.textContent = msg;
  if (focus) focus.focus();
}

// opts.noAccount (desktop app only): called when the user picks "Use Forge without an account".
export function showAuth(api, notice, opts) {
  const root = document.getElementById('auth');
  const noAccount = opts && opts.noAccount;
  const canForget = typeof api.forgotPassword === 'function';
  const stopSparks = renderShell(root,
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
      passwordInput('aPass', 'Password', 'current-password', '••••••••',
        canForget ? '<a href="#" class="auth-forgot" id="aForgot">Forgot password?</a>' : '') +
        '<div class="meter" id="aMeter" hidden><div class="bars"><i></i><i></i><i></i><i></i></div><span id="aMeterText">At least 8 characters</span></div>' +
      '</div>' +
      '<div class="afield" id="aNoteField" hidden><label for="aNote">Anything the team should know <span class="opt">(optional)</span></label>' +
        '<textarea id="aNote" class="atext" maxlength="500" rows="3" placeholder="For example, when you last signed in"></textarea></div>' +
      '<div class="auth-err" id="authErr" role="alert"></div>' +
      '<button class="auth-submit" type="submit" id="authSubmit"><span id="authSubmitText"></span></button>' +
    '</form>' +
    '<div class="auth-done" id="authDone" hidden></div>' +
    '<p class="auth-switch"><span id="authSwitchText"></span> <a href="#" id="authSwitch"></a></p>' +
    (noAccount ? '<div class="auth-local"><button type="button" id="authLocal">Use Forge without an account</button>' +
      '<p>Your chats and projects stay on this computer. Use Ollama, your own AI server, or your own key kept on this PC; Forge Cloud needs an account.</p></div>' : '') +
    '<p class="auth-legal">Forge is in beta. Please use test data only.</p>' +
    '<div class="auth-note" id="authNote" role="status"></div>');

  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let mode = params.get('mode') === 'signup' ? 'register' : 'login', busy = false, inviteOnly = false, supportEmail = '';
  if (notice) $('authNote').textContent = notice;

  function updateMeter() {
    const s = strength($('aPass').value);
    $('aMeter').dataset.score = String(s.score);
    $('aMeterText').textContent = $('aPass').value ? s.label + (s.score < 3 ? ' · try 12+ characters with numbers and symbols' : '') : 'At least 8 characters';
  }
  function forgotSub() {
    return 'Send a request to the Forge team. We\'ll email you a temporary password; sign in with it, then choose your own.' +
      (supportEmail ? ' You can also write to ' + supportEmail + '.' : '');
  }
  function setMode(m, focus) {
    if (inviteOnly && m === 'register') m = 'login';
    mode = m;
    const reg = m === 'register', forgot = m === 'forgot';
    root.querySelector('.auth-tabs').dataset.mode = reg ? 'register' : 'login';
    root.querySelector('.auth-tabs').hidden = inviteOnly || forgot;
    $('tabLogin').setAttribute('aria-selected', String(!reg));
    $('tabRegister').setAttribute('aria-selected', String(reg));
    $('authTitle').textContent = forgot ? 'Forgot your password?' : reg ? 'Create your free account' : 'Welcome back';
    $('authSub').textContent = forgot ? forgotSub() : reg ? 'Start building in under a minute. No credit card needed.'
      : inviteOnly ? 'Accounts on this Forge are made by its admin. Ask them if you don\'t have one yet.' : 'Sign in to pick up your chats and projects.';
    $('authSubmitText').textContent = forgot ? 'Send request' : reg ? 'Create account' : 'Sign in';
    $('authSwitchText').textContent = forgot ? 'Remembered it?' : reg ? 'Already have an account?' : 'New to Forge?';
    $('authSwitch').textContent = forgot || reg ? 'Back to sign in' : 'Create a free account';
    if (!forgot && reg) $('authSwitch').textContent = 'Sign in';
    root.querySelector('.auth-switch').hidden = inviteOnly && !forgot;
    $('aPassField').hidden = forgot;
    $('aNoteField').hidden = !forgot;
    if ($('aForgot')) $('aForgot').hidden = reg;
    $('aPass').setAttribute('autocomplete', reg ? 'new-password' : 'current-password');
    $('aPass').placeholder = reg ? 'At least 8 characters' : '••••••••';
    $('aMeter').hidden = !reg;
    $('authErr').textContent = '';
    $('authForm').hidden = false;
    $('authDone').hidden = true;
    const url = new URL(location.href);
    if (reg) url.searchParams.set('mode', 'signup'); else url.searchParams.delete('mode');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    updateMeter();
    if (focus) (forgot ? ($('aEmail').value ? $('aNote') : $('aEmail')) : ($('aEmail').value ? $('aPass') : $('aEmail'))).focus();
  }
  function showSent(email) {
    $('authForm').hidden = true;
    $('authTitle').textContent = 'Request sent';
    $('authSub').textContent = '';
    const done = $('authDone');
    done.hidden = false;
    done.innerHTML = '<div class="auth-sent">' + I.check + '<div><b></b><p>The Forge team will email a temporary password to this address. ' +
      'Sign in with it, and Forge will ask you to choose your own password.</p>' +
      (supportEmail ? '<p class="muted">Nothing after a day? Write to <a></a>.</p>' : '') + '</div></div>';
    done.querySelector('b').textContent = email;
    const a = done.querySelector('a');
    if (a) { a.textContent = supportEmail; a.href = 'mailto:' + supportEmail; }
    $('authSwitchText').textContent = 'Got the temporary password?';
    $('authSwitch').textContent = 'Sign in';
  }

  return new Promise(resolve => {
    $('tabLogin').addEventListener('click', () => { if (!busy) setMode('login', true); });
    $('tabRegister').addEventListener('click', () => { if (!busy) setMode('register', true); });
    $('authSwitch').addEventListener('click', e => {
      e.preventDefault();
      if (!busy) setMode(mode === 'login' && $('authDone').hidden ? 'register' : 'login', true);
    });
    if ($('aForgot')) $('aForgot').addEventListener('click', e => { e.preventDefault(); if (!busy) setMode('forgot', true); });
    wirePeek(root);
    $('aPass').addEventListener('input', () => { updateMeter(); $('authErr').textContent = ''; });
    $('aEmail').addEventListener('input', () => { $('authErr').textContent = ''; });
    if (noAccount) $('authLocal').addEventListener('click', () => { if (!busy) noAccount(); });
    $('authForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const email = $('aEmail').value.trim(), password = $('aPass').value;
      const fail = (msg, el) => showError($('authErr'), msg, el);
      if (!EMAIL_RE.test(email)) return fail('Enter a valid email address.', $('aEmail'));
      if (mode !== 'forgot' && password.length < 8) return fail('Use a password with at least 8 characters.', $('aPass'));
      busy = true;
      $('authErr').textContent = '';
      $('authSubmit').disabled = true;
      $('authSubmit').classList.add('busy');
      $('authSubmitText').textContent = mode === 'forgot' ? 'Sending…' : mode === 'register' ? 'Creating your account…' : 'Signing in…';
      const slow = setTimeout(() => { $('authNote').textContent = 'Waking up the server. On the free plan this can take up to a minute.'; }, 4000);
      try {
        if (mode === 'forgot') {
          const r = await api.forgotPassword(email, $('aNote').value.trim());
          if (r && r.support_email) supportEmail = r.support_email;
          $('authSubmit').disabled = false;
          $('authSubmit').classList.remove('busy');
          showSent(email);
          return;
        }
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
      if (c.support_email) supportEmail = c.support_email;
      if (c.signup && c.signup !== 'open') inviteOnly = true;
      if (!busy && $('authDone').hidden) setMode(mode === 'register' && inviteOnly ? 'login' : mode);
      if (c.maintenance && !notice) $('authNote').textContent = 'Forge is in maintenance: ' + (c.maintenance_message || 'new answers are paused for now.') + ' You can still sign in and read your chats.';
    }).catch(() => { /* offline or an older server: keep both options */ });
  });
}

// After signing in with a temporary password from the admin: choose your own before using Forge.
// Resolves with the updated user. "Sign out" reloads the page.
export function showPasswordChange(api, user) {
  const root = document.getElementById('auth');
  const stopSparks = renderShell(root,
    '<h1>Choose a new password</h1>' +
    '<p class="auth-sub">You signed in to <b class="who"></b> with a temporary password from the Forge team. Choose your own to continue.</p>' +
    '<form id="pwForm" novalidate>' +
      '<input type="email" autocomplete="username" class="sr-only" tabindex="-1" aria-hidden="true">' +
      passwordInput('pwCur', 'Temporary password', 'current-password', 'The password the Forge team sent you') + '</div>' +
      passwordInput('pwNew', 'New password', 'new-password', 'At least 8 characters') +
        '<div class="meter" id="pwMeter"><div class="bars"><i></i><i></i><i></i><i></i></div><span id="pwMeterText">At least 8 characters</span></div></div>' +
      passwordInput('pwNew2', 'New password again', 'new-password', 'Type it once more') + '</div>' +
      '<div class="auth-err" id="pwErr" role="alert"></div>' +
      '<button class="auth-submit" type="submit" id="pwSubmit"><span id="pwSubmitText">Save and continue</span></button>' +
    '</form>' +
    '<p class="auth-switch">Not you? <a href="#" id="pwOut">Sign out</a></p>');
  const $ = id => document.getElementById(id);
  root.querySelector('.who').textContent = user.email;
  root.querySelector('input[type=email]').value = user.email;
  wirePeek(root);
  $('pwNew').addEventListener('input', () => {
    const s = strength($('pwNew').value);
    $('pwMeter').dataset.score = String(s.score);
    $('pwMeterText').textContent = $('pwNew').value ? s.label + (s.score < 3 ? ' · try 12+ characters with numbers and symbols' : '') : 'At least 8 characters';
    $('pwErr').textContent = '';
  });
  $('pwCur').focus();
  return new Promise(resolve => {
    $('pwOut').addEventListener('click', async e => { e.preventDefault(); await api.logout(); location.reload(); });
    let busy = false;
    $('pwForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const cur = $('pwCur').value, a = $('pwNew').value, b = $('pwNew2').value;
      const fail = (msg, el) => showError($('pwErr'), msg, el);
      if (!cur) return fail('Type the temporary password you were sent.', $('pwCur'));
      if (a.length < 8) return fail('Use a new password with at least 8 characters.', $('pwNew'));
      if (a !== b) return fail('The two new passwords don\'t match.', $('pwNew2'));
      if (a === cur) return fail('Choose a password different from the temporary one.', $('pwNew'));
      busy = true;
      $('pwSubmit').disabled = true;
      $('pwSubmit').classList.add('busy');
      $('pwSubmitText').textContent = 'Saving…';
      try {
        const fresh = await api.changePassword(cur, a);
        root.hidden = true;
        stopSparks();
        root.innerHTML = '';
        resolve(fresh);
      } catch (err) {
        fail(err.message || 'Something went wrong. Try again.');
      } finally {
        busy = false;
        if ($('pwSubmit')) { $('pwSubmit').disabled = false; $('pwSubmit').classList.remove('busy'); $('pwSubmitText').textContent = 'Save and continue'; }
      }
    });
  });
}
