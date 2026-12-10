// "My keys" kept on this PC (src/desktop-keys.js), with a fake Credential Manager and storage.
// Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPcKeys, PC_PROVIDERS } from '../src/desktop-keys.js';

function fakes() {
  const vault = new Map(), ls = new Map();
  const D = { secrets: {
    set: async (name, value) => { vault.set(name, value); return { name, last4: value.slice(-4) }; },
    delete: async name => vault.delete(name),
    list: async () => [...vault.keys()].map(name => ({ name, last4: vault.get(name).slice(-4) }))
  } };
  const store = { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) };
  return { D, store, vault, ls };
}

test('a key goes to Credential Manager; the page keeps only the last 4 and the model', async () => {
  const { D, store, vault, ls } = fakes();
  const pc = createPcKeys(D, store);
  await assert.rejects(pc.save('openai', '', 'gpt-5'), /Enter the API key/);
  await assert.rejects(pc.save('openai', 'sk-test-1234', ''), /model/);
  const r = await pc.save('openai', '  sk-test-abcd1234  ', 'gpt-5');
  assert.deepEqual(r, { last4: '1234', model: 'gpt-5' });
  assert.equal(vault.get('provider:key-openai'), 'sk-test-abcd1234');
  assert.ok(!ls.get('forge.pcKeys').includes('sk-test'));
  assert.deepEqual(pc.list().map(k => [k.id, k.last4, k.model]), [['openai', '1234', 'gpt-5']]);
  // Empty key: keep the saved one, change the model.
  await pc.save('openai', '', 'gpt-5-mini');
  assert.equal(vault.get('provider:key-openai'), 'sk-test-abcd1234');
  assert.equal(pc.modelFor('openai'), 'gpt-5-mini');
  // A new start reads the same entries back.
  assert.deepEqual(createPcKeys(D, store).get('openai'), { last4: '1234', model: 'gpt-5-mini' });
});

test('stream() says where to call and which Credential Manager entry to use', async () => {
  const { D, store } = fakes();
  const pc = createPcKeys(D, store);
  assert.equal(pc.stream('anthropic'), null);
  await pc.save('anthropic', 'sk-ant-test-9999', 'claude-sonnet-5-5');
  assert.deepEqual(pc.stream('anthropic'), { kind: 'openai', baseUrl: 'https://api.anthropic.com/v1', keyName: 'provider:key-anthropic', source: 'Anthropic', options: { max_tokens: 16000 } });
  await pc.save('groq', 'gsk-test-7777', 'openai/gpt-oss-120b');
  assert.equal(pc.stream('groq').options, null);
});

test('only providers with an OpenAI-compatible API can keep keys on this PC', async () => {
  const { D, store } = fakes();
  const pc = createPcKeys(D, store);
  for (const id of ['azure', 'bedrock', 'sarvam', 'cohere_chat']) {
    assert.equal(pc.supports(id), false);
    await assert.rejects(pc.save(id, 'k-1234', 'm'), /Forge server/);
  }
  for (const p of PC_PROVIDERS) {
    assert.match(p.base, /^https:\/\/[^/]+\.[a-z]+\//);
    assert.ok(p.models.length && p.models.some(m => m.code), p.id + ' suggests a model for code');
  }
});

test('remove() and check() keep the list in step with Credential Manager', async () => {
  const { D, store, vault } = fakes();
  const pc = createPcKeys(D, store);
  await pc.save('openai', 'sk-test-1111', 'gpt-5');
  await pc.save('mistral', 'ms-test-2222', 'codestral-latest');
  await pc.remove('openai');
  assert.equal(vault.has('provider:key-openai'), false);
  assert.deepEqual(pc.list().map(k => k.id), ['mistral']);
  vault.delete('provider:key-mistral');        // removed in Credential Manager itself
  assert.equal(await pc.check(), true);
  assert.deepEqual(pc.list(), []);
  assert.equal(await pc.check(), false);
});

test('bad stored data is ignored', () => {
  const { D, store } = fakes();
  store.setItem('forge.pcKeys', JSON.stringify({ openai: { last4: '1234', model: 'gpt-5' }, evil: { last4: 'x' }, gemini: 'nope', groq: { model: 'x' } }));
  assert.deepEqual(createPcKeys(D, store).list().map(k => k.id), ['openai']);
  store.setItem('forge.pcKeys', '{not json');
  assert.deepEqual(createPcKeys(D, store).list(), []);
});
