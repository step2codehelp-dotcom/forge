// The test runner inside the preview: it tries the app the way a person would (type, pick, click, press
// Enter) and checks what the page shows. Forge's tester writes the checks; the app sends them here with
// postMessage, and the runner answers with what passed and why a step failed.
//
// Written as a real function and sent into the preview as text (like forgeWatch and forgeShot), so it uses
// nothing from this module. Messages from the app:
//   { forgeOutline: id }            -> { type: 'outline', id, outline: { title, headings, fields, controls, text } }
//   { forgeTest: id, tests: [...] } -> { type: 'test', id, results: [{ name, ok, steps: [{ ok, why }], errors, page }] }
// A test is { name, steps: [{ op, target, value, near }] } with op: click | type | select | check | uncheck | press |
// see | notsee | wait. A target is the words a person sees (a button's text, a field's label or placeholder),
// or a CSS selector when it starts with #, . or [. `near` picks one of several same buttons: the one in the
// row that shows those words.
export function forgeTest(win) {
  var w = win || window, d = w.document;
  var P = function (x) { x.forgePreview = 1; try { w.parent.postMessage(x, '*'); } catch (e) { /* not in a frame */ } };
  var norm = function (s) {
    return String(s == null ? '' : s).replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
  };
  var shown = function (el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    var s = w.getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };
  var all = function (sel, root) { try { return Array.prototype.slice.call((root || d).querySelectorAll(sel)); } catch (e) { return []; } };
  var FIELDS = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),textarea,select,[contenteditable=""],[contenteditable=true]';
  var CONTROLS = 'button,a[href],[role=button],[role=tab],[role=menuitem],[role=link],[role=checkbox],[role=switch],[role=option],input[type=submit],input[type=button],' +
    'input[type=reset],input[type=checkbox],input[type=radio],summary,label,[onclick],[tabindex]:not([tabindex="-1"])';
  var text = function (el) { return norm(el.innerText || el.textContent || ''); };
  var clean = function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); };
  // A label's own words, without the options of a list or the text of a field inside it.
  var labelText = function (l) {
    var out = '';
    Array.prototype.forEach.call(l.childNodes, function (n) {
      if (n.nodeType === 3) out += ' ' + n.textContent;
      else if (n.nodeType === 1 && !/^(SELECT|TEXTAREA|INPUT|BUTTON|OPTION)$/.test(n.tagName)) out += ' ' + labelText(n);
    });
    return clean(out);
  };
  var dialogs = [], typed = [], left = '';

  // The words a person would use for a field: its label, placeholder, aria-label, title, name or id.
  function fieldNames(el) {
    var out = [];
    if (el.labels) Array.prototype.forEach.call(el.labels, function (l) { out.push(labelText(l)); });
    var by = el.getAttribute('aria-labelledby');
    if (by) by.split(/\s+/).forEach(function (id) { var n = d.getElementById(id); if (n) out.push(clean(n.textContent)); });
    ['aria-label', 'placeholder', 'title', 'name', 'id'].forEach(function (a) {
      var v = el.getAttribute(a);
      if (v) out.push(clean(a === 'name' || a === 'id' ? v.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ') : v));
    });
    // A label written just before the field but not tied to it.
    var prev = el.previousElementSibling;
    if (prev && /^(LABEL|SPAN|P|DIV|STRONG|B|SMALL)$/.test(prev.tagName) && clean(prev.innerText).length < 40) out.push(clean(prev.innerText));
    if (el.parentElement && el.parentElement.tagName === 'LABEL') out.push(labelText(el.parentElement));
    return out.filter(Boolean);
  }
  function controlNames(el) {
    var out = [text(el)];
    ['aria-label', 'title', 'alt'].forEach(function (a) { var v = el.getAttribute(a); if (v) out.push(norm(v)); });
    if (el.tagName === 'INPUT' && /^(submit|button|reset)$/i.test(el.type)) out.push(norm(el.value));
    var img = el.querySelector && el.querySelector('img[alt],[aria-label],title');
    if (img) out.push(norm(img.getAttribute('alt') || img.getAttribute('aria-label') || img.textContent));
    if (el.labels) Array.prototype.forEach.call(el.labels, function (l) { out.push(text(l)); });
    return out.filter(Boolean);
  }
  // A button's words as a person reads them (not lowercased), for hints and the page outline.
  function shownName(el) {
    return (el.innerText || (/^(submit|button|reset)$/i.test(el.type || '') ? el.value : '') || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
  }
  // 3: the same words; 2: starts with them ("Add" and "Add workout"); 1.5: has them as whole words;
  // 1: the words start with the name ("Add item" for a button that says "Add").
  function score(names, want) {
    var best = 0;
    names.forEach(function (n) {
      n = norm(n);
      var s = n === want ? 3 : n.indexOf(want + ' ') === 0 ? 2 : (' ' + n + ' ').indexOf(' ' + want + ' ') >= 0 && n.length < want.length * 4 + 24 ? 1.5 :
        n.length >= 3 && want.indexOf(n + ' ') === 0 ? 1 : 0;
      if (s > best) best = s;
    });
    return best;
  }
  // Of several elements, the one in the smallest part of the page that also shows `near` (its row or card).
  function nearest(els, near) {
    var want = norm(near), best = null, size = Infinity;
    els.forEach(function (el) {
      for (var n = el.parentElement, k = 0; n && n !== d.documentElement && k < 8; n = n.parentElement, k++) {
        var t = text(n);
        if (t.indexOf(want) >= 0) { if (t.length < size) { size = t.length; best = el; } return; }
      }
    });
    return best;
  }
  function find(target, kind, near) {
    var t = String(target || '').trim(), notNear = function () {
      return { why: 'no "' + t + '" next to "' + near + '"' + (pageText().indexOf(norm(near)) < 0 ? ' ("' + near + '" is not on the page)' : '') };
    };
    if (/^([#.[]|css:)/.test(t)) {
      var hits = all(t.replace(/^css:/, '')).filter(shown);
      if (near) { var h = nearest(hits, near); return h ? { el: h } : notNear(); }
      return hits.length ? { el: hits[0] } : { why: 'nothing on the page matches ' + t };
    }
    var want = norm(t);
    var pool = all(kind === 'field' ? FIELDS : CONTROLS).filter(shown);
    var best = null, top = 0, scored = [];
    pool.forEach(function (el) {
      var s = score(kind === 'field' ? fieldNames(el) : controlNames(el), want);
      if (s > 0) scored.push(el);
      if (s > top) { best = el; top = s; }
    });
    if (near) { var nb = nearest(scored, near); return nb ? { el: nb } : notNear(); }
    if (best) return { el: best };
    if (kind !== 'field') {
      // Anything showing exactly these words (a card, a tab, a list item): the innermost one.
      var exact = all('body *').filter(function (el) { return text(el) === want && shown(el); });
      if (exact.length) return { el: exact[exact.length - 1] };
    }
    var seen = [];
    pool.forEach(function (el) {
      if (kind !== 'field' && (el.tagName === 'LABEL' || /^(checkbox|radio)$/i.test(el.type || ''))) return;
      var n = kind === 'field' ? fieldNames(el)[0] || '' : shownName(el);
      if (n && seen.indexOf(n) < 0 && seen.length < 12) seen.push(n.slice(0, 40));
    });
    return { why: (kind === 'field' ? 'no field is called "' : 'nothing to click says "') + t + '"' +
      (seen.length ? ' (' + (kind === 'field' ? 'fields' : 'buttons and links') + ' on the page: "' + seen.join('", "') + '")' : '') };
  }
  // Everything a person can read: the page's text, the values in its fields, and messages it popped up. Not
  // what the check typed itself: a field that still holds it proves nothing.
  function pageText() {
    var vals = all('input,textarea,output').filter(function (el) { return typed.indexOf(el) < 0; }).map(function (el) { return el.value || el.textContent || ''; });
    all('select').forEach(function (s) { if (s.selectedOptions && s.selectedOptions[0]) vals.push(s.selectedOptions[0].text); });
    return norm((d.body ? d.body.innerText : '') + ' ' + vals.join(' ') + ' ' + dialogs.join(' '));
  }
  function until(fn, ms) {
    return new Promise(function (resolve) {
      var t0 = Date.now();
      (function poll() {
        var v = null;
        try { v = fn(); } catch (e) { v = null; }
        if (v) return resolve(v);
        if (Date.now() - t0 >= ms) return resolve(null);
        setTimeout(poll, 100);
      })();
    });
  }
  var pause = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function fire(el, type, init) {
    var E = /^key/.test(type) ? w.KeyboardEvent : /^(pointer|mouse|click)/.test(type) ? w.MouseEvent : w.Event;
    var ev = new E(type, Object.assign({ bubbles: true, cancelable: true, view: w }, init || {}));
    return el.dispatchEvent(ev);
  }
  function click(el) {
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (t) { fire(el, t); });
    if (el.focus) el.focus();
    if (el.click) el.click(); else fire(el, 'click');
  }
  // Set a value the way typing does, so React and other frameworks see it (their own value setter is skipped).
  function setValue(el, v) {
    if (typed.indexOf(el) < 0) typed.push(el);
    if (el.focus) el.focus();
    if (el.isContentEditable) { el.textContent = v; fire(el, 'input'); return; }
    var proto = el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? w.HTMLSelectElement.prototype : w.HTMLInputElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, v); else el.value = v;
    fire(el, 'input');
    fire(el, 'change');
  }
  var last = null;   // the field typed into last: press Enter goes there

  function step(s) {
    var op = s.op, target = s.target, value = s.value == null ? '' : String(s.value);
    if (op === 'wait') return pause(Math.min(3000, Math.max(0, +value || 500))).then(function () { return { ok: true }; });
    if (op === 'see' || op === 'notsee') {
      var want = norm(target);
      if (!want) return Promise.resolve({ ok: false, why: 'the step says nothing to look for' });
      var has = function () { return pageText().indexOf(want) >= 0; };
      return until(op === 'see' ? has : function () { return !has(); }, op === 'see' ? 3500 : 2500).then(function (ok) {
        return ok ? { ok: true } : { ok: false, why: op === 'see' ? '"' + target + '" is not on the page' : '"' + target + '" is still on the page' };
      });
    }
    if (op === 'press') {
      var key = /^esc/i.test(value || target) ? 'Escape' : /^tab$/i.test(value || target) ? 'Tab' : 'Enter';
      var el = (d.activeElement && d.activeElement !== d.body ? d.activeElement : last) || d.body;
      var init = { key: key, code: key, keyCode: key === 'Enter' ? 13 : key === 'Escape' ? 27 : 9, which: key === 'Enter' ? 13 : key === 'Escape' ? 27 : 9 };
      var go = fire(el, 'keydown', init);
      go = fire(el, 'keypress', init) && go;
      fire(el, 'keyup', init);
      // A real Enter in a form's text field sends the form; a made-up key event doesn't, so do it here.
      if (key === 'Enter' && go && el.form && el.tagName === 'INPUT') {
        if (el.form.requestSubmit) el.form.requestSubmit(); else fire(el.form, 'submit');
      }
      return pause(200).then(function () { return { ok: true }; });
    }
    var kind = op === 'click' ? 'control' : 'field', near = s.near;
    var look = function () {
      var f = find(target, kind, near);
      // check "Buy milk": the checkbox in the row that shows those words.
      if (!f.el && !near && (op === 'check' || op === 'uncheck')) {
        var box = nearest(all('input[type=checkbox],[role=checkbox],[role=switch]').filter(shown), target);
        if (box) return { el: box };
      }
      return f.el ? f : null;
    };
    return until(look, 3000).then(function (f) {
      if (!f) return { ok: false, why: find(target, kind, near).why };
      var el = f.el;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') return { ok: false, why: '"' + target + '" is disabled' };
      if (op === 'click') click(el);
      else if (op === 'check' || op === 'uncheck') {
        var on = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.getAttribute('aria-checked') === 'true';
        if (on !== (op === 'check')) click(el);
      } else if (op === 'select') {
        if (el.tagName !== 'SELECT') { setValue(el, value); last = el; }
        else {
          var v = norm(value), opt = Array.prototype.slice.call(el.options).filter(function (o) { return norm(o.text) === v || norm(o.value) === v; })[0] ||
            Array.prototype.slice.call(el.options).filter(function (o) { return norm(o.text).indexOf(v) >= 0; })[0];
          if (!opt) return { ok: false, why: '"' + target + '" has no option "' + value + '" (it has: ' + Array.prototype.slice.call(el.options, 0, 8).map(function (o) { return '"' + o.text.trim() + '"'; }).join(', ') + ')' };
          setValue(el, opt.value);
        }
      } else { setValue(el, value); last = el; }
      return pause(250).then(function () { return { ok: true }; });
    });
  }

  function runOne(t) {
    var errors = [], results = [];
    var onErr = function (e) { if (!(e.target && e.target !== w)) errors.push(String(e.message || 'Error').slice(0, 300)); };
    var onRej = function (e) { var r = e && e.reason; errors.push(String((r && (r.message || r)) || 'Unhandled rejection').slice(0, 300)); };
    // A link or a form that would leave the page ends the check, and the runner with it: stop it, and say why.
    var onClick = function (e) {
      var a = !e.defaultPrevented && e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (/^(#|javascript:)/i.test(href) || (a.hash && a.pathname === w.location.pathname && a.origin === w.location.origin)) return;
      e.preventDefault();
      left = 'it is a link to another page (' + href.slice(0, 80) + '), and the checks stay on this page';
    };
    var onSubmit = function (e) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      var action = e.target && e.target.getAttribute ? e.target.getAttribute('action') || '' : '';
      if (!/^https?:/i.test(action)) left = 'sending the form reloaded the page and lost what was typed: its submit handler does not call preventDefault()';
    };
    typed = [];
    w.addEventListener('click', onClick);
    w.addEventListener('submit', onSubmit);
    w.addEventListener('error', onErr, true);
    w.addEventListener('unhandledrejection', onRej);
    var chain = Promise.resolve(true);
    (t.steps || []).forEach(function (s, i) {
      chain = chain.then(function (go) {
        if (!go) return false;
        left = '';
        return step(s).then(function (r) {
          if (left) r = { ok: false, why: left };
          results[i] = r;
          return r.ok;
        }, function (e) { results[i] = { ok: false, why: String((e && e.message) || e).slice(0, 200) }; return false; });
      });
    });
    return chain.then(function (passed) {
      w.removeEventListener('click', onClick);
      w.removeEventListener('submit', onSubmit);
      w.removeEventListener('error', onErr, true);
      w.removeEventListener('unhandledrejection', onRej);
      var ok = !!passed && !errors.length;
      return { name: t.name, ok: ok, steps: results, errors: errors.slice(0, 4), page: ok ? '' : (d.body ? d.body.innerText : '').replace(/\n{2,}/g, '\n').trim().slice(0, 700) };
    });
  }
  function run(tests) {
    // Pop-ups would stop the app (the preview's sandbox blocks them): answer them, and keep their text.
    var saved = { alert: w.alert, confirm: w.confirm, prompt: w.prompt };
    dialogs = [];
    w.alert = function (m) { dialogs.push(String(m)); };
    w.confirm = function (m) { dialogs.push(String(m)); return true; };
    w.prompt = function (m, def) { dialogs.push(String(m)); return def != null && def !== '' ? def : 'Test'; };
    var out = [], chain = Promise.resolve();
    tests.forEach(function (t) { chain = chain.then(function () { return runOne(t).then(function (r) { out.push(r); }); }); });
    return chain.then(function () { w.alert = saved.alert; w.confirm = saved.confirm; w.prompt = saved.prompt; return out; });
  }

  // What a person sees on the screen, for the tester to write its checks with.
  function outline() {
    var uniq = function (list, n) { var o = []; list.forEach(function (x) { if (x && o.indexOf(x) < 0 && o.length < n) o.push(x); }); return o; };
    var boxes = 0;
    var fields = all(FIELDS).filter(shown).filter(function (el) { return !/^(checkbox|radio)$/i.test(el.type || '') || ++boxes <= 3; }).slice(0, 15).map(function (el) {
      var type = el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : (el.getAttribute('type') || 'text'), name = fieldNames(el)[0] || '';
      // A checkbox with no label of its own: by the words in its row ("Buy milk").
      if (!name && /^(checkbox|radio)$/.test(type) && el.parentElement) name = labelText(el.parentElement).slice(0, 40);
      var f = { name: name.slice(0, 60), type: type };
      if (el.tagName === 'SELECT') f.options = Array.prototype.slice.call(el.options, 0, 8).map(function (o) { return o.text.trim().slice(0, 40); });
      return f;
    });
    var controls = uniq(all(CONTROLS).filter(function (el) { return shown(el) && el.tagName !== 'LABEL' && !(el.matches && el.matches(FIELDS)); })
      .map(function (el) { return shownName(el).slice(0, 50); }), 30);
    return {
      title: d.title, headings: uniq(all('h1,h2,h3').filter(shown).map(function (h) { return clean(h.innerText).slice(0, 80); }), 8),
      fields: fields, controls: controls, text: (d.body ? d.body.innerText : '').replace(/\n{2,}/g, '\n').trim().slice(0, 900)
    };
  }

  w.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || e.source !== w.parent) return;
    if (m.forgeOutline) P({ type: 'outline', id: m.forgeOutline, outline: outline() });
    if (m.forgeTest && Array.isArray(m.tests)) {
      run(m.tests).then(function (r) { P({ type: 'test', id: m.forgeTest, results: r }); },
        function (er) { P({ type: 'test', id: m.forgeTest, error: String((er && er.message) || er).slice(0, 200) }); });
    }
  });
}
