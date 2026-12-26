/** 本地按模型 ID 和服务域名识别品牌；不读取密钥，不把识别当成能力探测。 */
const PROVIDERS = {
  openai: ['OpenAI', /^(?:gpt(?:-|$)|chatgpt|o[134](?:-|$)|whisper(?:-|$)|text-embedding)/i, ['openai.com']],
  anthropic: ['Anthropic', /^(?:claude|anthropic)/i, ['anthropic.com']],
  google: ['Google', /^(?:google|gemini|gemma|learnlm)/i, ['googleapis.com', 'ai.google.dev']],
  deepseek: ['DeepSeek', /^deepseek/i, ['deepseek.com']],
  qwen: ['阿里通义', /^(?:qwen|qwq|qvq|tongyi|aliyun)/i, ['aliyuncs.com', 'dashscope.com', 'alibabacloud.com']],
  zhipu: ['智谱', /^(?:zhipu|chatglm|glm(?:[-_0-9]|$)|cogview)/i, ['bigmodel.cn', 'z.ai']],
  moonshot: ['月之暗面', /^(?:moonshot|kimi)/i, ['moonshot.cn', 'moonshot.ai', 'kimi.com']],
  doubao: ['火山引擎', /^(?:doubao|seed(?:-|$)|ep-\d)/i, ['volces.com', 'volcengine.com']],
  minimax: ['MiniMax', /^(?:minimax|abab)/i, ['minimax.chat', 'minimaxi.com', 'minimax.io']],
  mistral: ['Mistral AI', /^(?:mistral|mixtral|magistral|codestral|pixtral|devstral)/i, ['mistral.ai']],
  meta: ['Meta', /^(?:meta-llama|llama)/i, ['llama.com', 'meta.ai']],
  xai: ['xAI', /^(?:xai|grok)/i, ['x.ai']],
  ollama: ['Ollama', /^(?:ollama)$/i, ['ollama.com']],
  openrouter: ['OpenRouter', /^openrouter$/i, ['openrouter.ai']],
  groq: ['Groq', /^groq$/i, ['groq.com']],
  siliconcloud: ['硅基流动', /^(?:siliconflow|siliconcloud)$/i, ['siliconflow.cn', 'siliconflow.com']],
  cohere: ['Cohere', /^(?:cohere|command(?:-|$)|aya(?:-|$))/i, ['cohere.ai', 'cohere.com']],
  hunyuan: ['腾讯混元', /^hunyuan/i, ['hunyuan.tencent.com', 'hunyuan.cloud.tencent.com']],
  baidu: ['百度文心', /^(?:baidu|ernie)/i, ['baidubce.com', 'baidu.com']],
  azure: ['Microsoft Azure', /^azure$/i, ['azure.com', 'azure.us']],
  bedrock: ['Amazon Bedrock', /^bedrock$/i, ['amazonaws.com', 'api.aws']],
  stepfun: ['阶跃星辰', /^(?:stepfun|step-?\d)/i, ['stepfun.com']],
  xiaomimimo: ['小米 MiMo', /^(?:xiaomi|mimo)/i, ['xiaomimimo.com']],
} as const
export type AiProvider = keyof typeof PROVIDERS | 'unknown'
const keys = Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[]

export function providerName(provider: AiProvider): string {
  return provider === 'unknown' ? '自定义接口' : PROVIDERS[provider][0]
}

export function providerForEndpoint(address: string): AiProvider {
  try {
    const { hostname, port } = new URL(address)
    const host = hostname.toLowerCase().replace(/\.$/, '')
    if (port === '11434' && ['localhost', '127.0.0.1', '[::1]'].includes(host)) return 'ollama'
    return keys.find(key => PROVIDERS[key][2].some(domain => host === domain || host.endsWith('.' + domain))) ?? 'unknown'
  } catch { return 'unknown' }
}

export function providerForModel(address: string, modelId: string): AiProvider {
  // 公司网关的 openai/gpt、阿里云的 deepseek-r1 等：模型品牌和服务商可以不同。
  const parts = modelId.trim().split('/').reverse()
  for (const part of parts) {
    const key = keys.find(key => PROVIDERS[key][1].test(part.replace(/^(?:us|eu|apac|global)\./i, '')))
    if (key) return key
  }
  return providerForEndpoint(address)
}

export function endpointDisplayName(endpoint: { name: string; baseUrl: string }): string {
  if (endpoint.name) return endpoint.name
  const provider = providerForEndpoint(endpoint.baseUrl)
  if (provider !== 'unknown') return providerName(provider)
  try { return new URL(endpoint.baseUrl).host } catch { return '自定义接口' }
}
