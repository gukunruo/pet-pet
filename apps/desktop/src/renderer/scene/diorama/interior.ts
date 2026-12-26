// 小屋里面：一间小小的、暖烘烘的屋子。点开小屋的门以后，「进屋」把镜头带到这间屋子里。
//
// 屋子搭在离小岛很远的上方（y = 40），岛上的太阳和天气都照不到它；灯、壁炉和炉火都是自己的。
// 后墙上的窗户是一块跟着天色变色的玻璃——白天是蓝天，傍晚是橘色，夜里是深蓝。
// 屋里按真实的家来布置：木墙裙、砌石壁炉与炉火火星、挂着帘子的窗、小圆挂钟、摆着书和盆栽的
// 搁板与书柜、圆桌上一壶两杯的茶点、冒着热气的茶壶、壁炉边码好的柴火与一张圆织毯。
import * as THREE from 'three'
import { knitTexture, plasterTexture, radialTexture, stoneTexture, woodTexture } from './assets'

export interface Interior {
  group: THREE.Group
  /** 镜头看向的点与四周预留的余量（世界坐标），由外面换算成机位。 */
  center: THREE.Vector3
  door: THREE.Object3D | undefined
  spawn: THREE.Vector3
  arrival: THREE.Vector3
  setDoor(progress: number): void
  setCameraCutaway(eye: THREE.Vector3, exploring: boolean): void
  isWalkable(x: number, z: number, radius: number): boolean
  setHearth(lit: boolean): void
  /** 每一帧：让炉火和吊灯轻轻跳，窗外的天色跟外面一致。 */
  update(time: number, dtMs: number, skyTop: THREE.Color, skyBottom: THREE.Color): void
  dispose(): void
}

const ROOM_Y = 40

export function createInterior(door?: THREE.Object3D): Interior {
  const group = new THREE.Group()
  group.name = 'CottageInterior'
  group.position.set(0, ROOM_Y, 0)

  const materials = new Map<string, THREE.MeshStandardMaterial>()
  const disposables: { dispose(): void }[] = []
  const own = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  // 室内也接上同一套程序化贴图：木地板与木家具的木纹、灰泥墙、壁炉石、地毯的织纹。
  const woodSrc = own(woodTexture())
  const plasterSrc = own(plasterTexture())
  const stoneSrc = own(stoneTexture())
  const knitSrc = own(knitTexture())
  const tex = (source: THREE.Texture, rx: number, ry: number, rotate = 0): THREE.Texture => {
    const t = source.clone()
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(rx, ry)
    if (rotate) {
      t.center.set(0.5, 0.5)
      t.rotation = rotate
    }
    t.needsUpdate = true
    return own(t)
  }
  const floorTex = tex(woodSrc, 1.4, 3.2, Math.PI / 2)
  const woodTex = tex(woodSrc, 2, 1)
  const fineWoodTex = tex(woodSrc, 3, 1.5)
  const plasterTex = tex(plasterSrc, 3, 1.6)
  const stoneTex = tex(stoneSrc, 2, 2)
  const smallStoneTex = tex(stoneSrc, 4, 4)

  /** 画一张 canvas 贴图（挂画、圆织毯）。 */
  const canvasTex = (w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas unavailable')
    draw(ctx)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    return own(texture)
  }

  /** 同一种颜色与贴图只建一份材质；全部双面，镜头在屋里也看得到墙的内侧。 */
  const mat = (color: string, roughness = 0.86, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial => {
    const mapId = extra.map ? (extra.map as THREE.Texture).uuid : ''
    const bumpId = extra.bumpMap ? (extra.bumpMap as THREE.Texture).uuid : ''
    const key = `${color}|${roughness}|${mapId}|${bumpId}|${extra.transparent ? 't' : ''}|${extra.side ?? ''}`
    let material = materials.get(key)
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide, ...extra })
      materials.set(key, material)
      disposables.push(material)
    }
    return material
  }

  // ── 基础几何小工具 ────────────────────────────────────────────────────────────

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, rotY = 0, rotZ = 0, parent: THREE.Object3D = group): THREE.Mesh => {
    const geometry = own(new THREE.BoxGeometry(w, h, d))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.rotation.y = rotY
    mesh.rotation.z = rotZ
    parent.add(mesh)
    return mesh
  }

  const cylinder = (rTop: number, rBottom: number, h: number, x: number, y: number, z: number, material: THREE.Material, segments = 20, parent: THREE.Object3D = group, rotX = 0, rotY = 0, rotZ = 0): THREE.Mesh => {
    const geometry = own(new THREE.CylinderGeometry(rTop, rBottom, h, segments))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rotX, rotY, rotZ)
    parent.add(mesh)
    return mesh
  }

  const sphere = (r: number, x: number, y: number, z: number, material: THREE.Material, sx = 1, sy = 1, sz = 1, parent: THREE.Object3D = group): THREE.Mesh => {
    const geometry = own(new THREE.SphereGeometry(r, 16, 12))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(sx, sy, sz)
    parent.add(mesh)
    return mesh
  }

  const lathe = (points: [number, number][], material: THREE.Material, x: number, y: number, z: number, seg = 28, parent: THREE.Object3D = group): THREE.Mesh => {
    const geometry = own(new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(Math.max(0.0001, r), h)), seg))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }

  const tube = (points: [number, number, number][], radius: number, material: THREE.Material, parent: THREE.Object3D = group, seg = 16, radial = 8): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
    const geometry = own(new THREE.TubeGeometry(curve, seg, radius, radial, false))
    const mesh = new THREE.Mesh(geometry, material)
    parent.add(mesh)
    return mesh
  }

  const torus = (R: number, r: number, material: THREE.Material, x: number, y: number, z: number, rotX = 0, rotY = 0, rotZ = 0, arc = Math.PI * 2, parent: THREE.Object3D = group, major = 24, minor = 8): THREE.Mesh => {
    const geometry = own(new THREE.TorusGeometry(R, r, minor, major, arc))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rotX, rotY, rotZ)
    parent.add(mesh)
    return mesh
  }

  const disc = (r: number, material: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group, rotX = 0, rotZ = 0, seg = 28): THREE.Mesh => {
    const geometry = own(new THREE.CircleGeometry(r, seg))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rotX, 0, rotZ)
    parent.add(mesh)
    return mesh
  }

  // ── 房间的壳：地板、三面墙、天花板 ──────────────────────────────────────────
  const plankA = mat('#a6794f', 0.8, { map: floorTex, bumpMap: floorTex, bumpScale: 0.45 })
  const plankB = mat('#9b6f47', 0.8, { map: floorTex, bumpMap: floorTex, bumpScale: 0.45 })
  for (let i = 0; i < 8; i++) {
    box(0.75, 0.1, 6.3, -3 + 0.375 + i * 0.75, -0.05, 0.57, i % 2 === 0 ? plankA : plankB)
  }
  const wall = mat('#f3e9d6', 0.92, { map: plasterTex, bumpMap: plasterTex, bumpScale: 0.35 })
  const wallWarm = mat('#eadcc5', 0.92, { map: plasterTex, bumpMap: plasterTex, bumpScale: 0.35 })
  const backWall = new THREE.Group()
  const frontWall = new THREE.Group()
  const sideWalls = [new THREE.Group(), new THREE.Group()]
  const roof = new THREE.Group()
  group.add(backWall, frontWall, ...sideWalls, roof)
  box(6.1, 3.05, 0.14, 0, 1.52, -2.56, wall, 0, 0, backWall)
  // 门洞是真正从墙面留出来的，不用贴一块门板遮住整面墙。
  box(2.76, 3.05, 0.14, -1.67, 1.52, 3.7, wallWarm, 0, 0, frontWall)
  box(2.17, 3.05, 0.14, 1.965, 1.52, 3.7, wallWarm, 0, 0, frontWall)
  box(1.18, 0.95, 0.14, 0.29, 2.58, 3.7, wallWarm, 0, 0, frontWall)
  for (let i = 0; i < 2; i++) box(0.14, 3.05, 6.3, (i ? 1 : -1) * 3.06, 1.52, 0.57, wallWarm, 0, 0, sideWalls[i])
  if (door) {
    door.position.set(0.86, 0, 3.67)
    frontWall.add(door)
  }
  const ceiling = mat('#7d5c40', 0.9, { map: woodTex, bumpMap: woodTex, bumpScale: 0.4 })
  box(6.14, 0.14, 6.4, 0, 3.06, 0.57, ceiling, 0, 0, roof)
  const beam = mat('#674931', 0.88, { map: woodTex, bumpMap: woodTex, bumpScale: 0.45 })
  for (const z of [-1.55, 0.4, 2.4]) box(6.1, 0.16, 0.16, 0, 2.93, z, beam, 0, 0, roof)
  box(0.16, 3.0, 0.16, -2.94, 1.5, -2.46, beam)
  box(0.16, 3.0, 0.16, 2.94, 1.5, -2.46, beam)
  // 踢脚线
  const skirting = mat('#8c6443', 0.8, { map: woodTex, bumpMap: woodTex, bumpScale: 0.4 })
  box(6.0, 0.18, 0.06, 0, 0.09, -2.46, skirting, 0, 0, backWall)
  box(0.06, 0.18, 6.1, -2.96, 0.09, 0.57, skirting, 0, 0, sideWalls[0])
  box(0.06, 0.18, 6.1, 2.96, 0.09, 0.57, skirting, 0, 0, sideWalls[1])

  // ── 木墙裙（下半截护墙板 + 竖向压条 + 腰线）────────────────────────────────
  const wainscot = mat('#c79a6a', 0.82, { map: fineWoodTex, bumpMap: fineWoodTex, bumpScale: 0.4 })
  const rail = mat('#8f6644', 0.8, { map: fineWoodTex, bumpMap: fineWoodTex, bumpScale: 0.45 })
  box(5.98, 0.74, 0.045, 0, 0.54, -2.475, wainscot)
  for (let i = 0; i < 13; i++) box(0.032, 0.74, 0.03, -2.76 + i * 0.46, 0.54, -2.442, rail)
  box(6.0, 0.06, 0.075, 0, 0.94, -2.45, rail)
  for (const [index, side] of [-1, 1].entries()) {
    const wallGroup = sideWalls[index]
    box(0.045, 0.74, 6.06, side * 2.975, 0.54, 0.57, wainscot, 0, 0, wallGroup)
    for (let i = 0; i < 12; i++) box(0.03, 0.74, 0.032, side * 2.94, 0.54, -2.25 + i * 0.55, rail, 0, 0, wallGroup)
    box(0.075, 0.06, 6.1, side * 2.95, 0.94, 0.57, rail, 0, 0, wallGroup)
  }
  for (const x of [-0.30, 0.88]) box(0.09, 2.10, 0.16, x, 1.05, 3.59, rail, 0, 0, frontWall)
  box(1.27, 0.10, 0.16, 0.29, 2.10, 3.59, rail, 0, 0, frontWall)
  for (const [x, width] of [[-1.66, 2.72], [1.94, 2.11]]) {
    box(width, 0.74, 0.045, x, 0.54, 3.6, wainscot, 0, 0, frontWall)
    box(width, 0.06, 0.075, x, 0.94, 3.57, rail, 0, 0, frontWall)
  }

  // ── 地毯：一张圆形的编织毯（canvas 画的同心编织圈）────────────────────────────
  const rugTexture = canvasTex(512, 512, (ctx) => {
    const c = 256
    ctx.fillStyle = '#a8523f'
    ctx.fillRect(0, 0, 512, 512)
    const rings: [number, string][] = [
      [0.94, '#b45b44'], [0.84, '#e9cfa9'], [0.75, '#b76048'], [0.65, '#edd8b6'],
      [0.54, '#8d9f79'], [0.44, '#efdcba'], [0.34, '#c47052'], [0.24, '#eedab6'], [0.13, '#b45b44'], [0.05, '#efdcba'],
    ]
    for (const [frac, col] of rings) {
      const r = c * frac
      ctx.beginPath()
      ctx.arc(c, c, r, 0, Math.PI * 2)
      ctx.fillStyle = col
      ctx.fill()
      // 编织的针脚：沿每圈画一圈细小的虚线
      ctx.save()
      ctx.setLineDash([5, 7])
      ctx.lineWidth = Math.max(2, r * 0.055)
      ctx.strokeStyle = 'rgba(60, 30, 20, 0.12)'
      ctx.beginPath()
      ctx.arc(c, c, r * 0.965, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
    // 细碎的挑染与一圈柔和的暗角，让毯子不是平的色环
    let s = 77
    const rnd = (): number => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
    for (let i = 0; i < 1400; i++) {
      const a = rnd() * Math.PI * 2
      const rr = Math.sqrt(rnd()) * c
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,244,220,0.06)' : 'rgba(50,25,15,0.07)'
      ctx.fillRect(c + Math.cos(a) * rr, c + Math.sin(a) * rr, 2, 2)
    }
    const g = ctx.createRadialGradient(c, c, c * 0.2, c, c, c)
    g.addColorStop(0, 'rgba(255,240,220,0.08)')
    g.addColorStop(0.8, 'rgba(30,15,8,0)')
    g.addColorStop(1, 'rgba(30,15,8,0.22)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 512, 512)
  })
  const rugMat = own(new THREE.MeshStandardMaterial({ map: rugTexture, bumpMap: rugTexture, bumpScale: 0.24, roughness: 0.96, side: THREE.DoubleSide }))
  const rugGeo = own(new THREE.CircleGeometry(1.5, 72).rotateX(-Math.PI / 2))
  const rug = new THREE.Mesh(rugGeo, rugMat)
  rug.position.set(0.05, 0.014, 0.2)
  group.add(rug)

  // ── 壁炉：一块块石头砌起来，木壁炉台，炉膛里有柴、火光与火星 ───────────────────
  const stone = mat('#9c9489', 0.95, { map: stoneTex, bumpMap: stoneTex, bumpScale: 0.55 })
  const stoneWarm = mat('#ac9a88', 0.95, { map: smallStoneTex, bumpMap: smallStoneTex, bumpScale: 0.55 })
  const stoneDark = mat('#7b736a', 0.95, { map: stoneTex, bumpMap: stoneTex, bumpScale: 0.55 })
  const stoneLight = mat('#bfb5a4', 0.95, { map: smallStoneTex, bumpMap: smallStoneTex, bumpScale: 0.55 })
  const fireX = -1.74
  // 炉前石板
  box(2.02, 0.07, 0.78, fireX, 0.035, -2.07, stoneLight)
  // 两侧石墩：一层层错缝的砌石
  const pierCourses: [number, number, number][][] = [
    [[0.44, 0.24, 0.46], [0.44, 0.26, 0.455], [0.44, 0.26, 0.46], [0.44, 0.26, 0.455], [0.44, 0.25, 0.46]],
    [[0.44, 0.24, 0.455], [0.44, 0.26, 0.46], [0.44, 0.26, 0.455], [0.44, 0.25, 0.46], [0.44, 0.26, 0.455]],
  ]
  const courseH = [0.24, 0.26, 0.26, 0.26, 0.25]
  let courseY = 0.07
  courseH.forEach((h, i) => {
    for (const [pi, px] of [[0, -2.35], [1, -1.13]] as [number, number][]) {
      const material = [stone, stoneWarm, stoneDark, stoneLight][(i + pi * 2 + ((i * 3 + pi) % 2)) % 4]
      box(pierCourses[pi][i][0], h - 0.01, pierCourses[pi][i][2], px + (i % 2 === 0 ? 0.008 : -0.008), courseY + h / 2, -2.3, material)
    }
    courseY += h
  })
  // 过梁：炉口上面两排横石
  box(0.66, 0.23, 0.46, -2.28, 0.99, -2.3, stoneWarm)
  box(0.56, 0.23, 0.455, -1.7, 0.995, -2.3, stone)
  box(0.46, 0.23, 0.46, -1.17, 0.99, -2.3, stoneDark)
  box(0.88, 0.2, 0.45, -2.2, 1.205, -2.3, stone)
  box(0.82, 0.2, 0.455, -1.32, 1.2, -2.3, stoneLight)
  // 炉口内壁：红砖衬里 + 深色炉膛
  const brick = mat('#6b4433', 0.96, { bumpMap: smallStoneTex, bumpScale: 0.4 })
  const brickDark = mat('#523428', 0.96, { bumpMap: smallStoneTex, bumpScale: 0.4 })
  box(0.05, 0.82, 0.44, -2.13, 0.48, -2.28, brick)
  box(0.05, 0.82, 0.44, -1.35, 0.48, -2.28, brick)
  box(0.83, 0.05, 0.44, -1.74, 0.875, -2.28, brick)
  const firebox = mat('#1d130e', 1)
  box(0.8, 0.8, 0.06, fireX, 0.48, -2.28, firebox)
  // 炉膛后壁的砖缝：几块深浅不一的砖，火光里隐约可见
  for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 4; k++) {
      const bx = -2.06 + k * 0.19 + (r % 2) * 0.05
      if (bx > -1.5) continue
      box(0.175, 0.15, 0.025, bx + 0.02, 0.2 + r * 0.17, -2.245, (r + k) % 2 === 0 ? brickDark : mat('#4a2e24', 1))
    }
  }
  // 木壁炉台与牛腿
  const mantel = mat('#7a5437', 0.8, { map: woodTex, bumpMap: woodTex, bumpScale: 0.45 })
  box(1.94, 0.13, 0.56, fireX, 1.37, -2.27, mantel)
  box(2.02, 0.045, 0.62, fireX, 1.455, -2.25, mantel)
  const corbel = mat('#6a472f', 0.84, { map: woodTex, bumpMap: woodTex, bumpScale: 0.4 })
  box(0.11, 0.16, 0.3, -2.52, 1.25, -2.26, corbel)
  box(0.11, 0.16, 0.3, -0.96, 1.25, -2.26, corbel)
  // 柴火与余烬
  const barkMat = mat('#4a3425', 0.95, { bumpMap: fineWoodTex, bumpScale: 0.6 })
  const cutWood = mat('#d8b389', 0.86, { bumpMap: fineWoodTex, bumpScale: 0.3 })
  cylinder(0.055, 0.06, 0.42, -1.86, 0.16, -2.06, barkMat, 12, group, Math.PI / 2)
  cylinder(0.055, 0.06, 0.42, -1.72, 0.155, -2.04, barkMat, 12, group, Math.PI / 2)
  cylinder(0.052, 0.056, 0.4, -1.79, 0.245, -2.05, barkMat, 12, group, Math.PI / 2, 0.25)
  disc(0.05, cutWood, -1.72, 0.155, -1.835, group, 0, 0, 18)
  disc(0.05, cutWood, -1.79, 0.245, -1.85, group, 0.25, 0, 18)
  const emberMat = own(new THREE.MeshBasicMaterial({ color: '#ff8f3a', toneMapped: false }))
  const embers: THREE.Mesh[] = []
  for (const [ex, ey, ez, es] of [
    [-1.88, 0.115, -2.02, 0.035],
    [-1.78, 0.11, -1.97, 0.03],
    [-1.66, 0.12, -2.01, 0.032],
    [-1.72, 0.1, -2.08, 0.026],
    [-1.84, 0.12, -2.09, 0.024],
  ] as [number, number, number, number][]) {
    embers.push(sphere(es, ex, ey, ez, emberMat, 1, 0.55, 1))
  }
  // 火焰
  const flameMat = own(new THREE.MeshBasicMaterial({ color: '#ff8a33', toneMapped: false }))
  const flameMat2 = own(new THREE.MeshBasicMaterial({ color: '#ffd066', toneMapped: false }))
  const flame1 = sphere(0.15, -1.84, 0.44, -2.04, flameMat, 1, 1.35, 0.55)
  const flame2 = sphere(0.125, -1.66, 0.42, -2.04, flameMat, 1, 1.3, 0.55)
  const flame3 = sphere(0.095, -1.75, 0.5, -2.06, flameMat, 1, 1.4, 0.5)
  const flameCore = sphere(0.08, -1.75, 0.39, -2.02, flameMat2, 1, 1.25, 0.5)
  flameCore.renderOrder = 1
  // 火星：几粒往上飘的小亮点
  const sparkTex = own(
    radialTexture(
      [
        [0, 'rgba(255,240,190,1)'],
        [0.35, 'rgba(255,170,70,0.85)'],
        [1, 'rgba(255,120,40,0)'],
      ],
      32,
    ),
  )
  const sparks: { sprite: THREE.Sprite; x: number; y: number; z: number; phase: number; speed: number; rise: number; sway: number; size: number }[] = []
  for (let i = 0; i < 9; i++) {
    const material = own(new THREE.SpriteMaterial({ map: sparkTex, transparent: true, depthWrite: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.renderOrder = 4
    group.add(sprite)
    sparks.push({
      sprite,
      x: -1.86 + (i % 3) * 0.11,
      y: 0.42 + (i % 2) * 0.06,
      z: -2.02 + ((i * 0.37) % 1) * 0.06,
      phase: (i * 0.37) % 1,
      speed: 0.24 + ((i * 0.23) % 1) * 0.14,
      rise: 0.5 + ((i * 0.41) % 1) * 0.35,
      sway: 0.04 + ((i * 0.29) % 1) * 0.05,
      size: 0.05 + ((i * 0.19) % 1) * 0.04,
    })
  }
  // 壁炉台面上的摆设：小盆栽、蜡烛、两本叠放的书
  const terracotta = mat('#b96a4b', 0.82, { bumpMap: stoneTex, bumpScale: 0.2 })
  lathe([[0, 0], [0.075, 0], [0.09, 0.025], [0.1, 0.13], [0.105, 0.14], [0.09, 0.14]], terracotta, -1.1, 1.477, -2.26, 18)
  sphere(0.115, -1.1, 1.62, -2.26, mat('#5f8f53', 0.82), 1, 0.92, 1)
  sphere(0.08, -1.02, 1.68, -2.2, mat('#74a862', 0.82), 1, 0.95, 1)
  sphere(0.07, -1.19, 1.67, -2.3, mat('#4f7f48', 0.82), 1, 0.95, 1)
  cylinder(0.045, 0.05, 0.06, -2.28, 1.51, -2.24, mat('#c9a25c', 0.4), 16)
  cylinder(0.035, 0.036, 0.14, -2.28, 1.61, -2.24, mat('#f3e7cf', 0.6), 14)
  const candleFlame = sphere(0.022, -2.28, 1.7, -2.24, flameMat, 1, 1.5, 1)
  box(0.24, 0.045, 0.18, -1.62, 1.5, -2.24, mat('#7f9b7a', 0.85), 0.12)
  box(0.21, 0.04, 0.16, -1.61, 1.542, -2.24, mat('#c97c5b', 0.85), -0.08)
  // 壁炉上方的风景画（canvas 画的远山、小屋和花田）
  const paintingTex = canvasTex(384, 264, (ctx) => {
    const sky = ctx.createLinearGradient(0, 0, 0, 160)
    sky.addColorStop(0, '#a8cbe6')
    sky.addColorStop(0.65, '#dceaf0')
    sky.addColorStop(1, '#f6ecd8')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, 384, 264)
    // 太阳与光晕
    const glow = ctx.createRadialGradient(300, 58, 4, 300, 58, 48)
    glow.addColorStop(0, 'rgba(255,244,200,0.95)')
    glow.addColorStop(0.4, 'rgba(255,224,150,0.5)')
    glow.addColorStop(1, 'rgba(255,224,150,0)')
    ctx.fillStyle = glow
    ctx.fillRect(240, 0, 130, 120)
    ctx.fillStyle = '#fff3c4'
    ctx.beginPath()
    ctx.arc(300, 58, 15, 0, Math.PI * 2)
    ctx.fill()
    // 云
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    for (const [cx, cy, cw, ch] of [[64, 52, 54, 14], [96, 44, 34, 12], [212, 76, 46, 12], [236, 68, 28, 10]]) {
      ctx.beginPath()
      ctx.ellipse(cx, cy, cw, ch, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    // 远山两层
    ctx.fillStyle = '#9fb7a6'
    ctx.beginPath()
    ctx.moveTo(0, 150)
    ctx.quadraticCurveTo(70, 92, 140, 136)
    ctx.quadraticCurveTo(200, 94, 268, 140)
    ctx.quadraticCurveTo(330, 108, 384, 142)
    ctx.lineTo(384, 264)
    ctx.lineTo(0, 264)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#86a48d'
    ctx.beginPath()
    ctx.moveTo(0, 170)
    ctx.quadraticCurveTo(90, 132, 176, 162)
    ctx.quadraticCurveTo(268, 126, 384, 166)
    ctx.lineTo(384, 264)
    ctx.lineTo(0, 264)
    ctx.closePath()
    ctx.fill()
    // 草坡与花田
    const field = ctx.createLinearGradient(0, 160, 0, 264)
    field.addColorStop(0, '#9cc177')
    field.addColorStop(1, '#6f9b5a')
    ctx.fillStyle = field
    ctx.beginPath()
    ctx.moveTo(0, 190)
    ctx.quadraticCurveTo(120, 150, 240, 182)
    ctx.quadraticCurveTo(320, 196, 384, 174)
    ctx.lineTo(384, 264)
    ctx.lineTo(0, 264)
    ctx.closePath()
    ctx.fill()
    // 一条小路
    ctx.strokeStyle = '#e5d2a8'
    ctx.lineWidth = 10
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(150, 264)
    ctx.quadraticCurveTo(180, 220, 214, 200)
    ctx.stroke()
    // 远处的小屋：白墙红顶
    ctx.fillStyle = '#f5ecd9'
    ctx.fillRect(206, 166, 36, 26)
    ctx.fillStyle = '#b9573c'
    ctx.beginPath()
    ctx.moveTo(200, 168)
    ctx.lineTo(224, 148)
    ctx.lineTo(248, 168)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#ffe6a8'
    ctx.fillRect(220, 176, 8, 9)
    // 松树
    ctx.fillStyle = '#4f7c52'
    for (const [tx, ty, ts] of [[60, 182, 1], [80, 192, 0.8], [290, 178, 1.05], [312, 188, 0.82], [332, 182, 0.7]]) {
      ctx.beginPath()
      ctx.moveTo(tx, ty - 34 * ts)
      ctx.lineTo(tx + 14 * ts, ty + 6 * ts)
      ctx.lineTo(tx - 14 * ts, ty + 6 * ts)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#6a4a34'
      ctx.fillRect(tx - 2 * ts, ty + 5 * ts, 4 * ts, 8 * ts)
      ctx.fillStyle = '#4f7c52'
    }
    // 小花点
    const blossoms: [number, number, string][] = [[36, 230, '#f5a6c2'], [66, 244, '#f6d35e'], [120, 224, '#fff5e0'], [250, 238, '#f5a6c2'], [286, 250, '#f6d35e'], [330, 226, '#f08f7a'], [160, 250, '#fff5e0'], [352, 246, '#f5a6c2']]
    for (const [fx, fy, col] of blossoms) {
      ctx.fillStyle = col
      ctx.beginPath()
      ctx.arc(fx, fy, 4.2, 0, Math.PI * 2)
      ctx.fill()
    }
    // 纸边的暗角
    const edge = ctx.createRadialGradient(192, 132, 80, 192, 132, 250)
    edge.addColorStop(0, 'rgba(0,0,0,0)')
    edge.addColorStop(1, 'rgba(40,28,16,0.22)')
    ctx.fillStyle = edge
    ctx.fillRect(0, 0, 384, 264)
  })
  const paintFrame = mat('#6c4b31', 0.8, { map: fineWoodTex, bumpMap: fineWoodTex, bumpScale: 0.4 })
  box(1.0, 0.78, 0.055, fireX, 2.2, -2.47, paintFrame)
  box(0.88, 0.66, 0.03, fireX, 2.2, -2.44, mat('#f1e5cf', 0.9))
  const paintingMat = own(new THREE.MeshStandardMaterial({ map: paintingTex, roughness: 0.9, side: THREE.DoubleSide }))
  const paintingGeo = own(new THREE.PlaneGeometry(0.76, 0.54))
  const painting = new THREE.Mesh(paintingGeo, paintingMat)
  painting.position.set(fireX, 2.2, -2.422)
  group.add(painting)

  // 壁炉右边的柴垛：六根圆木码成一个小堆，切面朝外
  for (const [lx, ly] of [
    [-0.84, 0.075], [-0.71, 0.075], [-0.58, 0.075],
    [-0.775, 0.19], [-0.645, 0.19],
    [-0.71, 0.305],
  ] as [number, number][]) {
    cylinder(0.062, 0.066, 0.46, lx, ly, -2.27, barkMat, 12, group, Math.PI / 2)
    disc(0.055, cutWood, lx, ly, -2.04, group, 0, 0, 16)
    disc(0.055, cutWood, lx, ly, -2.5, group, 0, 0, 16)
  }

  // ── 窗户（后墙右侧，玻璃会跟着外面的天色变）+ 窗帘 + 窗台小物 ─────────────────
  const windowUniforms = { uTop: { value: new THREE.Color('#9fc9ec') }, uBottom: { value: new THREE.Color('#dceaf6') } }
  const windowMaterial = new THREE.ShaderMaterial({
    uniforms: windowUniforms,
    side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uTop; uniform vec3 uBottom; varying vec2 vUv;
      void main() {
        vec3 col = mix(uBottom, uTop, smoothstep(0.05, 0.95, vUv.y));
        // 窗外：远远的两道山坡、几朵云
        float hillFar = smoothstep(0.38, 0.22, vUv.y + 0.05 * sin(vUv.x * 5.2 + 0.6));
        col = mix(col, mix(vec3(0.52, 0.66, 0.64), uBottom, 0.3), hillFar * 0.6);
        float hill = smoothstep(0.31, 0.16, vUv.y + 0.04 * sin(vUv.x * 7.5 + 2.1));
        col = mix(col, vec3(0.36, 0.55, 0.4), hill * 0.9);
        float cloud = smoothstep(0.62, 0.78, vUv.y) * smoothstep(0.30, 0.62, sin(vUv.x * 4.2 + 1.1) * 0.5 + 0.5);
        col = mix(col, vec3(1.0), cloud * 0.35);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
  own(windowMaterial)
  const paneGeo = own(new THREE.PlaneGeometry(1.5, 1.06))
  const pane = new THREE.Mesh(paneGeo, windowMaterial)
  pane.position.set(1.55, 1.74, -2.48)
  group.add(pane)
  const frame = mat('#6e4c32', 0.82, { map: woodTex, bumpMap: woodTex, bumpScale: 0.4 })
  box(1.68, 0.1, 0.11, 1.55, 2.32, -2.45, frame)
  box(1.68, 0.1, 0.11, 1.55, 1.16, -2.45, frame)
  box(0.1, 1.26, 0.11, 0.76, 1.74, -2.45, frame)
  box(0.1, 1.26, 0.11, 2.34, 1.74, -2.45, frame)
  box(0.05, 1.06, 0.09, 1.55, 1.74, -2.44, frame)
  box(1.5, 0.05, 0.09, 1.55, 1.74, -2.44, frame)
  box(1.82, 0.08, 0.28, 1.55, 1.09, -2.4, mat('#7d593d', 0.82, { map: woodTex, bumpMap: woodTex, bumpScale: 0.4 }))
  // 窗帘杆与两边的布帘
  const brass = mat('#d9b25e', 0.38, { metalness: 0.55 })
  cylinder(0.022, 0.022, 2.44, 1.55, 2.44, -2.33, mat('#5a4332', 0.78, { map: fineWoodTex, bumpMap: fineWoodTex, bumpScale: 0.3 }), 12, group, 0, 0, Math.PI / 2)
  sphere(0.048, 0.31, 2.44, -2.33, brass)
  sphere(0.048, 2.79, 2.44, -2.33, brass)
  const curtainMat = mat('#d6a283', 0.9, { bumpMap: plasterTex, bumpScale: 0.3 })
  const makeCurtain = (cx: number, width: number, side: number): void => {
    const geo = own(new THREE.PlaneGeometry(width, 1.44, 18, 8))
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const u = x / width + 0.5
      const ty = (y + 0.72) / 1.44
      const fold = Math.sin(u * Math.PI * 5 + side * 0.6) * 0.05 * (0.8 + 0.2 * ty) + Math.sin(u * Math.PI * 9 + 1.2) * 0.014
      const pinch = 1 - 0.24 * Math.exp(-Math.pow((ty - 0.42) / 0.2, 2))
      pos.setXYZ(i, x * pinch + cx, y + 1.7, -2.35 + fold + 0.02 * (1 - ty))
    }
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, curtainMat)
    group.add(mesh)
    // 束带
    box(width * 0.62, 0.055, 0.16, cx, 1.59, -2.35, mat('#b5563f', 0.85))
  }
  makeCurtain(0.67, 0.48, 1)
  makeCurtain(2.43, 0.48, -1)
  // 窗台上的小物：一盆香草和两本小书
  lathe([[0, 0], [0.06, 0], [0.072, 0.02], [0.078, 0.1], [0.082, 0.11], [0.07, 0.11]], terracotta, 2.08, 1.13, -2.27, 16)
  sphere(0.075, 2.08, 1.225, -2.27, mat('#6f9b63', 0.82), 1, 0.95, 1)
  sphere(0.05, 2.03, 1.27, -2.25, mat('#86b273', 0.82), 1, 0.9, 1)
  sphere(0.05, 2.14, 1.265, -2.29, mat('#5c8a55', 0.82), 1, 0.9, 1)
  box(0.16, 0.035, 0.12, 0.99, 1.148, -2.28, mat('#c98a68', 0.86), 0.1)
  box(0.14, 0.032, 0.11, 0.995, 1.182, -2.28, mat('#7f9b7a', 0.86), -0.06)

  // ── 挂钟（中间墙面）＋ 挂钟下的小搁板 ───────────────────────────────────────
  const clockX = -0.2
  const clockY = 2.2
  torus(0.205, 0.032, mat('#7a583c', 0.8, { map: fineWoodTex, bumpMap: fineWoodTex, bumpScale: 0.4 }), clockX, clockY, -2.47, 0, 0, 0, Math.PI * 2, group, 32, 10)
  disc(0.2, mat('#f7efdf', 0.8), clockX, clockY, -2.475, group, 0, 0, 40)
  const tickMat = mat('#6f6052', 0.8)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const major = i % 3 === 0
    box(major ? 0.018 : 0.01, major ? 0.04 : 0.026, 0.008, clockX + Math.sin(a) * 0.162, clockY + Math.cos(a) * 0.162, -2.462, tickMat, 0, -a)
  }
  const handMat = mat('#3c3129', 0.7)
  const hourHand = new THREE.Group()
  hourHand.position.set(clockX, clockY, -2.455)
  box(0.02, 0.105, 0.008, 0, 0.042, 0, handMat, 0, 0, hourHand)
  group.add(hourHand)
  const minuteHand = new THREE.Group()
  minuteHand.position.set(clockX, clockY, -2.45)
  box(0.014, 0.155, 0.008, 0, 0.062, 0, handMat, 0, 0, minuteHand)
  group.add(minuteHand)
  const secondHand = new THREE.Group()
  secondHand.position.set(clockX, clockY, -2.445)
  box(0.006, 0.17, 0.006, 0, 0.07, 0, mat('#c0503a', 0.7), 0, 0, secondHand)
  group.add(secondHand)
  sphere(0.022, clockX, clockY, -2.435, brass)
  hourHand.rotation.z = -Math.PI * (2 * 8 / 12)
  minuteHand.rotation.z = -Math.PI * (2 * 6 / 60)
  // 挂钟下的小搁板与上面的小物
  const shelfWood = mat('#6c4c34', 0.84, { map: woodTex, bumpMap: woodTex, bumpScale: 0.45 })
  box(1.06, 0.04, 2 * 0.09, -0.18, 1.57, -2.42, shelfWood)
  box(0.07, 0.04, 0.015, -0.6, 1.535, -2.39, shelfWood, 0, 0.7)
  box(0.07, 0.04, 0.015, 0.24, 1.535, -2.39, shelfWood, 0, 0.7)
  // 搁板：小盆栽 + 三本叠着的书 + 一只小罐
  lathe([[0, 0], [0.048, 0], [0.058, 0.018], [0.062, 0.085], [0.066, 0.095], [0.055, 0.095]], terracotta, -0.52, 1.59, -2.41, 16)
  sphere(0.062, -0.52, 1.675, -2.41, mat('#6f9b63', 0.82), 1, 0.95, 1)
  sphere(0.045, -0.56, 1.715, -2.4, mat('#86b273', 0.82), 1, 0.9, 1)
  box(0.22, 0.04, 0.15, 0.06, 1.61, -2.41, mat('#7f9b7a', 0.85), 0.12)
  box(0.2, 0.038, 0.14, 0.07, 1.65, -2.41, mat('#c97c5b', 0.85), -0.08)
  box(0.17, 0.035, 0.12, 0.05, 1.688, -2.41, mat('#e0b25c', 0.85), 0.05)
  lathe([[0, 0], [0.04, 0], [0.052, 0.02], [0.05, 0.09], [0.03, 0.105], [0.032, 0.12], [0, 0.12]], mat('#e8d9bf', 0.7), 0.26, 1.59, -2.41, 16)
  cylinder(0.046, 0.046, 0.02, 0.26, 1.712, -2.41, mat('#8f6644', 0.8, { map: fineWoodTex, bumpMap: fineWoodTex, bumpScale: 0.3 }), 14)

  // ── 桌子、茶壶、茶杯、点心、椅子 ─────────────────────────────────────────────
  const tableTopMat = mat('#b8895b', 0.7, { map: tex(woodSrc, 1.4, 2.2), bumpMap: woodTex, bumpScale: 0.35 })
  const tableDark = mat('#8c6340', 0.82, { map: woodTex, bumpMap: woodTex, bumpScale: 0.45 })
  // 桌面：圆角边沿的车削桌面
  lathe(
    [[0, 0], [0.6, 0], [0.64, 0.012], [0.66, 0.035], [0.65, 0.06], [0.62, 0.075], [0.46, 0.075], [0.3, 0.075], [0.15, 0.075], [0, 0.075]],
    tableTopMat,
    1.08,
    0.8,
    -0.55,
    44,
  )
  // 车削的桌腿与底盘
  lathe(
    [[0.38, 0], [0.4, 0.015], [0.38, 0.045], [0.25, 0.075], [0.13, 0.11], [0.085, 0.2], [0.07, 0.32], [0.08, 0.42], [0.11, 0.5], [0.13, 0.56], [0.09, 0.62], [0.14, 0.67], [0.21, 0.72], [0.22, 0.76], [0, 0.76]],
    tableDark,
    1.08,
    0,
    -0.55,
    24,
  )
  const porcelain = mat('#f6f0e4', 0.3)
  const porcelainWarm = mat('#efe3cd', 0.34)
  const teaBand = mat('#cf8a63', 0.5)
  // 茶壶（壶身、壶嘴、把手、壶盖与圆钮）
  const teapot = new THREE.Group()
  teapot.position.set(0.94, 0.875, -0.6)
  teapot.rotation.y = -0.45
  group.add(teapot)
  lathe(
    [[0, 0], [0.1, 0], [0.118, 0.012], [0.152, 0.05], [0.176, 0.105], [0.176, 0.15], [0.158, 0.195], [0.118, 0.225], [0.092, 0.236]],
    porcelain,
    0,
    0,
    0,
    32,
    teapot,
  )
  torus(0.172, 0.009, teaBand, 0, 0.118, 0, Math.PI / 2, 0, 0, Math.PI * 2, teapot, 28, 6)
  lathe([[0.092, 0.236], [0.096, 0.25], [0.075, 0.27], [0.036, 0.282], [0, 0.284]], porcelainWarm, 0, 0, 0, 28, teapot)
  sphere(0.027, 0, 0.305, 0, teaBand, 1, 1, 1, teapot)
  tube([[0.15, 0.115, 0], [0.22, 0.13, 0], [0.272, 0.19, 0], [0.3, 0.258, 0]], 0.025, porcelain, teapot, 16, 10)
  torus(0.105, 0.021, porcelain, -0.17, 0.142, 0, 0, 0, Math.PI * 0.375, Math.PI * 1.25, teapot, 22, 8)
  // 茶杯与茶碟
  const cup = new THREE.Group()
  cup.position.set(1.32, 0.875, -0.4)
  cup.rotation.y = 0.35
  group.add(cup)
  lathe([[0, 0], [0.055, 0], [0.095, 0.012], [0.1, 0.02], [0.06, 0.014], [0, 0.012]], porcelainWarm, 0, 0, 0, 26, cup)
  lathe(
    [[0, 0], [0.036, 0], [0.045, 0.008], [0.058, 0.03], [0.065, 0.075], [0.067, 0.092], [0.062, 0.094], [0.058, 0.075], [0.05, 0.035], [0.04, 0.016], [0, 0.014]],
    porcelain,
    0,
    0.012,
    0,
    26,
    cup,
  )
  torus(0.032, 0.007, porcelain, 0.07, 0.058, 0, 0, 0, Math.PI * 0.35, Math.PI * 1.3, cup, 16, 6)
  disc(0.052, mat('#b56a32', 0.25), 0, 0.084, 0, cup, -Math.PI / 2, 0, 24)
  // 一小碟饼干
  const plate = new THREE.Group()
  plate.position.set(1.12, 0.875, -0.84)
  group.add(plate)
  lathe([[0, 0], [0.05, 0], [0.105, 0.012], [0.11, 0.018], [0.06, 0.01], [0, 0.008]], porcelainWarm, 0, 0, 0, 26, plate)
  const cookieMat = mat('#c99155', 0.85, { bumpMap: smallStoneTex, bumpScale: 0.25 })
  const chipMat = mat('#5a3a24', 0.7)
  cylinder(0.044, 0.046, 0.016, -0.028, 0.024, 0.012, cookieMat, 18, plate)
  cylinder(0.042, 0.044, 0.016, 0.032, 0.024, -0.02, cookieMat, 18, plate)
  for (const [cx, cy, cz] of [[-0.045, 0.032, 0.022], [-0.02, 0.032, 0.0], [-0.034, 0.032, -0.006], [0.02, 0.032, -0.012], [0.045, 0.032, -0.028], [0.03, 0.032, -0.005]] as [number, number, number][]) {
    sphere(0.0065, cx, cy, cz, chipMat, 1, 0.6, 1, plate)
  }
  // 茶的热气：几缕慢慢升起、散开又淡去的白雾
  const steamTex = own(
    radialTexture(
      [
        [0, 'rgba(255,252,246,0.55)'],
        [0.5, 'rgba(255,252,246,0.26)'],
        [1, 'rgba(255,252,246,0)'],
      ],
      64,
    ),
  )
  const steam: { sprite: THREE.Sprite; x: number; y: number; z: number; phase: number; speed: number; rise: number; scale: number; drift: number }[] = []
  const addSteam = (x: number, y: number, z: number, count: number, rise: number, scale: number): void => {
    for (let i = 0; i < count; i++) {
      const material = own(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }))
      const sprite = new THREE.Sprite(material)
      sprite.renderOrder = 4
      group.add(sprite)
      steam.push({ sprite, x, y, z, phase: i / count + (i % 2) * 0.08, speed: 0.1 + (i % 3) * 0.025, rise, scale: scale * (0.8 + (i % 2) * 0.25), drift: 0.05 + (i % 2) * 0.04 })
    }
  }
  addSteam(1.215, 1.14, -0.47, 5, 0.46, 0.2)
  addSteam(1.32, 0.975, -0.4, 3, 0.36, 0.17)

  // 椅子：磨圆的木腿、坐垫、栅条靠背
  const chairWood = mat('#7c573a', 0.82, { map: woodTex, bumpMap: woodTex, bumpScale: 0.45 })
  const chairCushion = mat('#c96a52', 0.92, { bumpMap: knitSrc, bumpScale: 0.4 })
  const cx = 1.95
  const cz = -0.55
  box(0.5, 0.07, 0.5, cx, 0.5, cz, chairWood)
  box(0.42, 0.065, 0.42, cx, 0.567, cz, chairCushion)
  for (const [lx, lz] of [
    [cx - 0.19, cz - 0.19], [cx + 0.19, cz - 0.19], [cx - 0.19, cz + 0.19], [cx + 0.19, cz + 0.19],
  ] as [number, number][]) {
    cylinder(0.03, 0.024, 0.5, lx, 0.25, lz, chairWood, 10)
  }
  for (const side of [-1, 1]) box(0.055, 0.62, 0.055, cx + 0.2, 0.83, cz + side * 0.2, chairWood)
  box(0.055, 0.075, 0.48, cx + 0.2, 1.13, cz, chairWood)
  box(0.04, 0.05, 0.44, cx + 0.2, 0.93, cz, chairWood)
  for (const dz of [-0.12, 0, 0.12]) box(0.03, 0.4, 0.035, cx + 0.2, 0.86, cz + dz, chairWood)

  // ── 书柜（后墙右侧，窗与右墙之间）：窄高的木书柜，几层书与小物 ─────────────────
  const shelfDark = mat('#553b28', 0.9)
  const bx = 2.69
  const bz = -2.33
  const bw = 0.5
  const bd = 0.27
  const bh = 2.0
  box(bw, bh, 0.03, bx, bh / 2, bz - bd / 2 + 0.015, shelfDark)
  for (const side of [-1, 1]) box(0.04, bh, bd, bx + side * (bw / 2 - 0.02), bh / 2, bz, shelfWood)
  box(bw, 0.05, bd, bx, bh - 0.025, bz, shelfWood)
  box(bw, 0.06, bd, bx, 0.03, bz, shelfWood)
  for (const y of [0.4, 0.84, 1.28, 1.72]) box(bw - 0.08, 0.04, bd - 0.03, bx, y, bz + 0.01, shelfWood)
  const bookColors = ['#c4573f', '#e0b25c', '#5e8a6b', '#6f7fb3', '#d39a8a', '#9b7bb0', '#e3d3a8', '#b56a4a']
  let bookSeed = 11
  const bookRand = (): number => ((bookSeed = (bookSeed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const shelfTops = [0.06, 0.42, 0.86, 1.3, 1.74]
  shelfTops.forEach((top, row) => {
    let cursor = bx - bw / 2 + 0.07
    while (cursor < bx + bw / 2 - 0.09) {
      if (row === 2 && cursor < bx - 0.02 && cursor > bx - 0.2) {
        // 中间那层放一盆小绿植
        lathe([[0, 0], [0.04, 0], [0.05, 0.015], [0.053, 0.07], [0.056, 0.08], [0.046, 0.08]], terracotta, bx - 0.08, top, bz + 0.01, 14)
        sphere(0.052, bx - 0.08, top + 0.115, bz + 0.01, mat('#6f9b63', 0.82), 1, 0.95, 1)
        cursor = bx + 0.04
        continue
      }
      const thick = 0.042 + bookRand() * 0.034
      if (cursor + thick > bx + bw / 2 - 0.055) break
      const tall = 0.2 + bookRand() * 0.13
      const lean = bookRand() > 0.82 ? (bookRand() - 0.5) * 0.3 : 0
      box(thick - 0.004, tall, 0.16, cursor + thick / 2, top + tall / 2, bz - 0.005, mat(bookColors[Math.floor(bookRand() * bookColors.length)], 0.86), 0, lean)
      cursor += thick
    }
  })

  // ── 吊灯（桌子上方）─────────────────────────────────────────────────────────
  box(0.016, 0.52, 0.016, 1.08, 2.58, -0.55, mat('#3a2c22', 0.7))
  disc(0.05, mat('#3a2c22', 0.7), 1.08, 2.85, -0.55, group, Math.PI / 2, 0, 16)
  const shadeGeo = own(new THREE.ConeGeometry(0.3, 0.25, 24, 1, true))
  const shadeMat = mat('#d78c50', 0.7)
  const shade = new THREE.Mesh(shadeGeo, shadeMat)
  shade.position.set(1.08, 2.11, -0.55)
  group.add(shade)
  const shadeInnerMat = own(new THREE.MeshBasicMaterial({ color: '#ffe0a8', toneMapped: false, side: THREE.BackSide }))
  const shadeInnerGeo = own(new THREE.ConeGeometry(0.285, 0.235, 24, 1, true))
  const shadeInner = new THREE.Mesh(shadeInnerGeo, shadeInnerMat)
  shadeInner.position.set(1.08, 2.105, -0.55)
  group.add(shadeInner)
  const bulbMat = own(new THREE.MeshBasicMaterial({ color: '#ffe2a6', toneMapped: false }))
  sphere(0.07, 1.08, 2.0, -0.55, bulbMat)
  const bulbGlowMat = own(new THREE.SpriteMaterial({ map: own(radialTexture([[0, 'rgba(255,220,150,0.6)'], [0.5, 'rgba(255,200,120,0.25)'], [1, 'rgba(255,190,100,0)']], 64)), transparent: true, depthWrite: false, opacity: 0.75 }))
  const bulbGlow = new THREE.Sprite(bulbGlowMat)
  bulbGlow.position.set(1.08, 1.96, -0.55)
  bulbGlow.scale.setScalar(0.75)
  group.add(bulbGlow)

  // ── 灯 ──────────────────────────────────────────────────────────────────────
  const ambient = new THREE.AmbientLight(0xffe8d0, 1.08)
  group.add(ambient)
  const fireLight = new THREE.PointLight(0xff9a48, 6, 8, 2)
  fireLight.position.set(-1.74, 0.62, -1.82)
  group.add(fireLight)
  const pendantLight = new THREE.PointLight(0xffd6a0, 3.6, 7, 2)
  pendantLight.position.set(1.08, 1.86, -0.55)
  group.add(pendantLight)
  // 从窗子斜照进来的天光：白天偏亮偏冷、夜里很弱，让屋里有左暖右凉的层次
  const windowLight = new THREE.DirectionalLight(0xdfe9ff, 0.5)
  windowLight.position.set(2.0, 2.7, -2.9)
  windowLight.target.position.set(0.2, 0.8, 1.0)
  group.add(windowLight, windowLight.target)

  const white = new THREE.Color('#ffffff')
  const center = new THREE.Vector3(0.06, ROOM_Y + 0.95, 0.06)
  const spawn = new THREE.Vector3(0.26, ROOM_Y + 0.014, 3.34)
  const arrival = new THREE.Vector3(0.13, ROOM_Y + 0.014, 1.03)
  // 桌椅、炉台与柴垛、书柜不和视觉墙体的裁切联动。
  const furniture = [
    [0.48, 1.73, -1.13, 0.06],
    [1.69, 2.25, -0.83, -0.27],
    [-2.77, -0.50, -2.49, -1.66],
    [2.43, 2.95, -2.49, -2.15],
  ]
  let hearthLit = true

  return {
    group,
    center, door, spawn, arrival,
    setDoor(progress) {
      if (door) door.rotation.y = -1.53 * progress
    },
    setCameraCutaway(eye, exploring) {
      roof.visible = !exploring
      backWall.visible = !exploring || eye.z > -2.08
      frontWall.visible = !exploring || eye.z < 3.16
      sideWalls[0].visible = !exploring || eye.x > -2.45
      sideWalls[1].visible = !exploring || eye.x < 2.45
    },
    isWalkable(x, z, radius) {
      if (Math.abs(x) > 2.94 - radius || z < -2.43 + radius || z > 3.56 - radius) return false
      return !furniture.some(([minX, maxX, minZ, maxZ]) => x > minX - radius && x < maxX + radius && z > minZ - radius && z < maxZ + radius)
    },
    setHearth(lit) {
      hearthLit = lit
      for (const object of [flame1, flame2, flame3, flameCore, ...embers, ...sparks.map(({ sprite }) => sprite)]) object.visible = lit
      fireLight.intensity = lit ? 5.4 : 0
    },
    update(time: number, _dtMs: number, skyTop: THREE.Color, skyBottom: THREE.Color) {
      // 炉火
      const flicker = 0.5 + 0.5 * Math.sin(time * 9.5 + Math.sin(time * 3.1) * 1.4)
      fireLight.intensity = hearthLit ? 5.4 + flicker * 1.5 + Math.sin(time * 23) * 0.35 : 0
      const s = 0.88 + flicker * 0.22
      flame1.scale.set(1, 1.35 * s, 0.55)
      flame2.scale.set(1, 1.3 * (1.7 - s), 0.55)
      flame3.scale.set(1, 1.4 * (0.82 + 0.3 * Math.sin(time * 11.3 + 1.2)), 0.5)
      flameCore.scale.set(1, 1.25 * (0.9 + flicker * 0.2), 0.5)
      candleFlame.scale.set(1, 1.5 * (0.88 + 0.22 * Math.sin(time * 7.1 + 0.4)), 1)
      embers.forEach((ember, i) => {
        const k = 0.8 + 0.35 * Math.sin(time * (2.4 + i * 0.37) + i * 1.9)
        ember.scale.set(k, 0.55 * k, k)
      })
      // 火星往上飘
      for (const spark of sparks) {
        const p = ((time * spark.speed + spark.phase) % 1 + 1) % 1
        spark.sprite.position.set(spark.x + Math.sin(p * 7 + spark.phase * 9) * spark.sway, spark.y + p * spark.rise, spark.z)
        const material = spark.sprite.material as THREE.SpriteMaterial
        material.opacity = Math.sin(Math.PI * Math.min(1, p * 1.1)) * 0.9 * (0.6 + 0.4 * Math.sin(p * 23 + spark.phase))
        spark.sprite.scale.setScalar(spark.size * (0.7 + p * 0.7))
      }
      // 茶的热气：慢慢升起、散开、淡去
      for (const puff of steam) {
        const p = ((time * puff.speed + puff.phase) % 1 + 1) % 1
        puff.sprite.position.set(puff.x + Math.sin(p * 5 + puff.phase * 11) * 0.03 + p * puff.drift, puff.y + p * puff.rise, puff.z + Math.cos(p * 4 + puff.phase * 7) * 0.02)
        const material = puff.sprite.material as THREE.SpriteMaterial
        material.opacity = Math.sin(Math.PI * p) * 0.4
        puff.sprite.scale.setScalar(puff.scale * (0.45 + p * 0.95))
      }
      // 吊灯与挂钟
      pendantLight.intensity = 3.4 + Math.sin(time * 1.3) * 0.15
      bulbGlowMat.opacity = 0.62 + 0.08 * Math.sin(time * 1.3)
      minuteHand.rotation.z = -Math.PI * (2 * 6 / 60) - time * (Math.PI * 2 / 3600)
      hourHand.rotation.z = -Math.PI * (2 * 8 / 12) - time * (Math.PI * 2 / 43200)
      secondHand.rotation.z = -time * (Math.PI * 2 / 60)
      // 窗外天色与透进来的天光
      windowUniforms.uTop.value.copy(skyTop)
      windowUniforms.uBottom.value.copy(skyBottom)
      const lum = 0.2126 * skyTop.r + 0.7152 * skyTop.g + 0.0722 * skyTop.b
      const dayK = Math.min(1, Math.max(0, (lum - 0.12) / 0.55))
      windowLight.intensity = 0.16 + dayK * 0.9
      windowLight.color.copy(skyTop).lerp(white, 0.45)
    },
    dispose() {
      for (const item of disposables) item.dispose()
    },
  }
}
