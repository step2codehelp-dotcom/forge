// How big a model is, judged from its name. Builds give small models less design freedom (they stick to
// Forge UI), and the app warns when a small model is picked for Code. Used by the app and the admin console.
/** small | standard | large: how much design freedom a model gets. Small models stay inside the kit. */
export function modelTier(model, label) {
  const m = model || {};
  if (m.mode === 'mock') return 'small';
  const s = [m.model, m.name, m.id, label].filter(Boolean).join(' ').toLowerCase();
  if (/\b(nano|mini|lite|tiny|small|haiku|phi|tinyllama|smollm|lightning|flint|ember|nemo|ministral)\b|[-:/_ ](?:0|[1-9]|1[0-4])(?:\.\d+)?b\b|\ba\d(?:\.\d)?b\b|flash-lite|:free\b.*\b(7|8|9|12|14)b\b/.test(s)) return 'small';
  if (/\b(pro|opus|sonnet|ultra|max|large|reasoner)\b|gpt-5|gpt-4\.1(?!-(mini|nano))|gpt-4o(?!-mini)|\bo3\b|\bo4\b|deepseek|qwen3-coder|qwen3-235b|qwen-?max|gpt-oss-120b|kimi|glm-4\.[5-9]|glm-5|grok|(70|72|90|120|235|405|480)b\b|mistral-large|claude/.test(s)) return 'large';
  return 'standard';
}

/** Can this model read pictures? Known by name, like the server's registry.can_see. The art director needs one. */
export function canSee(name) {
  return /vision|(^|[-_/.:])vl([-_/.:]|$)|gpt-4o|gpt-4\.1|gpt-5|claude|gemini|gemma-?[34]|llama-?4|pixtral|mistral-(small|medium)-3|qwen[\d.]*-?vl|qwen3\.5|llava|minicpm-v|internvl|kimi-k2\.[5-9]|kimi-vl|glm-4(\.\d+)?v|phi-4-multimodal|grok-4|omni|^mock$/i.test(String(name || ''));
}
