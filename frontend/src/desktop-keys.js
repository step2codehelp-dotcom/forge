// "My keys" kept on this PC (Forge for Windows, plan task 38).
//
// In the desktop app a provider key can stay on this computer instead of the Forge server:
// - the key goes into Windows Credential Manager as 'provider:key-<provider id>'; the page keeps
//   only its last 4 characters and the chosen model (localStorage 'forge.pcKeys', no secrets);
// - answers come straight from the provider: Rust reads the key and calls the provider's
//   OpenAI-compatible API (desktop.ai.localStream with kind 'openai'), so the key never reaches
//   the Forge server and works with no account.
// Only providers with an OpenAI-compatible API are listed here. The others (Azure OpenAI, AWS
// Bedrock, Sarvam and the "More providers" list) keep their keys on the Forge server, where
// LiteLLM calls them (plan 7.1).
//
// No desktop.js import, so this file also loads in Node for tests: pass the desktop object in.

export const PC_PROVIDERS = [
  { id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', models: [
    { id: 'gpt-5', name: 'GPT-5', code: true }, { id: 'gpt-5-mini', name: 'GPT-5 mini', code: true }, { id: 'gpt-4.1-mini', name: 'GPT-4.1 mini' }] },
  // Anthropic's OpenAI-compatible endpoint needs an output limit (plan 15: 16,000 tokens).
  { id: 'anthropic', name: 'Anthropic', base: 'https://api.anthropic.com/v1', extra: { max_tokens: 16000 }, models: [
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', code: true }, { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', code: true }, { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' }] },
  { id: 'gemini', name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', models: [
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', code: true }, { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', code: true }],
    note: 'On Google\'s free tier, prompts may be used to improve Google\'s products. Use test data only.' },
  { id: 'mistral', name: 'Mistral', base: 'https://api.mistral.ai/v1', models: [
    { id: 'codestral-latest', name: 'Codestral', code: true }, { id: 'mistral-large-latest', name: 'Mistral Large' }, { id: 'mistral-small-latest', name: 'Mistral Small' }] },
  { id: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com/v1', models: [
    { id: 'deepseek-chat', name: 'DeepSeek Chat', code: true }, { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' }] },
  { id: 'groq', name: 'Groq', base: 'https://api.groq.com/openai/v1', models: [
    { id: 'openai/gpt-oss-120b', name: 'GPT-OSS 120B', code: true }, { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B' }, { id: 'qwen/qwen3-32b', name: 'Qwen3 32B' }],
    note: 'Groq\'s free tier allows only a few thousand tokens a minute, so long answers may pause.' },
  { id: 'openrouter', name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', models: [
    { id: 'qwen/qwen3-coder:free', name: 'Qwen3 Coder (free)', code: true }, { id: 'openai/gpt-oss-120b:free', name: 'GPT-OSS 120B (free)' }],
    note: 'Free models: about 20 requests a minute and 50 a day (1,000 a day after a one-time $10 credit).' },
  { id: 'together', name: 'Together AI', base: 'https://api.together.xyz/v1', models: [
    { id: 'Qwen/Qwen3-Coder-480B-A35B-Instruct-FP8', name: 'Qwen3 Coder 480B', code: true }, { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', name: 'Llama 3.3 70B Turbo' }] },
  { id: 'xai', name: 'xAI', base: 'https://api.x.ai/v1', models: [
    { id: 'grok-code-fast-1', name: 'Grok Code Fast', code: true }, { id: 'grok-4', name: 'Grok 4', code: true }] },
  { id: 'nvidia_nim', name: 'NVIDIA NIM', base: 'https://integrate.api.nvidia.com/v1', models: [
    { id: 'qwen/qwen2.5-coder-32b-instruct', name: 'Qwen2.5 Coder 32B', code: true }, { id: 'meta/llama-3.3-70b-instruct', name: 'Llama 3.3 70B' }] }
];

const CFG = 'forge.pcKeys';
const secretName = id => 'provider:key-' + id;

/**
 * D: the desktop object (secrets.set/delete/list). store: localStorage-like (tests pass a fake).
 * Returns the API desktop-ui.js and app.js use; nothing here ever reads a key back.
 */
export function createPcKeys(D, store) {
  const st = store || (typeof localStorage !== 'undefined' ? localStorage : null);
  const byId = new Map(PC_PROVIDERS.map(p => [p.id, p]));
  let saved = read();

  function read() {
    let v = null;
    try { v = JSON.parse((st && st.getItem(CFG)) || 'null'); } catch (e) { v = null; }
    const out = {};
    if (v && typeof v === 'object') {
      Object.keys(v).forEach(id => {
        const e = v[id];
        if (byId.has(id) && e && typeof e === 'object' && e.last4) out[id] = { last4: String(e.last4).slice(-4), model: String(e.model || '') };
      });
    }
    return out;
  }
  function write() { try { if (st) st.setItem(CFG, JSON.stringify(saved)); } catch (e) { /* storage blocked */ } }
  const info = id => byId.get(id) || null;
  const defaultModel = p => ((p.models.find(m => m.code) || p.models[0] || {}).id) || '';

  return {
    providers: PC_PROVIDERS,
    supports: id => byId.has(id),
    info,
    /** { last4, model } when a key for this provider is on this PC, else null. */
    get: id => (saved[id] ? Object.assign({}, saved[id]) : null),
    /** Saved keys, in the order of PC_PROVIDERS. */
    list: () => PC_PROVIDERS.filter(p => saved[p.id]).map(p => ({ id: p.id, name: p.name, last4: saved[p.id].last4, model: saved[p.id].model || defaultModel(p), models: p.models })),
    modelFor: id => { const p = info(id); return p ? ((saved[id] && saved[id].model) || defaultModel(p)) : ''; },
    /** Save a key (or only the model when key is empty and one is saved). Returns { last4, model }. */
    async save(id, key, model) {
      const p = info(id);
      if (!p) throw new Error('This provider\'s key can only be kept on the Forge server.');
      const m = String(model || '').trim();
      if (!m) throw new Error('Enter a model id.');
      const k = String(key || '').trim();
      if (!k && !saved[id]) throw new Error('Enter the API key.');
      let last4 = saved[id] ? saved[id].last4 : null;
      if (k) last4 = (await D.secrets.set(secretName(id), k)).last4;
      saved[id] = { last4: last4, model: m };
      write();
      return Object.assign({}, saved[id]);
    },
    setModel(id, model) {
      const m = String(model || '').trim();
      if (!saved[id] || !m) return false;
      saved[id].model = m; write();
      return true;
    },
    async remove(id) {
      await D.secrets.delete(secretName(id));
      delete saved[id]; write();
    },
    /** What desktop.ai.localStream needs to call this provider with the key from Credential Manager. */
    stream(id) {
      const p = info(id);
      if (!p || !saved[id]) return null;
      return { kind: 'openai', baseUrl: p.base, keyName: secretName(id), source: p.name, options: p.extra ? Object.assign({}, p.extra) : null };
    },
    /** At start: drop entries whose key was removed in Credential Manager itself. True if anything changed. */
    async check() {
      if (!Object.keys(saved).length) return false;
      let list;
      try { list = await D.secrets.list(); } catch (e) { return false; }
      let changed = false;
      Object.keys(saved).forEach(id => {
        const e = list.find(x => x.name === secretName(id));
        if (!e) { delete saved[id]; changed = true; } else if (e.last4 && e.last4 !== saved[id].last4) { saved[id].last4 = e.last4; changed = true; }
      });
      if (changed) write();
      return changed;
    }
  };
}
