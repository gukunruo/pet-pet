import { isLocalEndpoint } from './ai'
import type { ModelConfig } from './types'

export const PET_VOICE_MAX_MS = 45_000
export const PET_VOICE_MAX_BYTES = 2 * 1024 * 1024
export const PET_VOICE_MIME = 'audio/webm;codecs=opus'

export type PetVoiceResult = { ok: true; text: string } | { ok: false; error: string }

/** OpenAI 的旧配置可直接录音，其他兼容服务由用户填入其支持的转写模型。 */
export function speechModelFor(config?: ModelConfig): string {
  if (!config) return ''
  if (config.speechModel?.trim()) return config.speechModel.trim()
  try {
    const url = new URL(config.speechBaseUrl?.trim() || config.baseUrl)
    return url.origin === 'https://api.openai.com' ? 'whisper-1' : ''
  } catch {
    return ''
  }
}

/** 单独配置转写服务时，只使用该服务的 Key。 */
export function voiceConfigFor(config?: ModelConfig): { url: URL; model: string; apiKey: string } | null {
  if (!config) return null
  const model = speechModelFor(config)
  const separate = config.speechBaseUrl?.trim()
  const baseUrl = separate || config.baseUrl
  const apiKey = (separate ? config.speechApiKey ?? '' : config.apiKey).trim()
  if (!model || (!apiKey && !isLocalEndpoint(baseUrl))) return null
  try {
    const url = new URL(baseUrl)
    if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalEndpoint(baseUrl)))) return null
    return { url, model, apiKey }
  } catch {
    return null
  }
}
