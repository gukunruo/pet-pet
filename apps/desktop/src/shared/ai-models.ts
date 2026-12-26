import type { ModelConfig, Settings } from './types'
import { speechModelFor } from './pet-voice'

export const AI_ENDPOINT_LIMIT = 16
export const AI_MODEL_LIMIT = 24
export const AI_TEXT_SCENES = ['chat', 'line', 'activity', 'design'] as const
export type AiTextScene = typeof AI_TEXT_SCENES[number]
export type AiScene = 'default' | AiTextScene | 'speech'
export type AiModelKind = 'text' | 'speech'
export interface AiModel { id: string; name: string; kind: AiModelKind }
export interface AiEndpoint { id: string; name: string; baseUrl: string; apiKey: string; models: AiModel[] }
export interface AiModels {
  enabled: boolean
  endpoints: AiEndpoint[]
  /** 文本场景省略＝跟随默认，“off”＝不调用。默认模型及转写不隐式挑选。 */
  routes: Partial<Record<AiScene, string>>
}

const emptyModel: ModelConfig = { enabled: false, baseUrl: '', apiKey: '', model: '' }
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const trimmed = (value: unknown, max: number): string => typeof value === 'string' ? value.trim().slice(0, max) : ''
const idOf = (value: unknown): string => typeof value === 'string' && /^(?!off$)[A-Za-z0-9_-]{1,80}$/.test(value) ? value : ''

export function validAiAddress(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
  } catch { return false }
}

export function sanitizeAiModels(value: unknown): AiModels | undefined {
  const raw = record(value)
  if (!Array.isArray(raw.endpoints) || typeof raw.enabled !== 'boolean') return undefined
  const endpoints: AiEndpoint[] = []
  const endpointIds = new Set<string>()
  const kinds = new Map<string, AiModelKind>()
  for (const entry of raw.endpoints.slice(0, AI_ENDPOINT_LIMIT)) {
    const e = record(entry)
    const id = idOf(e.id)
    const baseUrl = trimmed(e.baseUrl, 300)
    if (!id || endpointIds.has(id) || !validAiAddress(baseUrl)) continue
    endpointIds.add(id)
    const models: AiModel[] = []
    const names = new Set<string>()
    for (const item of (Array.isArray(e.models) ? e.models.slice(0, AI_MODEL_LIMIT) : [])) {
      const m = record(item)
      const modelId = idOf(m.id)
      const name = trimmed(m.name, 120)
      const kind = m.kind
      const key = kind + ':' + name
      if (!modelId || !name || (kind !== 'text' && kind !== 'speech') || kinds.has(modelId) || names.has(key)) continue
      kinds.set(modelId, kind)
      names.add(key)
      models.push({ id: modelId, name, kind })
    }
    endpoints.push({ id, name: trimmed(e.name, 48), baseUrl, apiKey: trimmed(e.apiKey, 600), models })
  }

  const routes: AiModels['routes'] = {}
  const requested = record(raw.routes)
  for (const scene of ['default', ...AI_TEXT_SCENES, 'speech'] as const) {
    const id = requested[scene]
    if (typeof id !== 'string' || !id) continue
    // 删除或损坏的引用停用该场景，不把数据发给另一个地址。
    routes[scene] = kinds.get(id) === (scene === 'speech' ? 'speech' : 'text') ? id : 'off'
  }
  return { enabled: raw.enabled, endpoints, routes }
}

export function aiModelsFor(settings?: Settings): AiModels {
  if (settings?.aiModels) return settings.aiModels
  const previous = settings?.model
  if (!previous) return { enabled: false, endpoints: [], routes: {} }
  const endpoints: AiEndpoint[] = []
  const routes: AiModels['routes'] = {}
  // 未填写过 Key 的出厂占位值不是账户；其余旧配置不要求重新录入。
  const untouched = previous.baseUrl === 'https://api.openai.com/v1' && previous.model === 'gpt-4o-mini' &&
    !previous.apiKey && !previous.enabled && !previous.speechModel && !previous.speechBaseUrl
  if (!untouched && validAiAddress(previous.baseUrl)) {
    const models: AiModel[] = previous.model ? [{ id: 'legacy-text', name: previous.model, kind: 'text' }] : []
    if (models.length) routes.default = 'legacy-text'
    endpoints.push({ id: 'legacy-endpoint', name: '', baseUrl: previous.baseUrl, apiKey: previous.apiKey, models })
  }
  const speech = untouched ? '' : speechModelFor(previous)
  if (speech) {
    const separate = previous.speechBaseUrl
    if (separate && validAiAddress(separate)) {
      endpoints.push({ id: 'legacy-voice', name: '原转写接口', baseUrl: separate, apiKey: previous.speechApiKey ?? '', models: [] })
    }
    const endpoint = endpoints.find(e => e.id === (separate ? 'legacy-voice' : 'legacy-endpoint'))
    if (endpoint) {
      endpoint.models.push({ id: 'legacy-speech', name: speech, kind: 'speech' })
      routes.speech = 'legacy-speech'
    }
  }
  return { enabled: previous.enabled, endpoints, routes }
}

export function aiOptions(config: AiModels, kind: AiModelKind) {
  return config.endpoints.flatMap(endpoint => endpoint.models.filter(model => model.kind === kind).map(model => ({ endpoint, model })))
}

export function modelForScene(config: AiModels, scene: AiScene) {
  const assigned = config.routes[scene] ?? (scene === 'speech' ? undefined : config.routes.default)
  if (!assigned || assigned === 'off') return undefined
  return aiOptions(config, scene === 'speech' ? 'speech' : 'text').find(({ model }) => model.id === assigned)
}

export function endpointModel(endpoint: AiEndpoint, model: AiModel, enabled = true): ModelConfig {
  return { baseUrl: endpoint.baseUrl, apiKey: endpoint.apiKey, model: model.name, enabled, ...(model.kind === 'speech' ? { speechModel: model.name } : {}) }
}

export function modelConfigForScene(settings: Settings | undefined, scene: AiScene): ModelConfig {
  const config = aiModelsFor(settings)
  const entry = modelForScene(config, scene)
  // 沿用工坊与转写过去独立于「对话」开关的行为。
  return entry ? endpointModel(entry.endpoint, entry.model, config.enabled || scene === 'design' || scene === 'speech') : emptyModel
}

/** IPC 只比较模型和目的地址，不接受渲染器指定实际网络目标。 */
export function aiDestination(settings: Settings | undefined, scene: AiScene): string {
  const entry = modelForScene(aiModelsFor(settings), scene)
  return entry ? JSON.stringify([entry.model.id, entry.endpoint.baseUrl, entry.model.name]) : ''
}

export function patchChatRoute(settings: Settings, choice: unknown): AiModels | undefined {
  const config = aiModelsFor(settings)
  if (choice !== '' && choice !== 'off' && !aiOptions(config, 'text').some(({ model }) => model.id === choice)) return undefined
  const routes = { ...config.routes }
  if (typeof choice === 'string' && choice) routes.chat = choice
  else delete routes.chat
  return { ...config, routes }
}
