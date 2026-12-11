import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KEY_HELP, keyHelp, keyHelpHTML, startsFree } from '../src/keyhelp.js';

// Every provider the server offers (backend/app/ai/registry.py).
const registry = readFileSync(new URL('../../backend/app/ai/registry.py', import.meta.url), 'utf8');
const more = registry.slice(registry.indexOf('_MORE = ['), registry.indexOf(']', registry.indexOf('_MORE = [')));
const ids = [...registry.matchAll(/Provider\("([a-z_]+)"/g), ...more.matchAll(/\("([a-z_]+)", "[^"]+"\)/g)].map(m => m[1]);

test('every provider has key help with a safe link', () => {
  assert.ok(ids.length > 40, 'found the providers in registry.py');
  for (const id of ids) {
    assert.ok(KEY_HELP[id], id + ' has key help');
    const h = keyHelp({ id, name: id });
    assert.equal(h.steps.length, 3, id + ' has three steps');
    if (h.url) assert.match(h.url, /^https:\/\/[^\s"<>]+$/, id + ' link');
  }
  // Only servers you run yourself have no sign-up page.
  assert.deepEqual(ids.filter(id => !KEY_HELP[id].url).sort(), ['openai_compatible', 'vllm']);
});

test('the help box shows the steps, the cost and the link', () => {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const html = keyHelpHTML({ id: 'gemini', name: 'Google Gemini' }, { open: true, esc, icon: () => '' });
  assert.match(html, /<details class="kh" open>/);
  assert.match(html, /How to get a Google Gemini key/);
  assert.match(html, /Free to start/);
  assert.match(html, /href="https:\/\/aistudio\.google\.com\/app\/apikey" target="_blank" rel="noopener noreferrer"/);
  assert.equal((html.match(/<li>/g) || []).length, 3);
  // Forge for Windows opens the page in the browser instead.
  const desk = keyHelpHTML({ id: 'groq', name: 'Groq' }, { esc, icon: () => '', desktop: true });
  assert.match(desk, /data-act="dk-open-url" data-url="https:\/\/console\.groq\.com\/keys"/);
  assert.doesNotMatch(desk, / open>/);
  // A provider name is escaped.
  assert.match(keyHelpHTML({ id: 'x', name: '<b>' }, { esc, icon: () => '' }), /&lt;b>/);
  assert.ok(startsFree('groq') && !startsFree('openai'));
});
