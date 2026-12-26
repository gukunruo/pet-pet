import { screen, type BrowserWindow } from 'electron'
import type { PetMotionInput, PetMotionState, PetPlacement, Settings } from '../shared/types'
import { dragPet, fitPet, launchPet, petCorner, petRegions, planPetWalk, stepFlight, stepPetWalk, type Flight, type Point, type Walk } from './pet-physics'

type Preferences = Pick<Settings, 'petDisplay' | 'petDoNotDisturb' | 'reduceMotion'>
const FRAME_MS = 1000 / 60

/** 原生端拥有坐标与运动状态。渲染端只发送手势，按事件播放角色动作。 */
export function createPetMotion(
  window: BrowserWindow,
  preferences: () => Preferences,
  notify: (state: PetMotionState) => void,
  remember: (point: Point | null) => void,
) {
  let point: Point = { x: 0, y: 0 }
  let displayed: Point | null = null
  let screenId: number | null = null
  let regions = petRegions([])
  let timer: ReturnType<typeof setInterval> | undefined
  let active: Flight | Walk | null = null
  let grab: { origin: Point; moved: boolean } | null = null
  let reduced = false
  let placed = false

  const displayAt = (p: Point) => screen.getDisplayNearestPoint({ x: Math.round(p.x + 120), y: Math.round(p.y + 160) })
  const updateRegions = (): void => {
    const connected = screen.getAllDisplays()
    const display = connected.find(({ id }) => id === screenId) ?? displayAt(point)
    screenId = display.id
    regions = petRegions(preferences().petDisplay === 'multiple' ? connected : [display])
  }

  const draw = (): void => {
    const x = Math.round(point.x)
    const y = Math.round(point.y)
    if (displayed?.x === x && displayed.y === y) return
    window.setPosition(x, y)
    displayed = { x, y }
  }

  const stop = (persist: boolean, state: PetMotionState = { type: 'idle' }): void => {
    if (!active) return
    clearInterval(timer)
    timer = undefined
    if (persist && active.mode === 'flight') remember(point)
    active = null
    notify(state)
  }

  const animate = (motion: Flight | Walk): void => {
    active = motion
    let last = performance.now()
    notify(motion.mode === 'flight' ? { type: 'air', vx: motion.vx } : { type: 'walk', direction: motion.direction, duration: motion.remaining })
    timer = setInterval(() => {
      const now = performance.now()
      const dt = Math.max(0, Math.min(0.065, (now - last) / 1000))
      last = now
      if (!active) return
      const moving = active
      point = moving.point
      if (moving.mode === 'walk') {
        const done = stepPetWalk(moving, dt, regions)
        draw()
        if (done) stop(false)
        return
      }
      const previousVx = moving.vx
      const steps = Math.max(1, Math.ceil(dt * 120))
      let finished = false
      for (let i = 0; i < steps && !finished; i++) finished = stepFlight(moving, dt / steps, regions)
      draw()
      if (finished) stop(true, { type: 'land' })
      else if (Math.sign(previousVx) !== Math.sign(moving.vx)) notify({ type: 'air', vx: moving.vx })
    }, FRAME_MS)
  }

  const refit = (pinHere = false): void => {
    if (!placed) return
    const previous = point
    if (pinHere) screenId = displayAt(point).id
    updateRegions()
    point = fitPet(point, regions)
    draw()
    const wasFalling = active?.mode === 'flight'
    if (!grab && !wasFalling && (point.x !== previous.x || point.y !== previous.y)) remember(point)
    stop(true)
  }

  const place = (saved: PetPlacement = { x: null, y: null }): void => {
    const connected = screen.getAllDisplays()
    const wanted = saved.x !== null && saved.y !== null ? { x: saved.x, y: saved.y } : null
    // 从旧档案恢复；显示器已拔掉时，回到指针所在屏幕的右下角。
    const reachable = wanted && connected.some(({ workArea }) =>
      wanted.x + 160 >= workArea.x && wanted.x + 80 <= workArea.x + workArea.width &&
      wanted.y + 200 >= workArea.y && wanted.y + 120 <= workArea.y + workArea.height)
    const display = reachable ? displayAt(wanted) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    screenId = display.id
    updateRegions()
    point = reachable ? fitPet(wanted, regions) : petCorner(display.workArea)
    placed = true
    draw()
  }

  const reset = (): void => {
    grab = null
    stop(false)
    place()
    remember(null)
  }

  const isReduced = (): boolean => preferences().reduceMotion === 'on' || reduced
  const drive = (input: PetMotionInput): void => {
    if (input.type === 'reduced') {
      reduced = input.value
      if (isReduced()) stop(true)
      return
    }
    if (!placed) return
    if (input.type === 'grab') {
      stop(true)
      grab = { origin: { ...point }, moved: false }
      return
    }
    if (input.type === 'walk') {
      if (active || grab || isReduced() || preferences().petDoNotDisturb) return
      const walk = planPetWalk(point, Math.random() < 0.5 ? -1 : 1, regions, 1.7 + Math.random() * 1.25)
      if (!walk) return
      animate(walk)
      return
    }
    if (!grab) return
    if ('dx' in input) {
      const target = { x: grab.origin.x + input.dx, y: grab.origin.y + input.dy }
      point = dragPet(point, target, regions)
      grab.moved = true
      draw()
    }
    if (input.type === 'move') return
    const moved = grab.moved
    grab = null
    if (!moved) return
    if (input.type === 'release' && !isReduced()) animate(launchPet(point, input.vx, input.vy))
    else remember(point)
  }

  return { place, reset, refit, drive, stopWalk: () => { if (active?.mode === 'walk') stop(false) }, dispose: () => clearInterval(timer) }
}

/** 桌宠页只可提交有限范围内的手势坐标和速度。 */
export function parsePetMotion(value: unknown): PetMotionInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000
  if (input.type === 'grab' || input.type === 'cancel' || input.type === 'walk') return { type: input.type }
  if (input.type === 'reduced' && typeof input.value === 'boolean') return { type: 'reduced', value: input.value }
  if (!finite(input.dx) || !finite(input.dy)) return null
  if (input.type === 'move') return { type: 'move', dx: input.dx, dy: input.dy }
  if (input.type === 'release' && finite(input.vx) && finite(input.vy)) return { type: 'release', dx: input.dx, dy: input.dy, vx: input.vx, vy: input.vy }
  return null
}
