// How to get an API key from each provider, shown in the "My keys" form and the admin's key dialog.
// Links checked on 2026-12-11. Where a provider has no stable key page, the link goes to its console
// and the steps say what to look for.
const KEYS = 'Open API keys and create a new key.';
const COPY = 'Copy the key and paste it below.';

export const KEY_HELP = {
  openai: {
    url: 'https://platform.openai.com/api-keys', cost: 'paid', costText: 'Pay as you go. Add credit under Billing before the key works.',
    steps: ['Sign in at platform.openai.com.', 'Open API keys and choose Create new secret key.', 'Copy the key (it starts with sk-). OpenAI shows it only once.']
  },
  anthropic: {
    url: 'https://platform.claude.com/settings/keys', cost: 'paid', costText: 'Pay as you go. Buy credits under Billing before the key works.',
    steps: ['Sign in at platform.claude.com (the Claude Console).', 'Open API keys and choose Create key.', 'Copy the key (it starts with sk-ant-). It is shown only once.']
  },
  gemini: {
    url: 'https://aistudio.google.com/app/apikey', cost: 'free', costText: 'Free tier with daily limits. No card needed.',
    steps: ['Sign in to Google AI Studio with a Google account.', 'Choose Get API key, then Create API key.', 'Copy the key (it starts with AIza).']
  },
  azure: {
    url: 'https://portal.azure.com/', cost: 'paid', costText: 'Needs an Azure subscription. Students can get free credit with Azure for Students.',
    steps: ['In the Azure portal, create an Azure OpenAI resource.', 'In Azure AI Foundry, deploy a model and note the deployment name.', 'Back on the resource, open Keys and Endpoint. Copy KEY 1 and the Endpoint.']
  },
  bedrock: {
    url: 'https://console.aws.amazon.com/iam/home#/users', cost: 'paid', costText: 'Needs an AWS account. You pay AWS for what you use.',
    steps: ['In AWS IAM, create a user with access to Amazon Bedrock.', 'Open the user, then Security credentials, and choose Create access key.', 'Copy the access key ID and secret. Use a region where your model is offered.']
  },
  mistral: {
    url: 'https://console.mistral.ai/api-keys', cost: 'free', costText: 'Free Experiment plan with limits (needs a phone number).',
    steps: ['Sign in at console.mistral.ai and pick a plan (Experiment is free).', KEYS, COPY]
  },
  deepseek: {
    url: 'https://platform.deepseek.com/api_keys', cost: 'paid', costText: 'Low prices, but you top up your balance first.',
    steps: ['Sign in at platform.deepseek.com and top up a small amount.', 'Open API keys and choose Create new API key.', 'Copy the key (it starts with sk-). It is shown only once.']
  },
  groq: {
    url: 'https://console.groq.com/keys', cost: 'free', costText: 'Free tier with per-minute limits. No card needed.',
    steps: ['Sign in at console.groq.com.', 'Open API Keys and choose Create API Key.', 'Copy the key (it starts with gsk_). It is shown only once.']
  },
  openrouter: {
    url: 'https://openrouter.ai/settings/keys', cost: 'free', costText: 'Free models end in :free. Paid models need credit.',
    steps: ['Sign in at openrouter.ai.', 'Open Keys and choose Create API key.', 'Copy the key (it starts with sk-or-). It is shown only once.']
  },
  together: {
    url: 'https://api.together.ai/settings/api-keys',
    steps: ['Sign in at together.ai and add credit under Billing if asked.', 'Open Settings, then API keys.', COPY]
  },
  xai: {
    url: 'https://console.x.ai/',
    steps: ['Sign in at console.x.ai and add credit if asked.', 'Open API Keys and choose Create API key.', 'Copy the key (it starts with xai-).']
  },
  sarvam: {
    url: 'https://dashboard.sarvam.ai/',
    steps: ['Sign in to the Sarvam AI dashboard.', 'Open API keys and create a key.', COPY]
  },
  nvidia_nim: {
    url: 'https://build.nvidia.com/', cost: 'free', costText: 'Free to try with an NVIDIA developer account.',
    steps: ['Sign in at build.nvidia.com.', 'Open any model and choose Get API Key, then Generate Key.', 'Copy the key (it starts with nvapi-). Leave the base URL empty.']
  },
  vllm: {
    steps: ['Ask whoever runs the vLLM server for its URL (it ends in /v1).', 'If the server was started with --api-key, ask for that key too.', 'Paste them below. The Forge server must be able to reach that URL.']
  },
  openai_compatible: {
    steps: ['Ask whoever runs the server for its base URL (it usually ends in /v1).', 'Ask for a key if the server needs one.', 'Paste them below with the model name that server uses.']
  },
  // More providers: the key page, or the console when there is no stable key page.
  ai21: { url: 'https://studio.ai21.com/' },
  azure_ai: { url: 'https://ai.azure.com/', steps: ['Sign in to Azure AI Foundry and open your project.', 'Deploy a model, then open its details.', 'Copy the key and the target URI (use it as the base URL).'] },
  baseten: { url: 'https://app.baseten.co/settings/api_keys' },
  cerebras: { url: 'https://cloud.cerebras.ai/', cost: 'free', costText: 'Free tier with daily limits.' },
  codestral: { url: 'https://console.mistral.ai/codestral', steps: ['Sign in at console.mistral.ai.', 'Open Codestral and create a Codestral key.', COPY] },
  cohere_chat: { url: 'https://dashboard.cohere.com/api-keys', cost: 'free', costText: 'Free trial key with limits.' },
  dashscope: { url: 'https://www.alibabacloud.com/help/en/model-studio/get-api-key', steps: ['Sign in to Alibaba Cloud Model Studio.', 'Follow the linked guide to create an API key.', COPY] },
  deepinfra: { url: 'https://deepinfra.com/dash/keys' },
  featherless_ai: { url: 'https://featherless.ai/account/api-keys' },
  fireworks_ai: { url: 'https://app.fireworks.ai/settings/users/api-keys' },
  friendliai: { url: 'https://friendli.ai/', steps: ['Sign in to Friendli Suite.', 'Open Settings, then Tokens, and create a personal access token.', COPY] },
  github: {
    url: 'https://github.com/settings/personal-access-tokens', cost: 'free', costText: 'Free with a GitHub account, with daily limits.',
    steps: ['On GitHub, open Settings, Developer settings, Fine-grained tokens.', 'Generate a new token and give it the Models permission (read-only).', 'Copy the token (it starts with github_pat_).']
  },
  huggingface: {
    url: 'https://huggingface.co/settings/tokens', cost: 'free', costText: 'Small free monthly credit for Inference Providers.',
    steps: ['Sign in at huggingface.co and open Access Tokens.', 'Create a fine-grained token that can make calls to Inference Providers.', 'Copy the token (it starts with hf_).']
  },
  hyperbolic: { url: 'https://app.hyperbolic.ai/settings' },
  inception: { url: 'https://platform.inceptionlabs.ai/' },
  lambda_ai: { url: 'https://lambda.ai/' },
  meta_llama: { url: 'https://llama.developer.meta.com/' },
  minimax: { url: 'https://platform.minimax.io/' },
  moonshot: { url: 'https://platform.kimi.ai/console/api-keys' },
  nebius: { url: 'https://tokenfactory.nebius.com/' },
  novita: { url: 'https://novita.ai/settings/key-management' },
  nscale: { url: 'https://console.nscale.com/' },
  ovhcloud: { url: 'https://endpoints.ai.cloud.ovh.net/' },
  perplexity: { url: 'https://www.perplexity.ai/account/api/keys', steps: ['Sign in at perplexity.ai and open API settings.', 'Add credit if asked, then create an API key.', 'Copy the key (it starts with pplx-).'] },
  replicate: { url: 'https://replicate.com/account/api-tokens', steps: ['Sign in at replicate.com.', 'Open API tokens and create a token.', 'Copy the token (it starts with r8_).'] },
  sambanova: { url: 'https://cloud.sambanova.ai/apis', cost: 'free', costText: 'Free tier with limits.' },
  scaleway: { url: 'https://console.scaleway.com/iam/api-keys', steps: ['Sign in to the Scaleway console.', 'Open IAM, then API keys, and generate a key.', 'Copy the secret key (not the access key).'] },
  vercel_ai_gateway: { url: 'https://vercel.com/docs/ai-gateway', steps: ['Sign in to Vercel and open AI Gateway in your team.', 'Open API keys and create a key.', COPY] },
  volcengine: { url: 'https://console.volcengine.com/ark' },
  wandb: { url: 'https://wandb.ai/authorize', steps: ['Sign in to Weights & Biases.', 'The linked page shows your API key.', COPY] },
  zai: { url: 'https://z.ai/manage-apikey/apikey-list' }
};

// The help for one provider, with general steps when the provider has none of its own.
export function keyHelp(p) {
  if (!p) return null;
  const h = KEY_HELP[p.id] || {};
  const steps = h.steps || (h.url
    ? ['Sign in to your ' + p.name + ' account (the button below opens it).', 'Look for API keys, often under Settings, and create a key.', COPY]
    : ['Sign in to your ' + p.name + ' account.', 'Look for API keys, often under Settings, and create a key.', COPY]);
  return { url: h.url || '', cost: h.cost || '', costText: h.costText || '', steps };
}

// "platform.openai.com" from a link, for the button label.
export const hostOf = url => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };

// Whether a provider lets people start without paying, for the "free" mark on its button.
export const startsFree = id => (KEY_HELP[id] || {}).cost === 'free';

// The "How to get a key" box. esc and icon come from the page drawing it. In Forge for Windows the
// link is a button the desktop app opens in the browser (desktop: true).
export function keyHelpHTML(p, { open = false, esc, icon, desktop = false }) {
  const h = keyHelp(p);
  if (!h) return '';
  const label = icon('external') + 'Open ' + esc(hostOf(h.url));
  const link = !h.url ? '' : desktop
    ? '<button type="button" class="btn sm kh-open" data-act="dk-open-url" data-url="' + esc(h.url) + '">' + label + '</button>'
    : '<a class="btn sm kh-open" href="' + esc(h.url) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
  const cost = h.cost ? '<span class="kh-cost ' + h.cost + '">' + (h.cost === 'free' ? 'Free to start' : 'Paid') + '</span>' : '';
  return '<details class="kh"' + (open ? ' open' : '') + '><summary><span class="kh-t">How to get a ' + esc(p.name) + ' key</span>' + cost + '</summary>' +
    '<ol class="kh-steps">' + h.steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    (h.costText || link ? '<div class="kh-foot"><span>' + esc(h.costText) + '</span>' + link + '</div>' : '') + '</details>';
}
