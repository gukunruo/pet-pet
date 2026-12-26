// 微缩岛场景的资产与程序化贴图。
//
// GLB 以 ?inline 形式打进渲染进程（生产环境是 data URL），因此不依赖 file:// 下的 fetch，
// 也不会触犯 CSP 的 connect-src 'none'。其余贴图全部在 canvas 上现画：云、水波法线、花瓣……
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** 读取一个内联的 GLB 并解析成场景。 */
export async function loadGlb(url: string): Promise<THREE.Group> {
  let buffer: ArrayBuffer
  if (url.startsWith('data:')) {
    const body = url.slice(url.indexOf(',') + 1)
    const binary = atob(body)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    buffer = bytes.buffer
  } else {
    buffer = await (await fetch(url)).arrayBuffer()
  }
  const loader = new GLTFLoader()
  return await new Promise<THREE.Group>((resolve, reject) => {
    loader.parse(buffer, '', (gltf) => resolve(gltf.scene), (error) => reject(error instanceof Error ? error : new Error(String(error))))
  })
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  return [canvas, ctx]
}

function canvasTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  texture.anisotropy = 4
  return texture
}

export function radialTexture(stops: [number, string][], size = 64): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size)
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  for (const [at, color] of stops) g.addColorStop(at, color)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return canvasTexture(canvas)
}

/** 一排软绵绵的云团：几个径向渐变叠在一起，再加一点噪声打散。 */
export function cloudTexture(seed = 1): THREE.CanvasTexture {
  const w = 512
  const h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  let state = seed * 9301 + 49297
  const rand = (): number => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296
  const puffs = 26
  for (let i = 0; i < puffs; i++) {
    const t = i / (puffs - 1)
    const cx = w * (0.14 + 0.72 * t) + (rand() - 0.5) * 40
    const mid = 1 - Math.abs(t - 0.5) * 2
    const cy = h * (0.56 - mid * 0.16 * rand())
    const r = 42 + mid * 70 + rand() * 22
    const g = ctx.createRadialGradient(cx, cy - r * 0.2, 0, cx, cy, r)
    g.addColorStop(0, 'rgba(255,255,255,0.55)')
    g.addColorStop(0.55, 'rgba(255,255,255,0.28)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(cx - r, cy - r * 1.3, r * 2, r * 2.4)
  }
  // 底部压一条柔和的阴影，云有体积
  ctx.globalCompositeOperation = 'source-atop'
  const shade = ctx.createLinearGradient(0, h * 0.35, 0, h)
  shade.addColorStop(0, 'rgba(110,125,150,0)')
  shade.addColorStop(1, 'rgba(105,118,140,0.34)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, w, h)
  return canvasTexture(canvas)
}

/** 可平铺的水波法线：几组整数频率的正弦叠加，首尾相接。 */
export function waterNormalTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  const image = ctx.createImageData(size, size)
  const height = (u: number, v: number): number => {
    const a = Math.sin((u * 3 + v * 2) * Math.PI * 2) * 0.5
    const b = Math.sin((u * 5 - v * 4) * Math.PI * 2 + 1.3) * 0.3
    const c = Math.sin((u * 9 + v * 7) * Math.PI * 2 + 2.1) * 0.16
    const d = Math.sin((u * 14 - v * 11) * Math.PI * 2 + 0.4) * 0.09
    return a + b + c + d
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size
      const v = y / size
      const e = 1 / size
      const dx = (height(u + e, v) - height(u - e, v)) / (2 * e) * 0.035
      const dy = (height(u, v + e) - height(u, v - e)) / (2 * e) * 0.035
      let nx = -dx
      let ny = -dy
      let nz = 1
      const len = Math.hypot(nx, ny, nz)
      nx /= len
      ny /= len
      nz /= len
      const i = (y * size + x) * 4
      image.data[i] = Math.round((nx * 0.5 + 0.5) * 255)
      image.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      image.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  const texture = canvasTexture(canvas, false)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  return texture
}

/** 一片花瓣：奶白到粉的渐变，带一点柔和的边。 */
export function petalTexture(color = '#ffd4de', deep = '#f3a7bd'): THREE.CanvasTexture {
  const size = 64
  const [canvas, ctx] = makeCanvas(size)
  ctx.translate(size / 2, size / 2)
  ctx.rotate(-0.4)
  const g = ctx.createRadialGradient(-6, -8, 2, 0, 0, 26)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.45, color)
  g.addColorStop(1, deep)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(0, -24)
  ctx.bezierCurveTo(18, -20, 24, 2, 4, 24)
  ctx.bezierCurveTo(2, 14, -2, 14, -4, 24)
  ctx.bezierCurveTo(-24, 2, -18, -20, 0, -24)
  ctx.fill()
  return canvasTexture(canvas)
}

/** 一片秋叶：橙红到金黄，中间一道浅色叶脉。 */
export function leafTexture(top = '#e3762c', bottom = '#c4462a'): THREE.CanvasTexture {
  const size = 64
  const [canvas, ctx] = makeCanvas(size)
  ctx.translate(size / 2, size / 2)
  const g = ctx.createLinearGradient(0, -24, 0, 24)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(0, -26)
  ctx.bezierCurveTo(16, -14, 22, 2, 6, 16)
  ctx.lineTo(2, 26)
  ctx.lineTo(-2, 26)
  ctx.lineTo(-6, 16)
  ctx.bezierCurveTo(-22, 2, -16, -14, 0, -26)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,225,160,0.55)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(0, -22)
  ctx.lineTo(0, 24)
  ctx.stroke()
  return canvasTexture(canvas)
}

/** 一只奶白色的蝴蝶，翅膀张开的样子。 */
export function butterflyTexture(): THREE.CanvasTexture {
  const size = 96
  const [canvas, ctx] = makeCanvas(size)
  const c = size / 2
  ctx.translate(c, c)
  ctx.fillStyle = '#fff3d6'
  ctx.strokeStyle = 'rgba(150, 120, 60, 0.35)'
  ctx.lineWidth = 2
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    ctx.beginPath()
    ctx.moveTo(2, 0)
    ctx.bezierCurveTo(8, -30, 36, -34, 34, -8)
    ctx.bezierCurveTo(32, 4, 14, 6, 2, 2)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(2, 2)
    ctx.bezierCurveTo(14, 8, 26, 14, 22, 24)
    ctx.bezierCurveTo(18, 30, 6, 20, 2, 8)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = 'rgba(240, 190, 130, 0.75)'
    ctx.beginPath()
    ctx.ellipse(22, -14, 5, 4, -0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
  ctx.fillStyle = '#6a5a48'
  ctx.beginPath()
  ctx.ellipse(0, 8, 2.4, 12, 0, 0, Math.PI * 2)
  ctx.fill()
  return canvasTexture(canvas)
}

/** 池边的蜻蜓：俯视，细长分节的身子，两对半透明的淡蓝薄翅。 */
export function dragonflyTexture(): THREE.CanvasTexture {
  const size = 96
  const [canvas, ctx] = makeCanvas(size)
  const c = size / 2
  ctx.translate(c, c)
  // 一片翅膀：从翅根往外渐淡，带几道翅脉
  const wing = (angle: number, len: number, width: number, side: number): void => {
    ctx.save()
    ctx.scale(side, 1)
    ctx.rotate(angle)
    const g = ctx.createLinearGradient(0, 0, len, 0)
    g.addColorStop(0, 'rgba(230,246,252,0.88)')
    g.addColorStop(0.65, 'rgba(208,238,248,0.62)')
    g.addColorStop(1, 'rgba(188,226,242,0.2)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(len * 0.5, 0, len * 0.5, width, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(118,168,190,0.5)'
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.strokeStyle = 'rgba(128,178,198,0.34)'
    ctx.lineWidth = 0.8
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath()
      ctx.moveTo(len * 0.12, 0)
      ctx.quadraticCurveTo(len * (0.3 + i * 0.1), -width * 0.5 * i * 0.35, len * 0.9, -width * 0.16 * i * 0.5)
      ctx.stroke()
    }
    ctx.restore()
  }
  for (const side of [-1, 1]) {
    wing(-0.14, 40, 7, side)
    wing(0.3, 34, 8.6, side)
  }
  // 胸节 + 细长分节的腹部
  ctx.fillStyle = '#2e6b64'
  ctx.beginPath()
  ctx.ellipse(0, -2, 5.2, 8.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#3a7f74'
  ctx.beginPath()
  ctx.ellipse(0, 15, 3.2, 22, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(22,56,52,0.55)'
  ctx.lineWidth = 1.1
  for (let i = 0; i < 5; i++) {
    const y = 7 + i * 7
    ctx.beginPath()
    ctx.moveTo(-3.1, y)
    ctx.lineTo(3.1, y)
    ctx.stroke()
  }
  // 一对复眼
  ctx.fillStyle = '#173b3a'
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.ellipse(side * 3.6, -7, 3.4, 4, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(255,255,255,0.5)'
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.arc(side * 4.2, -8, 1.1, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvasTexture(canvas)
}

/** 远飞的鸟：一笔会扇动的剪影。 */
export function birdTexture(): THREE.CanvasTexture {
  const size = 64
  const [canvas, ctx] = makeCanvas(size)
  ctx.translate(size / 2, size / 2)
  ctx.strokeStyle = '#2d3d3a'
  ctx.fillStyle = '#2d3d3a'
  ctx.lineWidth = 3.4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-24, -6)
  ctx.quadraticCurveTo(-12, -12, 0, 0)
  ctx.quadraticCurveTo(12, -12, 24, -6)
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(0, 2, 3.4, 6, 0, 0, Math.PI * 2)
  ctx.fill()
  return canvasTexture(canvas)
}

/** 一条竖着的细雨丝。 */
export function rainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 16
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  const g = ctx.createLinearGradient(0, 0, 0, 64)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.4, 'rgba(235,244,255,0.75)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(7, 2, 2, 60)
  return canvasTexture(canvas)
}

/** 一滴雨落在地上溅起的小水花：贴地的一圈压扁水环，上面几粒跳起来的小水珠。 */
export function splashTexture(): THREE.CanvasTexture {
  const size = 64
  const [canvas, ctx] = makeCanvas(size)
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'
  ctx.lineWidth = 2.6
  ctx.beginPath()
  ctx.ellipse(32, 46, 19, 6.5, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255,255,255,0.45)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.ellipse(32, 46, 12, 4, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = 'rgba(255,255,255,0.82)'
  const drops: [number, number, number][] = [
    [23, 30, 2.2],
    [32, 22, 2.6],
    [41, 29, 2.0],
    [27, 37, 1.5],
    [38, 36, 1.4],
  ]
  for (const [x, y, r] of drops) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  return canvasTexture(canvas)
}

/** 给小树浇水时落下来的一滴水：上尖下圆的水珠，带一点高光和淡蓝的边。 */
export function dropTexture(): THREE.CanvasTexture {
  const size = 64
  const [canvas, ctx] = makeCanvas(size)
  ctx.translate(size / 2, size / 2)
  const g = ctx.createRadialGradient(-5, 8, 1, 0, 4, 26)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.42, 'rgba(196,232,255,0.95)')
  g.addColorStop(1, 'rgba(126,190,240,0.28)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(0, -27)
  ctx.bezierCurveTo(8, -12, 17, 0, 17, 9)
  ctx.arc(0, 9, 17, 0, Math.PI)
  ctx.bezierCurveTo(-17, 0, -8, -12, 0, -27)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.beginPath()
  ctx.ellipse(-6, 8, 3.2, 5.4, 0.42, 0, Math.PI * 2)
  ctx.fill()
  return canvasTexture(canvas)
}

/** 雨后转晴时天边的一道淡彩虹：底边居中、向上拱起的半圆，两端淡出，颜色柔和不抢戏。 */
export function rainbowTexture(): THREE.CanvasTexture {
  const w = 512
  const h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  // 从外到内：红 → 橙 → 黄 → 绿 → 蓝 → 靛 → 紫，越靠内越淡
  const bands: [number, string][] = [
    [0.0, 'rgba(255,96,96,0.55)'],
    [0.16, 'rgba(255,172,72,0.5)'],
    [0.32, 'rgba(255,236,112,0.46)'],
    [0.48, 'rgba(124,214,134,0.42)'],
    [0.64, 'rgba(98,178,255,0.44)'],
    [0.8, 'rgba(152,122,240,0.4)'],
    [0.94, 'rgba(190,132,230,0.22)'],
  ]
  ctx.lineCap = 'round'
  // 用很多条很细的半透明弧叠出柔和的色带
  for (let i = 0; i < 90; i++) {
    const t = i / 89
    let color = bands[0][1]
    for (let b = 0; b < bands.length - 1; b++) {
      if (t >= bands[b][0] && t < bands[b + 1][0]) {
        const f = (t - bands[b][0]) / (bands[b + 1][0] - bands[b][0])
        color = f < 0.5 ? bands[b][1] : bands[b + 1][1]
        break
      }
    }
    ctx.strokeStyle = color
    ctx.globalAlpha = 0.14
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(w / 2, h, 226 - t * 112, Math.PI, Math.PI * 2)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  // 两端与底部淡出，让弧线像被云和地平线吃掉一样
  ctx.globalCompositeOperation = 'destination-in'
  const fade = ctx.createLinearGradient(0, 0, w, 0)
  fade.addColorStop(0, 'rgba(0,0,0,0)')
  fade.addColorStop(0.2, 'rgba(0,0,0,1)')
  fade.addColorStop(0.8, 'rgba(0,0,0,1)')
  fade.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, w, h)
  const vertical = ctx.createLinearGradient(0, 0, 0, h)
  vertical.addColorStop(0, 'rgba(0,0,0,1)')
  vertical.addColorStop(0.72, 'rgba(0,0,0,0.85)')
  vertical.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = vertical
  ctx.fillRect(0, 0, w, h)
  return canvasTexture(canvas)
}

/** 尾巴渐隐的流星。 */
export function shootingStarTexture(): THREE.CanvasTexture {
  const size = 256
  const [canvas, ctx] = makeCanvas(size)
  const g = ctx.createLinearGradient(0, 0, size, 0)
  g.addColorStop(0, 'rgba(255,255,255,0)')
  g.addColorStop(0.55, 'rgba(255,250,235,.35)')
  g.addColorStop(0.92, 'rgba(255,252,244,.95)')
  g.addColorStop(1, 'rgba(255,255,255,1)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  ctx.globalCompositeOperation = 'destination-in'
  const v = ctx.createLinearGradient(0, 0, 0, size)
  v.addColorStop(0, 'rgba(0,0,0,0)')
  v.addColorStop(0.42, 'rgba(0,0,0,.7)')
  v.addColorStop(0.5, 'rgba(0,0,0,1)')
  v.addColorStop(0.58, 'rgba(0,0,0,.7)')
  v.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = v
  ctx.fillRect(0, 0, size, size)
  return canvasTexture(canvas)
}

/** 月亮：淡灰蓝的地子，几块深浅不一的月海。 */
export function moonTexture(): THREE.CanvasTexture {
  const size = 128
  const [canvas, ctx] = makeCanvas(size)
  const c = size / 2
  ctx.clearRect(0, 0, size, size)
  ctx.save()
  ctx.beginPath()
  ctx.arc(c, c, c - 2, 0, Math.PI * 2)
  ctx.clip()
  const g = ctx.createRadialGradient(c - 10, c - 12, 4, c, c, c)
  g.addColorStop(0, '#fffdf2')
  g.addColorStop(0.7, '#eef0e4')
  g.addColorStop(1, '#d7dce0')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = 'rgba(160,175,190,0.28)'
  const seas: [number, number, number, number][] = [
    [0.42, 0.44, 0.2, 0.14], [0.62, 0.4, 0.12, 0.1], [0.54, 0.62, 0.22, 0.13], [0.34, 0.62, 0.1, 0.08],
  ]
  for (const [x, y, rx, ry] of seas) {
    ctx.beginPath()
    ctx.ellipse(size * x, size * y, size * rx, size * ry, 0.4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  return canvasTexture(canvas)
}

/** 亮晶晶的一颗星（给抚摸时的小火花用）。 */
export function sparkleTexture(): THREE.CanvasTexture {
  const size = 64
  const [canvas, ctx] = makeCanvas(size)
  ctx.translate(size / 2, size / 2)
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30)
  g.addColorStop(0, 'rgba(255,250,220,1)')
  g.addColorStop(0.25, 'rgba(255,232,160,0.7)')
  g.addColorStop(1, 'rgba(255,220,120,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const r = i % 2 === 0 ? 30 : 6
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  ctx.closePath()
  ctx.fill()
  return canvasTexture(canvas)
}

/** 一小块可平铺的苔藓颗粒噪声（灰度），给苔藓帽的凹凸用。 */
export function mossTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  const image = ctx.createImageData(size, size)
  // 每一种频率一张可循环的随机小格，双线性插值后叠起来。
  const lattice = (period: number, salt: number): ((x: number, y: number) => number) => {
    const grid = new Float32Array(period * period)
    let s = (period * 7919 + salt * 104729) >>> 0
    for (let i = 0; i < grid.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0
      grid[i] = s / 4294967296
    }
    return (x, y) => {
      const gx = x * period
      const gy = y * period
      const x0 = Math.floor(gx)
      const y0 = Math.floor(gy)
      const fx = gx - x0
      const fy = gy - y0
      const sx = fx * fx * (3 - 2 * fx)
      const sy = fy * fy * (3 - 2 * fy)
      const at = (ix: number, iy: number): number => grid[(((iy % period) + period) % period) * period + (((ix % period) + period) % period)]
      const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx
      const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx
      return top + (bottom - top) * sy
    }
  }
  const octaves: [number, number, number][] = [
    [6, 0.46, 1],
    [12, 0.3, 2],
    [24, 0.17, 3],
    [48, 0.07, 4],
  ]
  const layers = octaves.map(([p, , salt]) => lattice(p, salt))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let h = 0
      for (let i = 0; i < octaves.length; i++) h += layers[i](x / size, y / size) * octaves[i][1]
      const level = Math.max(0, Math.min(255, Math.round(h * 255)))
      const i = (y * size + x) * 4
      image.data[i] = level
      image.data[i + 1] = level
      image.data[i + 2] = level
      image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  const texture = canvasTexture(canvas, false)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(3.4, 3.4)
  return texture
}

/** 一小片针织纹，给围巾的凹凸。 */
export function knitTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, 64, 64)
  for (let i = 0; i < 8; i++) {
    const x = i * 8
    const g = ctx.createLinearGradient(x, 0, x + 8, 0)
    g.addColorStop(0, '#5a5a5a')
    g.addColorStop(0.5, '#d8d8d8')
    g.addColorStop(1, '#5a5a5a')
    ctx.fillStyle = g
    ctx.fillRect(x, 0, 8, 64)
  }
  ctx.globalAlpha = 0.25
  ctx.fillStyle = '#000'
  for (let j = 0; j < 32; j++) ctx.fillRect(0, j * 2, 64, 1)
  const texture = canvasTexture(canvas, false)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(3, 2)
  return texture
}

// ── 按正规流程给岛上材质用的可平铺程序化贴图 ──────────────────────────────────
//
// 这些贴图都在 canvas 上现算，全部无缝平铺（整数频率的噪声与正弦），作为 map（乘以顶点色）和
// bumpMap 接到材质上：让草地、灰泥、木纹、石材、屋瓦在光照下有第二层细节，而不是一整片平色。
// GLB 里的网格带盒投影 UV（世界单位 × 每材质的 uv_scale），所以贴图直接按 UV 铺开。

/** 可循环双线性值噪声：period 是每个方向上的格数（整数），返回 [0,1]。 */
function tileNoise(period: number, salt: number): (u: number, v: number) => number {
  const grid = new Float32Array(period * period)
  let s = ((period * 7919 + salt * 104729) ^ 0x9e3779b9) >>> 0
  for (let i = 0; i < grid.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0
    grid[i] = s / 4294967296
  }
  const at = (ix: number, iy: number): number => grid[(((iy % period) + period) % period) * period + (((ix % period) + period) % period)]
  return (u, v) => {
    const gx = ((u % 1) + 1) % 1 * period
    const gy = ((v % 1) + 1) % 1 * period
    const x0 = Math.floor(gx)
    const y0 = Math.floor(gy)
    const fx = gx - x0
    const fy = gy - y0
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx
    const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx
    return top + (bottom - top) * sy
  }
}

function fbmField(u: number, v: number, layers: [(u: number, v: number) => number, number][]): number {
  let sum = 0
  let weight = 0
  for (const [fn, w] of layers) {
    sum += fn(u, v) * w
    weight += w
  }
  return sum / weight
}

function hash2(x: number, y: number, salt = 0): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453
  return n - Math.floor(n)
}

function pixelTexture(size: number, shade: (u: number, v: number, x: number, y: number) => [number, number, number], srgb = true): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  const image = ctx.createImageData(size, size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = shade(x / size, y / size, x, y)
      const i = (y * size + x) * 4
      image.data[i] = Math.max(0, Math.min(255, Math.round(r * 255)))
      image.data[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)))
      image.data[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)))
      image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  const texture = canvasTexture(canvas, srgb)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  return texture
}

/** 草地细节：柔和的斑驳 + 细碎草屑 + 细短的草叶笔触；亮度围绕 0.95 微调。 */
export function grassDetailTexture(size = 512): THREE.CanvasTexture {
  const n1 = tileNoise(6, 11)
  const n2 = tileNoise(12, 23)
  const n3 = tileNoise(24, 37)
  const n4 = tileNoise(48, 53)
  const n5 = tileNoise(96, 67)
  const layers: [(u: number, v: number) => number, number][] = [
    [n1, 0.3],
    [n2, 0.26],
    [n3, 0.2],
    [n4, 0.14],
    [n5, 0.1],
  ]
  const tex = pixelTexture(size, (u, v, x, y) => {
    const h = fbmField(u, v, layers)
    let l = 0.945 + 0.12 * (h - 0.5) + (hash2(x * 0.53, y * 0.71, 5) - 0.5) * 0.04
    const r = hash2(x * 0.37 + y * 0.11, y * 0.91, 3)
    if (r < 0.035) l *= 0.9
    else if (r > 0.965) l *= 1.06
    return [l * (0.985 + 0.04 * (h - 0.5)), l, l * (0.945 + 0.035 * (h - 0.5))]
  })
  // 细短的草叶笔触：一深一浅的小弧线，近看有「草」的方向感（跨边也画，保证可平铺）。
  const canvas = tex.image as HTMLCanvasElement
  const ctx = canvas.getContext('2d')
  if (ctx) {
    let s = 1234567
    const rand = (): number => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    ctx.lineCap = 'round'
    for (let i = 0; i < 1700; i++) {
      const cx = rand() * size
      const cy = rand() * size
      const ang = -Math.PI / 2 + (rand() - 0.5) * 1.5
      const len = 3 + rand() * 6
      const dx = Math.cos(ang) * len
      const dy = Math.sin(ang) * len
      const bend = (rand() - 0.5) * 0.5
      const light = rand() > 0.5
      const alpha = 0.05 + rand() * 0.055
      ctx.strokeStyle = light ? `rgba(255,255,225,${alpha})` : `rgba(22,48,24,${alpha})`
      ctx.lineWidth = 0.9 + rand() * 0.4
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (cx + ox < -len || cx + ox > size + len || cy + oy < -len || cy + oy > size + len) continue
          ctx.beginPath()
          ctx.moveTo(cx + ox, cy + oy)
          ctx.quadraticCurveTo(cx + ox + dx * 0.5 - dy * bend, cy + oy + dy * 0.5 + dx * bend, cx + ox + dx, cy + oy + dy)
          ctx.stroke()
        }
      }
    }
  }
  tex.needsUpdate = true
  return tex
}

/** 灰泥墙：大块抹痕 + 极细的砂粒。 */
export function plasterTexture(size = 384): THREE.CanvasTexture {
  const n1 = tileNoise(3, 71)
  const n2 = tileNoise(6, 73)
  const n3 = tileNoise(14, 79)
  const n4 = tileNoise(36, 83)
  const layers: [(u: number, v: number) => number, number][] = [
    [n1, 0.4],
    [n2, 0.3],
    [n3, 0.2],
    [n4, 0.1],
  ]
  return pixelTexture(size, (u, v, x, y) => {
    const h = fbmField(u, v, layers)
    const trowel = Math.sin(v * Math.PI * 2 * 3 + n1(u, v) * 5) * 0.012
    let l = 0.96 + 0.055 * (h - 0.5) + trowel
    const r = hash2(x * 0.37, y * 0.91, 7)
    if (r < 0.02) l *= 0.95
    else if (r > 0.98) l *= 1.035
    return [l * 1.004, l, l * 0.988]
  })
}

/** 木纹：沿 U 方向拉长的细年轮与木孔，用到木板、木柱、篱笆与门上。 */
export function woodTexture(size = 512): THREE.CanvasTexture {
  const n1 = tileNoise(2, 91)
  const n2 = tileNoise(4, 93)
  const n3 = tileNoise(8, 97)
  const layers: [(u: number, v: number) => number, number][] = [
    [n1, 0.5],
    [n2, 0.3],
    [n3, 0.2],
  ]
  return pixelTexture(size, (u, v, x, y) => {
    const wob = fbmField(u, v, layers)
    const wave = Math.sin((u * 3 + v) * Math.PI * 2) * 0.3
    const rings = Math.sin((v * 26 + wob * 2.4 + wave) * Math.PI * 2) * 0.5 + 0.5
    const fine = Math.sin((v * 78 + wob * 4.6) * Math.PI * 2 + u * 5) * 0.5 + 0.5
    let l = 0.955 + (rings - 0.5) * 0.085 + (fine - 0.5) * 0.045 + (wob - 0.5) * 0.085
    // 木孔与细小的导管点：很淡，不抢主体
    const pore = hash2(Math.floor(u * 20), Math.floor(v * 64), 5)
    if (pore < 0.03) l *= 0.88
    if (hash2(x * 0.43, y * 1.13, 9) > 0.98) l *= 0.93
    return [l * 1.015, l, l * 0.955]
  })
}

/** 石材：柔和的云状明暗 + 细密的花岗岩颗粒，不再有大块的斑和生硬的裂缝。 */
export function stoneTexture(size = 512): THREE.CanvasTexture {
  const n1 = tileNoise(4, 111)
  const n2 = tileNoise(9, 113)
  const n3 = tileNoise(20, 127)
  const n4 = tileNoise(44, 131)
  const n5 = tileNoise(72, 137)
  const layers: [(u: number, v: number) => number, number][] = [
    [n1, 0.42],
    [n2, 0.28],
    [n3, 0.18],
    [n4, 0.12],
  ]
  return pixelTexture(size, (u, v, x, y) => {
    const h = fbmField(u, v, layers)
    let l = 0.95 + 0.085 * (h - 0.5)
    const g = hash2(x * 0.71, y * 0.63, 13)
    if (g < 0.055) l *= 0.9 + 0.06 * hash2(x, y, 17)
    else if (g > 0.945) l *= 1.035 + 0.03 * hash2(x, y, 19)
    const fleck = n5(u, v)
    if (fleck > 0.86) l *= 0.9
    if (fleck < 0.1) l *= 1.04
    const warm = n1(u, v)
    return [l * (0.985 + 0.03 * warm), l, l * (0.96 + 0.025 * (1 - warm))]
  })
}

/** 屋瓦：一排排微微鼓起的筒瓦（U 沿坡向：从屋脊到檐口，V 沿屋脊方向），7 行 × 14 列。 */
export function roofTileTexture(size = 512): THREE.CanvasTexture {
  const ROWS = 7
  const COLS = 14
  return pixelTexture(size, (u, v, x, y) => {
    const tu = ((u % 1) + 1) % 1 * ROWS
    const tv = ((v % 1) + 1) % 1 * COLS
    const row = Math.floor(tu)
    const col = Math.floor(tv)
    const fu = tu - row
    const fv = tv - col
    const tile = hash2(col, row, 31)
    const tile2 = hash2(col * 3 + row, row * 7 + 2, 37)
    // 每片瓦深浅、冷暖略有不同
    let l = 0.93 + 0.09 * (tile - 0.5) * 2
    // 瓦面微微鼓起：中间亮，两边暗一点
    l *= 0.955 + 0.07 * Math.sin(fv * Math.PI)
    // 瓦与瓦之间的细缝（柔和过渡，不是黑线）
    const edge = Math.min(fv, 1 - fv)
    l *= 1 - 0.12 * (1 - Math.min(1, edge / 0.075))
    // 上下搭接：上端被上一片瓦压住，有一条柔和的暗部；下端是亮边
    if (fu < 0.2) l *= 0.86 + 0.14 * (fu / 0.2) ** 0.8
    if (fu > 0.9) l *= 1.035
    // 细微噪点与纵向雨痕
    l += (hash2(x * 0.47, y * 0.61, 41) - 0.5) * 0.03
    l += Math.sin((v * 58 + tile2 * 3) * Math.PI * 2) * 0.008
    return [Math.min(1.06, l * 1.03), l * 0.965, l * 0.915]
  })
}

/** 草帽 / 草编：斜向交错的编织纹。 */
export function strawTexture(size = 256): THREE.CanvasTexture {
  return pixelTexture(size, (u, v, x, y) => {
    const a = u * 16 + v * 16
    const b = u * 16 - v * 16
    const warp = Math.sin(a * Math.PI * 2) * 0.5 + 0.5
    const weft = Math.sin(b * Math.PI * 2) * 0.5 + 0.5
    const stripe = Math.floor(a * 2) % 2 === 0 ? warp : weft
    const l = 0.94 + (stripe - 0.5) * 0.1 + (hash2(x * 0.5, y * 0.5, 61) - 0.5) * 0.035
    return [l * 1.01, l, l * 0.95]
  })
}
