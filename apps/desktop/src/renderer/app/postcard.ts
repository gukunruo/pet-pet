// 此刻明信片：把院子的一帧和一句此刻成立的话，排成一张竖版卡片。所有笔画都在本机画，
// 不联网、不用模板图；题字可以改，也可以在几句成立的句子里换。
import { APP_NAME } from '../../shared/brand'
import type { Period, Season, Strength, WeatherKind } from '../../shared/types'

export interface CaptionInput {
  season: Season
  weather: WeatherKind
  strength: Strength
  period: Period
  /** 当前节气与今天是不是交节第一天。 */
  termName?: string | null
  termFirstDay?: boolean
  /** 和这只宠物相伴了多少天（从 0 开始）。 */
  days?: number
}

const SEASON_LINES: Record<Season, string[]> = {
  spring: ['风里有花瓣的味道。', '春天的院子，一天一个样。', '花落在草上，春天就慢下来了。'],
  summer: ['草长得很高，风也慢。', '夏天的白天很长，可以慢慢过。', '蝉在树上，云在天上。'],
  autumn: ['叶子落了一地，秋天正好。', '秋天的光是暖的，风是轻的。', '风一吹，整座院子都在换颜色。'],
  winter: ['冬天的院子，连声音都是轻的。', '天冷了，苔苔的帽子更厚了。', '雪还没来的时候，冬天先安静下来。'],
}

function weatherLines(weather: WeatherKind, strength: Strength, period: Period): string[] {
  switch (weather) {
    case 'snow':
      return strength === 'strong'
        ? ['雪下得很大，院子安静下来。', '雪落在院子里，一片一片。', '大雪把整座小岛都盖成了白色。']
        : strength === 'light'
          ? ['零星的小雪，落在苔苔的帽檐上。', '雪下得很轻，像怕吵醒院子。']
          : ['下雪了，苔苔戴上了雪帽。', '雪落在院子里，一片一片。']
    case 'rain':
      return strength === 'light'
        ? ['雨不大，苔苔撑着一片叶子。', '雨落在院子里，淅淅沥沥。']
        : strength === 'strong'
          ? ['雨下得很大，池塘里开满了水花。', '雨帘把院子围了起来，苔苔躲在屋檐下。']
          : ['雨一直下，苔苔撑着叶子。', '雨落在院子里，苔苔听着。']
    case 'fog':
      return period === 'night' ? ['夜雾漫上来，路灯像隔了一层梦。', '雾里的灯很软，院子很静。'] : ['院子里起雾了，远处看不太清。', '雾很轻，院子像还没醒。']
    case 'cloud':
      return ['天阴着，院子里很安静。', '云把天遮住了，院子还是亮的。', '阴天的光很温柔，适合发呆。']
    case 'partly':
      return period === 'night' ? ['天上有云，月亮躲在后面。', '云散开了一点，夜很安静。'] : ['云散开了一点，阳光正好。', '太阳在云后面，院子还是暖的。', '云来云往，院子一直是亮的。']
    case 'sun':
      return period === 'night'
        ? ['天上没有云，今晚能看到星星。', '今晚的天很干净。', '月光落在院子里，像一层薄霜。']
        : ['阳光落在院子里，暖洋洋的。', '今天出太阳了，苔苔晒得很舒服。', '天气很好，影子都很清楚。']
    default:
      return []
  }
}

function periodLines(period: Period): string[] {
  switch (period) {
    case 'dawn':
      return ['天刚亮，院子先醒了。', '清晨的光刚落到屋顶上。']
    case 'dusk':
      return ['太阳落下去之前，把院子染成了暖色。', '黄昏很短，好在院子很慢。']
    case 'night':
      return ['夜深了，院子很安静。', '灯还亮着，夜就还不算太晚。']
    default:
      return ['白天很长，慢慢过。', '正午的院子，连影子都慢。', '此刻的光刚刚好。']
  }
}

const PLAIN_LINES = ['此刻的院子，送给你。', '和苔苔一起，看了一会儿天。', '今天也慢慢过。', '把这一刻留在院子里。', '小岛今天也在云上。', '什么都不做，也很好。']

/** 此刻成立的几句题字：先天气，再昼夜与节气，再季节、相伴的天数，最后是不挑时候的几句。不重复，至少四句。 */
export function captionLines(input: CaptionInput): string[] {
  const term: string[] = []
  if (input.termName) {
    if (input.termFirstDay) {
      term.push(`${input.termName}，今天的院子换了一页天色。`, `${input.termName}到了，慢慢过。`)
    } else {
      term.push(`正值${input.termName}，院子有自己的时辰。`)
    }
  }
  const days: string[] = (input.days ?? 0) > 0 ? [`和苔苔相伴的第 ${(input.days ?? 0) + 1} 天。`] : []
  const lines = [
    ...weatherLines(input.weather, input.strength, input.period),
    ...periodLines(input.period),
    ...term,
    ...SEASON_LINES[input.season],
    ...days,
    ...PLAIN_LINES,
  ]
  return [...new Set(lines)]
}

export type PostcardTemplate = 'classic' | 'frame' | 'letter'
export type PostcardFont = 'serif' | 'sans' | 'kai'

export const POSTCARD_TEMPLATES: { id: PostcardTemplate; label: string }[] = [
  { id: 'classic', label: '暖纸' },
  { id: 'frame', label: '白边相片' },
  { id: 'letter', label: '信笺' },
]

export const POSTCARD_FONTS: { id: PostcardFont; label: string }[] = [
  { id: 'serif', label: '宋体' },
  { id: 'sans', label: '黑体' },
  { id: 'kai', label: '楷体' },
]

export interface PostcardOptions {
  template: PostcardTemplate
  font: PostcardFont
  /** 右下角钤一枚印。 */
  seal: boolean
}

export const DEFAULT_POSTCARD_OPTIONS: PostcardOptions = { template: 'classic', font: 'serif', seal: true }

export interface PostcardContent {
  photo: HTMLImageElement
  caption: string
  /** 一行小字：地点与天气、节气、时刻，用「 · 」分开。 */
  meta: string[]
  /** 「2026.12.18」 */
  date: string
  /** 版式、题字字体与印章；不传时用暖纸 + 宋体 + 钤印。 */
  options?: PostcardOptions
}

export const POSTCARD_WIDTH = 1200
export const POSTCARD_HEIGHT = 1440

const PAPER_TOP = '#fbfaf8'
const PAPER_BOTTOM = '#f3f0e9'
const INK = '#1d2e25'
const INK_QUIET = '#5d6d64'
const ACCENT = '#3a7054'
const SEAL_RED = '#b4493a'

const FONTS: Record<PostcardFont, string> = {
  serif: '"Songti SC", "STSong", "Noto Serif CJK SC", "SimSun", serif',
  sans: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
  kai: '"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "STSong", serif',
}
const SERIF = FONTS.serif
const SANS = FONTS.sans

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, radius)
}

/** 把文字按宽度折行；中文按字折，英文和数字尽量不拆开。 */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ''
  // 连续的拉丁字母、数字当成一个整体，不让一个单词被拆到两行。
  const tokens = text.match(/[A-Za-z0-9°.,!?'-]+|\s|[^A-Za-z0-9°.,!?'-\s]/g) ?? []
  for (const token of tokens) {
    if (token === '\n') {
      lines.push(line)
      line = ''
      continue
    }
    const next = line + token
    if (line !== '' && ctx.measureText(next).width > maxWidth) {
      lines.push(line.trimEnd())
      line = token.trimStart()
    } else {
      line = next
    }
  }
  if (line !== '' || lines.length === 0) lines.push(line.trimEnd())
  return lines
}

/** 照片按 4:3 铺满，居中裁切。 */
function coverDraw(ctx: CanvasRenderingContext2D, photo: HTMLImageElement, x: number, y: number, width: number, height: number): void {
  const iw = photo.naturalWidth
  const ih = photo.naturalHeight
  if (!iw || !ih) return
  const scale = Math.max(width / iw, height / ih)
  const sw = width / scale
  const sh = height / scale
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(photo, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, width, height)
}

/** 很淡的纸纹：固定种子，每次画的颗粒一样。 */
function paperGrain(ctx: CanvasRenderingContext2D, width: number, height: number, strength = 0.05): void {
  let seed = 1907
  const next = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
  ctx.save()
  ctx.fillStyle = `rgba(92, 82, 60, ${strength})`
  for (let i = 0; i < 1500; i++) {
    const size = next() < 0.8 ? 1 : 2
    ctx.fillRect(Math.floor(next() * width), Math.floor(next() * height), size, size)
  }
  ctx.restore()
}

/** 一枚「慢」字邮戳。 */
function stamp(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color = ACCENT): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(-0.12)
  ctx.strokeStyle = color
  ctx.globalAlpha = 0.82
  ctx.lineWidth = 3.5
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.globalAlpha = 0.5
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.arc(0, 0, radius - 13, 0, Math.PI * 2)
  ctx.stroke()
  ctx.globalAlpha = 0.86
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `600 ${Math.round(radius * 0.9)}px ${SERIF}`
  ctx.fillText('慢', 0, 6)
  ctx.restore()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

interface CaptionLayout {
  fontSize: number
  lines: string[]
  lineHeight: number
  bottom: number
}

/** 题字：按宽度选一个尽量大的字号；太长就先缩字号，再折行。 */
function drawCaption(ctx: CanvasRenderingContext2D, text: string, x: number, top: number, maxWidth: number, font: PostcardFont, sizes: number[], lineFactor: number, maxLines = 3): CaptionLayout {
  const stack = FONTS[font]
  let fontSize = sizes[0]
  let lines: string[] = []
  for (const size of sizes) {
    fontSize = size
    ctx.font = `600 ${size}px ${stack}`
    lines = wrapLines(ctx, text, maxWidth)
    if (lines.length <= maxLines) break
  }
  ctx.fillStyle = INK
  ctx.font = `600 ${fontSize}px ${stack}`
  const lineHeight = Math.round(fontSize * lineFactor)
  const shown = lines.slice(0, maxLines + 1)
  shown.forEach((line, index) => {
    ctx.fillText(line, x, top + fontSize + index * lineHeight)
  })
  return { fontSize, lines: shown, lineHeight, bottom: top + fontSize + (shown.length - 1) * lineHeight + fontSize * 0.3 }
}

/** 一行小字：太长时缩字号，不折行。 */
function drawMeta(ctx: CanvasRenderingContext2D, meta: string[], x: number, baseline: number, maxWidth: number, color = INK_QUIET): void {
  const line = meta.filter(Boolean).join(' · ')
  if (!line) return
  let size = 26
  ctx.fillStyle = color
  ctx.font = `400 ${size}px ${SANS}`
  while (ctx.measureText(line).width > maxWidth && size > 18) {
    size -= 1
    ctx.font = `400 ${size}px ${SANS}`
  }
  ctx.fillText(line, x, baseline)
}

/** 页脚左侧是产品名，保留日期的版式在右侧排日期。 */
function drawFooter(ctx: CanvasRenderingContext2D, x: number, baseline: number, rightEdge: number, rightText: string): void {
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ACCENT
  ctx.font = `700 30px ${SANS}`
  ctx.fillText(APP_NAME, x, baseline)
  if (rightText) {
    ctx.fillStyle = INK_QUIET
    ctx.font = `400 24px ${SANS}`
    ctx.textAlign = 'right'
    ctx.fillText(rightText, rightEdge, baseline)
    ctx.textAlign = 'left'
  }
}

/** 暖纸：内框、圆角照片、题字 + 邮戳 + 页脚（原来的经典版式）。 */
function drawClassic(ctx: CanvasRenderingContext2D, content: PostcardContent, options: PostcardOptions): void {
  const width = POSTCARD_WIDTH
  const height = POSTCARD_HEIGHT
  const paper = ctx.createLinearGradient(0, 0, 0, height)
  paper.addColorStop(0, PAPER_TOP)
  paper.addColorStop(1, PAPER_BOTTOM)
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, width, height)
  paperGrain(ctx, width, height)

  ctx.strokeStyle = 'rgba(58, 112, 84, 0.22)'
  ctx.lineWidth = 1.5
  roundRect(ctx, 26, 26, width - 52, height - 52, 22)
  ctx.stroke()

  const photo = { x: 72, y: 72, w: width - 144, h: (width - 144) * 0.75 }
  ctx.save()
  roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 20)
  ctx.clip()
  ctx.fillStyle = PAPER_BOTTOM
  ctx.fillRect(photo.x, photo.y, photo.w, photo.h)
  coverDraw(ctx, content.photo, photo.x, photo.y, photo.w, photo.h)
  ctx.restore()
  ctx.strokeStyle = 'rgba(24, 44, 32, 0.1)'
  ctx.lineWidth = 1.5
  roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 20)
  ctx.stroke()

  const textLeft = 84
  const stampCx = width - 190
  const stampCy = photo.y + photo.h + 176
  const stampR = 82
  const captionWidth = options.seal ? stampCx - stampR - 36 - textLeft : width - textLeft * 2
  const captionTop = photo.y + photo.h + 58
  const layout = drawCaption(ctx, content.caption, textLeft, captionTop, captionWidth, options.font, [54, 48, 42, 36], 1.44)
  const metaBaseline = Math.max(layout.bottom, options.seal ? stampCy + stampR : layout.bottom) + 46
  drawMeta(ctx, content.meta, textLeft, metaBaseline, width - textLeft * 2 - 60)
  drawFooter(ctx, textLeft, height - 80, width - textLeft, content.date)
  if (options.seal) stamp(ctx, stampCx, stampCy, stampR, ACCENT)
}

/** 白边相片：像一张刚洗出来的拍立得，照片顶天立地，下面是宽宽的白边写题字。 */
function drawFrame(ctx: CanvasRenderingContext2D, content: PostcardContent, options: PostcardOptions): void {
  const width = POSTCARD_WIDTH
  const height = POSTCARD_HEIGHT
  const paper = ctx.createLinearGradient(0, 0, 0, height)
  paper.addColorStop(0, '#fbfaf7')
  paper.addColorStop(1, '#f2efe8')
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, width, height)
  paperGrain(ctx, width, height, 0.035)

  // 顶部：小字标 + 日期
  ctx.fillStyle = ACCENT
  ctx.font = `600 19px ${SANS}`
  ctx.letterSpacing = '5px'
  ctx.fillText('POSTCARD', 86, 66)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = INK_QUIET
  ctx.font = `400 22px ${SANS}`
  ctx.textAlign = 'right'
  ctx.fillText(content.date, width - 86, 66)
  ctx.textAlign = 'left'

  // 照片
  const photo = { x: 76, y: 98, w: width - 152, h: (width - 152) * 0.74 }
  ctx.save()
  roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 8)
  ctx.clip()
  ctx.fillStyle = '#e7e3da'
  ctx.fillRect(photo.x, photo.y, photo.w, photo.h)
  coverDraw(ctx, content.photo, photo.x, photo.y, photo.w, photo.h)
  ctx.restore()
  ctx.strokeStyle = 'rgba(24, 44, 32, 0.12)'
  ctx.lineWidth = 1.5
  roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 8)
  ctx.stroke()

  const textLeft = 88
  const stampCx = width - 176
  const stampCy = photo.y + photo.h + 168
  const stampR = 76
  const captionWidth = options.seal ? stampCx - stampR - 30 - textLeft : width - textLeft * 2
  const captionTop = photo.y + photo.h + 64
  const layout = drawCaption(ctx, content.caption, textLeft, captionTop, captionWidth, options.font, [58, 52, 46, 40], 1.42)
  const metaBaseline = Math.max(layout.bottom, options.seal ? stampCy + stampR : layout.bottom) + 42
  drawMeta(ctx, content.meta, textLeft, metaBaseline, width - textLeft * 2 - 40)
  drawFooter(ctx, textLeft, height - 72, width - 88, content.date)
  if (options.seal) stamp(ctx, stampCx, stampCy, stampR, ACCENT)
}

/** 信笺：米色的信纸，带几道淡淡的行线；照片嵌在白卡纸里，题字写在信纸上。 */
function drawLetter(ctx: CanvasRenderingContext2D, content: PostcardContent, options: PostcardOptions): void {
  const width = POSTCARD_WIDTH
  const height = POSTCARD_HEIGHT
  const paper = ctx.createLinearGradient(0, 0, 0, height)
  paper.addColorStop(0, '#f7f2e6')
  paper.addColorStop(1, '#efe8d7')
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, width, height)
  paperGrain(ctx, width, height, 0.055)

  // 信纸的横线
  ctx.strokeStyle = 'rgba(92, 82, 60, 0.09)'
  ctx.lineWidth = 1.2
  for (let y = 906; y <= 1290; y += 56) {
    ctx.beginPath()
    ctx.moveTo(96, y)
    ctx.lineTo(width - 96, y)
    ctx.stroke()
  }

  // 页眉
  ctx.fillStyle = INK
  ctx.font = `600 30px ${SERIF}`
  ctx.fillText('此刻的信', 96, 98)
  ctx.fillStyle = ACCENT
  ctx.font = `600 19px ${SANS}`
  ctx.letterSpacing = '5px'
  ctx.fillText('LETTER', 252, 96)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = INK_QUIET
  ctx.font = `400 22px ${SANS}`
  ctx.textAlign = 'right'
  ctx.fillText(content.date, width - 96, 96)
  ctx.textAlign = 'left'
  ctx.strokeStyle = 'rgba(58, 112, 84, 0.35)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(96, 124)
  ctx.lineTo(width - 96, 124)
  ctx.stroke()

  // 照片：放进一张白卡纸里
  const photo = { x: 150, y: 168, w: 900, h: 675 }
  ctx.save()
  ctx.shadowColor = 'rgba(40, 36, 28, 0.16)'
  ctx.shadowBlur = 22
  ctx.shadowOffsetY = 8
  ctx.fillStyle = '#fffdf8'
  roundRect(ctx, photo.x - 14, photo.y - 14, photo.w + 28, photo.h + 28, 6)
  ctx.fill()
  ctx.restore()
  ctx.save()
  roundRect(ctx, photo.x, photo.y, photo.w, photo.h, 3)
  ctx.clip()
  ctx.fillStyle = '#e7e3da'
  ctx.fillRect(photo.x, photo.y, photo.w, photo.h)
  coverDraw(ctx, content.photo, photo.x, photo.y, photo.w, photo.h)
  ctx.restore()

  const textLeft = 150
  const stampCx = width - 180
  const stampCy = photo.y + photo.h + 142
  const stampR = 74
  const captionWidth = options.seal ? stampCx - stampR - 30 - textLeft : width - textLeft - 104
  const captionTop = photo.y + photo.h + 74
  const layout = drawCaption(ctx, content.caption, textLeft, captionTop, captionWidth, options.font, [56, 50, 44, 38], 1.48)
  const metaBaseline = Math.max(layout.bottom, options.seal ? stampCy + stampR : layout.bottom) + 40
  drawMeta(ctx, content.meta, textLeft, metaBaseline, width - textLeft * 2 - 40)
  drawFooter(ctx, 96, height - 74, width - 96, '')
  if (options.seal) stamp(ctx, stampCx, stampCy, stampR, SEAL_RED)
}

/** 在给定的画布上画出整张明信片。画布按 1200 × 1440 的逻辑尺寸排版，调用方按 1 倍或 2 倍建画布。 */
export function drawPostcard(canvas: HTMLCanvasElement, content: PostcardContent, scale = 1): void {
  const width = POSTCARD_WIDTH
  const height = POSTCARD_HEIGHT
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.letterSpacing = '0px'
  const options = content.options ?? DEFAULT_POSTCARD_OPTIONS
  if (options.template === 'frame') drawFrame(ctx, content, options)
  else if (options.template === 'letter') drawLetter(ctx, content, options)
  else drawClassic(ctx, content, options)
}
