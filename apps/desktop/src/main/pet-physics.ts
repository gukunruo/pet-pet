// 碰撞使用角色在透明窗体内的轮廓。坐标和速度均用逻辑像素，原生窗体绘制时才取整。
export interface Point { x: number; y: number }
export interface Area extends Point { width: number; height: number }
export interface PetDisplay { id: number; bounds: Area; workArea: Area }

export const PET_BODY = { left: 27, right: 231, top: 84, bottom: 285 }
export const PET_WALK_SPEED = 46
export const PET_WALK_SECONDS = 2.5

const GRAVITY = 1720
const TERMINAL_SPEED = 1750
const WALL_REBOUND = 0.60
const FLOOR_REBOUND = 0.30
const FLOOR_FRICTION = 5.5
const STOP_SPEED = 19

type Axis = 'x' | 'y'
type Span = [number, number]
const EDGES = { x: [PET_BODY.left, PET_BODY.right], y: [PET_BODY.top, PET_BODY.bottom] }
const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n))
const end = (area: Area, axis: Axis): number => area[axis] + (axis === 'x' ? area.width : area.height)

/** 两块相接屏幕之间，允许通过双方可用区共有的通道，包含接缝处的菜单栏或 Dock 留白。 */
export function petRegions(displays: readonly PetDisplay[]): Area[] {
  const regions = displays.map(({ workArea }) => workArea)
  for (const a of displays) {
    for (const b of displays) {
      if (a.id === b.id) continue
      const aw = a.workArea
      const bw = b.workArea
      if (end(a.bounds, 'x') === b.bounds.x) {
        const y = Math.max(aw.y, bw.y)
        const bottom = Math.min(end(aw, 'y'), end(bw, 'y'))
        if (bottom - y >= PET_BODY.bottom - PET_BODY.top) regions.push({ x: aw.x, y, width: end(bw, 'x') - aw.x, height: bottom - y })
      }
      if (end(a.bounds, 'y') === b.bounds.y) {
        const x = Math.max(aw.x, bw.x)
        const right = Math.min(end(aw, 'x'), end(bw, 'x'))
        if (right - x >= PET_BODY.right - PET_BODY.left) regions.push({ x, y: aw.y, width: right - x, height: end(bw, 'y') - aw.y })
      }
    }
  }
  return regions
}

function positionSpan(area: Area, axis: Axis): Span {
  const [leading, trailing] = EDGES[axis]
  const first = area[axis] - leading
  const last = end(area, axis) - trailing
  if (last >= first) return [first, last]
  const center = (first + last) / 2
  return [center, center]
}

export function fitPet(point: Point, regions: readonly Area[]): Point {
  let closest = point
  let distance = Infinity
  for (const area of regions) {
    const candidate = { x: clamp(point.x, ...positionSpan(area, 'x')), y: clamp(point.y, ...positionSpan(area, 'y')) }
    const next = (candidate.x - point.x) ** 2 + (candidate.y - point.y) ** 2
    if (next < distance) {
      closest = candidate
      distance = next
    }
  }
  return closest
}

export function petCorner(area: Area): Point {
  const [left, right] = positionSpan(area, 'x')
  return { x: Math.max(left, right - 24), y: positionSpan(area, 'y')[1] }
}

/** 给定角色的另一维，找到包含当前点的连续可活动区间，继而定位真实的墙或地板。 */
function axisRange(point: Point, axis: Axis, regions: readonly Area[]): Span {
  const across = axis === 'x' ? 'y' : 'x'
  const pos = point[axis]
  const spans = regions.flatMap((area) => {
    const [first, last] = positionSpan(area, across)
    return point[across] >= first && point[across] <= last ? [positionSpan(area, axis)] : []
  }).sort((a, b) => a[0] - b[0])
  let current: Span | undefined
  for (const [first, last] of spans) {
    if (current && first <= current[1]) current[1] = Math.max(last, current[1])
    else if (current && current[1] >= pos) break
    else current = [first, last]
  }
  return current && current[0] <= pos && pos <= current[1] ? current : [pos, pos]
}

export function dragPet(point: Point, target: Point, regions: readonly Area[]): Point {
  // 真正的鼠标事件通常只相差几个像素。长距离跨越时也按路径推进，避免跳过空隙或错位的屏幕边。
  const dx = target.x - point.x
  const dy = target.y - point.y
  const steps = Math.min(256, Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 18)))
  const moved = { ...point }
  for (let i = 1; i <= steps; i++) {
    moved.x = clamp(point.x + dx * i / steps, ...axisRange(moved, 'x', regions))
    moved.y = clamp(point.y + dy * i / steps, ...axisRange(moved, 'y', regions))
  }
  return moved
}

export interface Flight {
  mode: 'flight'
  point: Point
  vx: number
  vy: number
  grounded: boolean
}

export function launchPet(point: Point, vx: number, vy: number): Flight {
  const speed = Math.hypot(vx, vy)
  const factor = speed < 105 ? 0 : Math.min(1, 1280 / speed)
  return { mode: 'flight', point: { ...point }, vx: vx * factor, vy: vy * factor, grounded: false }
}

export function stepFlight(flight: Flight, dt: number, regions: readonly Area[]): boolean {
  const { point } = flight
  const targetX = point.x + flight.vx * dt
  point.x = clamp(targetX, ...axisRange(point, 'x', regions))
  if (targetX !== point.x) flight.vx *= -WALL_REBOUND
  const [top, floor] = axisRange(point, 'y', regions)
  const speedY = Math.min(TERMINAL_SPEED, flight.vy + GRAVITY * dt)
  const targetY = point.y + (flight.vy + speedY) * 0.5 * dt
  const justHitFloor = targetY >= floor && speedY >= 0
  point.y = clamp(targetY, top, floor)
  flight.vy = speedY
  flight.grounded = false
  if (justHitFloor) {
    flight.vy = floor > top && speedY >= 230 ? -speedY * FLOOR_REBOUND : 0
    flight.vx *= Math.exp(-FLOOR_FRICTION * dt)
    flight.grounded = flight.vy === 0
  } else if (targetY <= top && speedY < 0) {
    flight.vy *= -WALL_REBOUND
  }
  return flight.grounded && Math.abs(flight.vx) < STOP_SPEED
}

export interface Walk {
  mode: 'walk'
  point: Point
  direction: -1 | 1
  remaining: number
}

export function planPetWalk(point: Point, preferred: -1 | 1, regions: readonly Area[], duration = PET_WALK_SECONDS): Walk | null {
  if (!petOnFloor(point, regions)) return null
  const [left, right] = axisRange(point, 'x', regions)
  const room = { [-1]: point.x - left, [1]: right - point.x }
  const direction = room[preferred] >= PET_WALK_SPEED * 1.5 ? preferred : preferred === 1 ? -1 : 1
  const remaining = Math.min(duration, room[direction] / PET_WALK_SPEED)
  return remaining >= 0.45 ? { mode: 'walk', point: { ...point }, direction, remaining } : null
}

export function stepPetWalk(walk: Walk, dt: number, regions: readonly Area[]): boolean {
  const speed = walk.direction * PET_WALK_SPEED
  const offset = speed * Math.min(dt, walk.remaining)
  const start = walk.point.x
  const target = start + offset
  walk.point.x = clamp(target, ...axisRange(walk.point, 'x', regions))
  if (!petOnFloor(walk.point, regions)) {
    walk.point.x = start
    return true
  }
  walk.remaining -= dt
  return walk.remaining <= 0 || target !== walk.point.x
}

export function petOnFloor(point: Point, regions: readonly Area[]): boolean {
  return axisRange(point, 'y', regions)[1] - point.y <= 1
}
