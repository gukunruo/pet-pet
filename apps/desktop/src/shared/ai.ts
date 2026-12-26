// 模型 API：共用 OpenAI 兼容的 /chat/completions 客户端来处理宠物气泡、聊天和捏宠工坊。
// 主进程、桌宠进程与浏览器的本地替身都直接调用这里，所以行为与报错一致。
import { sanitizePetProfile, type PetProfile } from './pet-profile'
import { APP_NAME } from './brand'
import type { ModelConfig } from './types'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: 'config' | 'network' | 'auth' | 'notfound' | 'rate' | 'server' | 'timeout' | 'data',
  ) {
    super(message)
    this.name = 'AiError'
  }
}

export interface ModelTestResult {
  ok: boolean
  latencyMs?: number
  reply?: string
  error?: string
  /** 失败时的分类：config / network / auth / notfound / rate / server / timeout / data / unknown。 */
  code?: string
}

export type PetLineKind = 'pat' | 'hello' | 'observe' | 'weather' | 'sunset' | 'wake' | 'activity'

export interface PetLineRequest {
  kind: PetLineKind
  /** 此刻发生的事，中文短句，交给模型当素材。 */
  facts: string
}

export interface PetLineResult {
  ok: boolean
  text?: string
  error?: string
}

export const PET_CHAT_MAX_INPUT = 600
export const PET_CHAT_HISTORY_LIMIT = 12
const PET_CHAT_ACTIONS = ['wave', 'jump', 'signature', 'walk'] as const
export type PetChatAction = (typeof PET_CHAT_ACTIONS)[number]
export type PetChatMessage = { role: 'user' | 'assistant'; content: string }
export type PetChatResult = { ok: true; text: string; action?: PetChatAction } | { ok: false; error: string }

export interface PetDesignRequest {
  instruction: string
  history: { role: 'user' | 'assistant'; content: string }[]
}

export interface PetDesignResult {
  ok: boolean
  reply?: string
  profile?: PetProfile
  error?: string
}

const LINE_KINDS: PetLineKind[] = ['pat', 'hello', 'observe', 'weather', 'sunset', 'wake', 'activity']

export function modelConfigured(config: ModelConfig | null | undefined): boolean {
  return Boolean(config && config.baseUrl.trim() !== '' && config.model.trim() !== '')
}

/** 本机或局域网里的模型服务（Ollama 之类）可以不带 API Key。 */
export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl.trim()).hostname.toLowerCase()
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    )
  } catch {
    return false
  }
}

/** 已经可以真的发请求：地址和模型都填了，并且要么有 Key，要么是本地服务。 */
export function modelUsable(config: ModelConfig | null | undefined): boolean {
  if (!modelConfigured(config)) return false
  return Boolean(config && (config.apiKey.trim() !== '' || isLocalEndpoint(config.baseUrl)))
}

function endpointFor(baseUrl: string): string {
  let url: URL
  try {
    url = new URL(baseUrl.trim())
  } catch {
    throw new AiError('接口地址格式不对，例如 https://api.openai.com/v1', 'config')
  }
  if (url.username || url.password) throw new AiError('请把密钥放在 API Key 字段，不要写在接口地址中', 'config')
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new AiError('接口地址需要以 http:// 或 https:// 开头', 'config')
  const path = url.pathname.replace(/\/+$/, '').replace(/\/audio\/transcriptions$/i, '')
  url.pathname = /\/chat\/completions$/i.test(path) ? path : path + '/chat/completions'
  url.hash = ''
  return url.toString()
}

function errorMessageFromBody(text: string, secret: string): string {
  const clean = (value: string) => (secret ? value.split(secret).join("•••") : value).replace(/\s+/g, " ").trim().slice(0, 140)
  try {
    const data = JSON.parse(text) as { error?: unknown; message?: unknown }
    const nested = data.error && typeof data.error === 'object' ? (data.error as { message?: unknown }).message : undefined
    const raw = typeof nested === 'string' ? nested : typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : ''
    return clean(raw)
  } catch {
    return clean(text)
  }
}

function contentOf(data: unknown): string {
  if (!data || typeof data !== 'object') throw new AiError('接口返回的内容无法解析', 'data')
  const root = data as Record<string, unknown>
  const choices = Array.isArray(root.choices) ? root.choices : []
  const first = choices[0] as Record<string, unknown> | undefined
  if (!first) throw new AiError('接口返回里没有 choices', 'data')
  const message = first.message as Record<string, unknown> | undefined
  let content: unknown = message?.content ?? first.text
  if (Array.isArray(content)) {
    content = content
      .map((part) => (typeof part === 'string' ? part : part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
      .join('')
  }
  if (typeof content !== 'string' || content.trim() === '') throw new AiError('接口返回里没有对话内容', 'data')
  return content.trim()
}

/** 发一次 chat completion；所有失败都变成一句可以直接给用户看的中文 AiError。 */
export async function chatCompletion(config: ModelConfig, messages: ChatMessage[], options: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {}): Promise<string> {
  if (!modelConfigured(config)) throw new AiError('请先填写接口地址和模型名称', 'config')
  const endpoint = endpointFor(config.baseUrl)
  const timeoutMs = options.timeoutMs ?? 15_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
  if (config.apiKey.trim() !== '') headers.Authorization = `Bearer ${config.apiKey.trim()}`
  const body: Record<string, unknown> = {
    model: config.model.trim(),
    messages,
    temperature: options.temperature ?? 0.8,
  }
  if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens
  let response: Response
  let text: string
  try {
    response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal, redirect: 'error' })
    text = await response.text()
  } catch (error) {
    if (controller.signal.aborted) throw new AiError('接口响应超时，请检查网络或稍后再试', 'timeout')
    if (error instanceof AiError) throw error
    throw new AiError('连不上这个接口地址，请检查地址和网络', 'network')
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    const detail = errorMessageFromBody(text, config.apiKey.trim())
    if (response.status === 401 || response.status === 403) throw new AiError(`API Key 无效或没有权限（HTTP ${response.status}）`, 'auth')
    if (response.status === 404) throw new AiError('接口地址或模型名称不对（HTTP 404）', 'notfound')
    if (response.status === 429) throw new AiError('接口请求太频繁或额度不足（HTTP 429）', 'rate')
    if (response.status >= 500) throw new AiError(`模型服务暂时不可用（HTTP ${response.status}）`, 'server')
    throw new AiError(`接口返回错误（HTTP ${response.status}）${detail ? `：${detail}` : ''}`, 'data')
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new AiError('接口返回的内容不是 JSON', 'data')
  }
  return contentOf(data)
}

export function describeAiError(error: unknown): string {
  if (error instanceof AiError) return error.message
  if (error instanceof Error && error.message) return error.message.slice(0, 140)
  return '调用模型时出了点问题'
}

/** 测试接口：发一句最短的话，看它能不能回。 */
export async function testModel(config: ModelConfig): Promise<ModelTestResult> {
  const started = Date.now()
  try {
    const reply = await chatCompletion(config, [{ role: 'user', content: '请只回复两个字：你好' }], { temperature: 0, maxTokens: 24, timeoutMs: 15_000 })
    return { ok: true, latencyMs: Date.now() - started, reply: reply.replace(/\s+/g, ' ').trim().slice(0, 40) }
  } catch (error) {
    return { ok: false, error: describeAiError(error), code: error instanceof AiError ? error.kind : 'unknown' }
  }
}

function petIdentityPrompt(profile: PetProfile): string {
  const phrase = profile.catchphrase.trim() ? `；口头禅是「${profile.catchphrase.trim()}」` : ''
  return [
    `你叫「${profile.name}」，是一只${profile.species}。`,
    `你的性格：${profile.persona}`,
    `说话风格：${profile.tone}${phrase}。`,
    `你正陪着主人在桌面应用「${APP_NAME}」里。`,
  ].join('')
}

function cleanLine(text: string, name: string): string {
  let line = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim()
  line = line.replace(/^["'“”‘’「」『』\s]+|["'“”‘’「」『』\s]+$/g, '')
  const prefix = `${name}：`
  if (line.startsWith(prefix)) line = line.slice(prefix.length).trim()
  else if (line.startsWith(`${name}:`)) line = line.slice(prefix.length).trim()
  if (line.length > 42) line = `${line.slice(0, 40)}…`
  return line
}

export function sanitizeLineRequest(value: unknown): PetLineRequest | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.kind !== 'string' || !LINE_KINDS.includes(v.kind as PetLineKind)) return null
  const facts = typeof v.facts === 'string' ? v.facts.trim().slice(0, 400) : ''
  return { kind: v.kind as PetLineKind, facts }
}

/** 让模型根据此刻的情境与宠物人设写一句很短的话。 */
export async function generatePetLine(config: ModelConfig, profile: PetProfile, request: PetLineRequest): Promise<PetLineResult> {
  if (!config.enabled) return { ok: false, error: '模型对话未开启' }
  if (!modelConfigured(config)) return { ok: false, error: '还没有配置模型 API' }
  const req = sanitizeLineRequest(request)
  if (!req) return { ok: false, error: '对话请求格式不对' }
  try {
    const raw = await chatCompletion(
      config,
      [
        { role: 'system', content: petIdentityPrompt(profile) + '请用第一人称说一句很短的口语回应：不超过 26 个字，只输出这一句话，不要引号、不要括号里的动作描写、不要换行。' },
        { role: 'user', content: `此刻的情境：${req.facts || '主人正在看着你。'}\n请说一句回应。` },
      ],
      { temperature: 0.9, maxTokens: 90, timeoutMs: 12_000 },
    )
    const line = cleanLine(raw, profile.name)
    if (!line) return { ok: false, error: '模型没有给出可用的句子' }
    return { ok: true, text: line }
  } catch (error) {
    return { ok: false, error: describeAiError(error) }
  }
}

export function sanitizeDesignRequest(value: unknown): PetDesignRequest | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.instruction !== 'string' || v.instruction.trim() === '') return null
  const history: PetDesignRequest['history'] = []
  if (Array.isArray(v.history)) {
    for (const item of v.history.slice(-10)) {
      if (!item || typeof item !== 'object') continue
      const m = item as Record<string, unknown>
      if ((m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim() !== '') {
        history.push({ role: m.role, content: m.content.trim().slice(0, 400) })
      }
    }
  }
  return { instruction: v.instruction.trim().slice(0, 600), history }
}

const DESIGN_SCHEMA = `只输出一个 JSON 对象，不要输出 markdown、代码块或解释文字。JSON 字段：
{
  "name": "宠物的称呼，1-6 个汉字",
  "species": "物种或身份，例如 奶黄色小龙，不超过 12 字",
  "persona": "性格与背景，一句 20-60 字的中文",
  "tone": "说话风格，不超过 12 字",
  "catchphrase": "口头禅，不超过 10 字，可以留空",
  "bodyColor": "#RRGGBB 身体主色",
  "capColor": "#RRGGBB 头顶（苔藓帽/毛发/角）的颜色",
  "accentColor": "#RRGGBB 围巾与小配饰的点缀色",
  "horns": true 或 false，是否有一对小角,
  "tail": true 或 false，是否有一条小尾巴,
  "wings": true 或 false，是否有一对小翅膀,
  "size": 0.82 到 1.18 之间的数字，1 是标准体型，<1 小巧，>1 大只,
  "eyes": "open"（圆眼）/ "happy"（笑眼）/ "star"（亮眼，带星星高光）,
  "bell": true 或 false，脖子上是否挂一只小铃铛,
  "bow": true 或 false，头上是否戴一只蝴蝶结,
  "reply": "一句对用户说的话，30 字以内，说明这次做了什么调整"
}
要求：
- 用户没有提到的字段保持当前档案不变。
- 颜色要搭配合适、鲜亮但协调，符合用户描述的物种与气质。
- 用户提到「大一点 / 小一点 / 胖一点」时用 size，提到「笑 / 开心」可以用 eyes=happy，提到「闪亮 / 星星眼」可以用 eyes=star，提到铃铛、蝴蝶结分别用 bell、bow。
- 外形只能通过配色与 horns / tail / wings / size / eyes / bell / bow 表达；不要承诺能变成完全不同的三维模型。`

function parseModelJson(raw: string): Record<string, unknown> | null {
  const textValue = raw.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(textValue)
  const candidate = fenced ? fenced[1].trim() : textValue
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const value = JSON.parse(candidate.slice(start, end + 1)) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** 文本聊天只接受用户和宠物的消息，最近一条必须是用户发出的。 */
export async function chatWithPet(config: ModelConfig, profile: PetProfile, value: unknown): Promise<PetChatResult> {
  if (!config.enabled) return { ok: false, error: '模型对话未开启' }
  if (!modelUsable(config)) return { ok: false, error: '请先在设置里配置模型接口' }
  const history: PetChatMessage[] = []
  if (Array.isArray(value)) {
    for (const item of value.slice(-(PET_CHAT_HISTORY_LIMIT + 1))) {
      if (!item || (item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') continue
      const content = item.content.trim().slice(0, PET_CHAT_MAX_INPUT)
      if (content) history.push({ role: item.role, content })
    }
  }
  if (history.at(-1)?.role !== 'user') return { ok: false, error: '请先写一句话' }
  try {
    const raw = await chatCompletion(config, [{
      role: 'system',
      content: petIdentityPrompt(profile) + [
        '自然地接住上文，在一到三句内回应。用户以什么语言交谈，就尽量用什么语言回应。不要声称能看到屏幕、知道用户正在做什么或替用户操作电脑。',
        '只返回 JSON 对象。text 是你要说的话。action 可省略，或填写 wave（招手）、jump（跳一下）、signature（展示自己的招牌动作）、walk（走两步）。',
        '用户明确请你做上述动作时可以选择对应动作，平时只在合适的时候配一个动作。不要把动作指令写进 text。',
      ].join('\n'),
    }, ...history], { temperature: 0.75, maxTokens: 420, timeoutMs: 25_000 })
    const parsed = parseModelJson(raw)
    const reply = typeof parsed?.text === 'string' ? parsed.text : parsed ? '' : raw
    const text = reply.trim().slice(0, PET_CHAT_MAX_INPUT)
    if (!text) return { ok: false, error: '这次回复没有文字，可以再试一次' }
    const action = PET_CHAT_ACTIONS.find((allowed) => allowed === parsed?.action)
    return action ? { ok: true, text, action } : { ok: true, text }
  } catch (error) {
    return { ok: false, error: describeAiError(error) }
  }
}

/** 捏宠工坊：让模型根据当前档案和用户的要求，返回一份调整后的宠物设定。 */
export async function designPet(config: ModelConfig, current: PetProfile, request: PetDesignRequest): Promise<PetDesignResult> {
  if (!modelConfigured(config)) return { ok: false, error: '还没有配置模型 API' }
  const req = sanitizeDesignRequest(request)
  if (!req) return { ok: false, error: '请先说说想要什么样的宠物' }
  const system: ChatMessage = {
    role: 'system',
    content: `你是桌面应用「${APP_NAME}」的宠物形象设计师。根据用户的描述设计或调整宠物档案。\n${DESIGN_SCHEMA}\n当前宠物档案：\n${JSON.stringify(current)}`,
  }
  const messages: ChatMessage[] = [system, ...req.history.map((m) => ({ role: m.role, content: m.content }) as ChatMessage), { role: 'user', content: req.instruction }]
  try {
    const raw = await chatCompletion(config, messages, { temperature: 0.55, maxTokens: 700, timeoutMs: 25_000 })
    const parsed = parseModelJson(raw)
    if (!parsed) return { ok: false, error: '模型返回的内容不是可用的形象设定，请换个说法再试一次。' }
    const profile = sanitizePetProfile({ ...parsed, model: current.model, signature: current.signature }, current)
    const reply = typeof parsed.reply === 'string' && parsed.reply.trim() !== '' ? parsed.reply.trim().slice(0, 80) : '已经按你说的调整好了。'
    return { ok: true, profile, reply }
  } catch (error) {
    return { ok: false, error: describeAiError(error) }
  }
}
