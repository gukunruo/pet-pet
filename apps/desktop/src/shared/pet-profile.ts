// 宠物的形象与性格设定：名字、物种、性格、说话风格、三种配色和小配饰。
// 原版「苔苔」是默认值；「捏宠工坊」里的对话、内置形象和手动微调都会落到这一份结构上，
// 大厅、桌宠、菜单和模型提示词都用它。

export type PetModel = 'moss' | 'naiwa'

export type PetEyes = 'open' | 'happy' | 'star'
export type PetSignature = 'moss' | 'naiwa' | 'bunny' | 'coal'

export const PET_SIGNATURE_LABELS: Record<PetSignature, string> = {
  moss: '理理小芽',
  naiwa: '捧腹大笑',
  bunny: '云朵两连蹦',
  coal: '缩成一团',
}

export interface PetProfile {
  /** 独立模型随档案保存，改名或改物种描述不会换掉造型。 */
  model: PetModel
  /** 共用苔苔骨架的预设保留自己的招牌动作，改名和换颜色时也跟随档案。 */
  signature?: 'bunny' | 'coal'
  /** 称呼，1–8 个字。 */
  name: string
  /** 物种或身份，例如「苔藓小精灵」「奶黄色小龙」。 */
  species: string
  /** 性格与背景，一两句话，用于模型提示词。 */
  persona: string
  /** 说话风格，短句。 */
  tone: string
  /** 口头禅，可以留空。 */
  catchphrase: string
  /** #RRGGBB：身体主色。 */
  bodyColor: string
  /** #RRGGBB：头顶（苔藓帽 / 毛发 / 角）的颜色。 */
  capColor: string
  /** #RRGGBB：围巾、点缀与小配饰的颜色。 */
  accentColor: string
  horns: boolean
  tail: boolean
  wings: boolean
  /** 体型倍率：0.82（小巧）到 1.18（大只），默认 1。 */
  size: number
  /** 表情：圆眼（默认）/ 笑眼 / 亮眼（星星高光）。 */
  eyes: PetEyes
  /** 脖子上的小铃铛。 */
  bell: boolean
  /** 头顶的蝴蝶结。 */
  bow: boolean
}

/** 存在「我的档案」里的一套宠物设定。 */
export interface SavedPet {
  id: string
  profile: PetProfile
  /** 保存时的时间戳（毫秒）。 */
  savedAt: number
}

export const PET_EYE_OPTIONS: { id: PetEyes; label: string }[] = [
  { id: 'open', label: '圆眼' },
  { id: 'happy', label: '笑眼' },
  { id: 'star', label: '亮眼' },
]

export const PET_SIZE_MIN = 0.82
export const PET_SIZE_MAX = 1.18
export const PET_SHELF_MAX = 6

export interface PetPreset {
  id: string
  /** 卡片上的小标题。 */
  label: string
  /** 一句话介绍。 */
  note: string
  profile: PetProfile
}

export const DEFAULT_PET_PROFILE: PetProfile = {
  model: 'moss',
  name: '苔苔',
  species: '苔藓小精灵',
  persona: '从苔藓里冒出来的小家伙，喜欢晒太阳、听雨，安安静静地陪着主人。',
  tone: '软软的，句子很短',
  catchphrase: '',
  bodyColor: '#f5ecd7',
  capColor: '#5c9a50',
  accentColor: '#df5a3b',
  horns: false,
  tail: false,
  wings: false,
  size: 1,
  eyes: 'open',
  bell: false,
  bow: false,
}

export const NAIWA_BODY_COLOR = '#ffca3c'

export const PET_PRESETS: PetPreset[] = [
  {
    id: 'moss',
    label: '苔苔',
    note: '苔藓小精灵 · 原版',
    profile: DEFAULT_PET_PROFILE,
  },
  {
    id: 'naiwa',
    label: '奶娃',
    note: '绿眼睛 · 爱撒娇',
    profile: {
      model: 'naiwa',
      name: '奶娃',
      species: '奶黄色小伙伴',
      persona: '喜欢暖乎乎的东西，吃饱了会露出小小的笑容，开心时想要抱抱。',
      tone: '软萌、爱撒娇',
      catchphrase: '抱抱！',
      bodyColor: NAIWA_BODY_COLOR,
      capColor: '#86b351',
      accentColor: '#bd623a',
      horns: false,
      tail: false,
      wings: false,
      size: 1,
      eyes: 'open',
      bell: false,
      bow: false,
    },
  },
  {
    id: 'bunny',
    label: '云朵兔',
    note: '白团子小兔 · 轻柔慢吞吞',
    profile: {
      model: 'moss',
      signature: 'bunny',
      name: '云朵',
      species: '云朵小兔',
      persona: '轻飘飘的白团子小兔，有点胆小又好奇，喜欢看云和听雨。',
      tone: '轻柔、慢吞吞',
      catchphrase: '嗯…',
      bodyColor: '#f4f2ff',
      capColor: '#cbc4f4',
      accentColor: '#f2a3bd',
      horns: false,
      tail: true,
      wings: false,
      size: 0.94,
      eyes: 'star',
      bell: false,
      bow: true,
    },
  },
  {
    id: 'coal',
    label: '小煤球',
    note: '黑煤球精灵 · 话少有点酷',
    profile: {
      model: 'moss',
      signature: 'coal',
      name: '煤球',
      species: '小煤球',
      persona: '黑乎乎圆滚滚的小煤球，外冷内热，夜里最有精神。',
      tone: '话少、有点酷',
      catchphrase: '嗯。',
      bodyColor: '#666b7a',
      capColor: '#3d4152',
      accentColor: '#f2a93b',
      horns: false,
      tail: false,
      wings: true,
      size: 1.02,
      eyes: 'open',
      bell: true,
      bow: false,
    },
  },
]

const HEX = /^#[0-9a-fA-F]{6}$/

export function normalizeHexColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX.test(value.trim()) ? value.trim().toLowerCase() : fallback
}

function text(value: unknown, fallback: string, max: number): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : fallback
}

/**
 * 读一份可能不完整、来自设置或模型输出的形象设定：缺的字段沿用 `fallback`，超长就截断，
 * 颜色不合格式就退回原值。
 */
export function sanitizePetProfile(value: unknown, fallback: PetProfile = DEFAULT_PET_PROFILE): PetProfile {
  if (!value || typeof value !== 'object') return { ...fallback }
  const v = value as Record<string, unknown>
  const nested = (key: string): Record<string, unknown> => {
    const item = v[key]
    return item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
  }
  const colors = nested('colors')
  const features = nested('features')
  const color = (flat: string, nestedKey: string, old: string): string => normalizeHexColor(v[flat] ?? colors[nestedKey], old)
  const flag = (key: string): boolean =>
    typeof v[key] === 'boolean' ? (v[key] as boolean) : typeof features[key] === 'boolean' ? (features[key] as boolean) : (fallback[key as 'horns' | 'tail' | 'wings' | 'bell' | 'bow'] as boolean)
  const sizeRaw = v.size ?? nested('shape').size
  const size = typeof sizeRaw === 'number' && Number.isFinite(sizeRaw) ? Math.round(Math.min(PET_SIZE_MAX, Math.max(PET_SIZE_MIN, sizeRaw)) * 100) / 100 : fallback.size
  const eyesRaw = v.eyes ?? nested('shape').eyes
  const eyes: PetEyes = eyesRaw === 'open' || eyesRaw === 'happy' || eyesRaw === 'star' ? eyesRaw : fallback.eyes
  const model = v.model === 'moss' || v.model === 'naiwa'
    ? v.model
    : v.species === '奶黄色小龙' ? 'naiwa' : fallback.model
  const signature = model === 'moss'
    ? v.signature === 'bunny' || v.signature === 'coal' ? v.signature
      : v.species === '云朵小兔' ? 'bunny'
      : v.species === '小煤球精灵' ? 'coal'
      : typeof v.species === 'string' ? undefined : fallback.signature
    : undefined
  return {
    model,
    ...(signature ? { signature } : {}),
    name: text(v.name, fallback.name, 8),
    species: text(v.species, fallback.species, 16),
    persona: text(v.persona, fallback.persona, 200),
    tone: text(v.tone, fallback.tone, 30),
    catchphrase: typeof v.catchphrase === 'string' ? v.catchphrase.trim().slice(0, 24) : fallback.catchphrase,
    bodyColor: color('bodyColor', 'body', fallback.bodyColor),
    capColor: color('capColor', 'cap', fallback.capColor),
    accentColor: color('accentColor', 'accent', fallback.accentColor),
    horns: flag('horns'),
    tail: flag('tail'),
    wings: flag('wings'),
    size,
    eyes,
    bell: flag('bell'),
    bow: flag('bow'),
  }
}

/** 读「我的档案」：最多 6 套，每套的设定都重新清洗一遍，坏掉的条目直接丢掉。 */
export function sanitizeSavedPets(value: unknown): SavedPet[] {
  if (!Array.isArray(value)) return []
  const out: SavedPet[] = []
  for (const item of value) {
    if (out.length >= PET_SHELF_MAX) break
    if (!item || typeof item !== 'object') continue
    const v = item as Record<string, unknown>
    if (!v.profile || typeof v.profile !== 'object') continue
    const id = typeof v.id === 'string' && v.id.trim() !== '' ? v.id.trim().slice(0, 40) : `pet-${out.length + 1}-${Date.now()}`
    const savedAt = typeof v.savedAt === 'number' && Number.isFinite(v.savedAt) ? v.savedAt : 0
    out.push({ id, profile: sanitizePetProfile(v.profile), savedAt })
  }
  return out
}

/** 两个形象设定在界面上是否一样（用于判断设置是否保存成功）。 */
export function samePetProfile(a: unknown, b: unknown): boolean {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key])
}
