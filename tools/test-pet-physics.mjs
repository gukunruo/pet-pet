import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PET_BODY, dragPet, fitPet, launchPet, petCorner, petOnFloor,
  petRegions, planPetWalk, stepFlight, stepPetWalk,
} from '../apps/desktop/src/main/pet-physics.ts'

const screen = (id, x, y, width, height, top = 0) => ({
  id, bounds: { x, y, width, height }, workArea: { x, y: y + top, width, height: height - top },
})
const main = screen(1, 0, 0, 1000, 800, 24)
const single = petRegions([main])
const floor = 800 - PET_BODY.bottom
const right = 1000 - PET_BODY.right
const dt = 1 / 120

function finish(flight, regions = single) {
  for (let step = 0; step < 480; step++) {
    if (stepFlight(flight, dt, regions)) return
  }
  assert.fail('飞行应在四秒内停稳')
}

test('停住松手时垂直下落，地面反弹后停稳', () => {
  const flight = launchPet({ x: 350, y: 160 }, 12, -50)
  const positions = []
  for (let i = 0; i < 50; i++) {
    stepFlight(flight, dt, single)
    positions.push(flight.point.y)
  }
  assert.equal(flight.point.x, 350)
  assert.ok(positions[24] - positions[12] > positions[12] - positions[0])
  let bounced = false
  for (let i = 0; i < 120; i++) {
    if (stepFlight(flight, dt, single)) break
    if (flight.vy < 0) bounced = true
  }
  assert.ok(bounced)
  finish(flight)
  assert.deepEqual(flight.point, { x: 350, y: floor })
})

test('左右墙和上沿会反弹，窗体不越过轮廓约束', () => {
  const left = launchPet({ x: 0, y: 140 }, -1300, 0)
  const rightward = launchPet({ x: right - 2, y: 140 }, 1200, 0)
  const up = launchPet({ x: 400, y: 24 - PET_BODY.top + 2 }, 0, -1100)
  for (let i = 0; i < 10; i++) {
    stepFlight(left, dt, single)
    stepFlight(rightward, dt, single)
    stepFlight(up, dt, single)
    assert.ok(left.point.x >= -PET_BODY.left && rightward.point.x <= right)
    assert.ok(up.point.y >= 24 - PET_BODY.top)
  }
  assert.ok(left.vx > 0 && rightward.vx < 0 && up.vy > 0)
  for (const flight of [left, rightward, up]) finish(flight)
})

test('单屏锁边，多屏可穿直达接缝，错位和空隙仍是边界', () => {
  const other = screen(2, 1000, 160, 800, 640, 24)
  const adjacent = petRegions([main, other])
  const open = { x: 540, y: 260 }
  const target = { x: 1170, y: 260 }
  assert.equal(dragPet(open, target, single).x, right)
  assert.deepEqual(dragPet(open, target, adjacent), target)
  assert.equal(dragPet({ x: 540, y: 90 }, { x: 1170, y: 90 }, adjacent).x, right)
  const separated = petRegions([main, screen(2, 1040, 0, 800, 800)])
  assert.equal(dragPet(open, target, separated).x, right)
  const flight = launchPet({ x: right - 8, y: 260 }, 1210, -400)
  for (let i = 0; i < 36; i++) stepFlight(flight, dt, adjacent)
  assert.ok(flight.point.x > 1000)
  const detached = fitPet(flight.point, single)
  assert.equal(detached.x, right)
})

test('负坐标的上下屏接缝越过各自菜单栏，错位处保留屏幕边界', () => {
  const above = screen(3, -220, -640, 900, 640, 24)
  const regions = petRegions([main, above])
  assert.deepEqual(dragPet({ x: 300, y: 100 }, { x: 300, y: -420 }, regions), { x: 300, y: -420 })
  assert.equal(dragPet({ x: 720, y: 100 }, { x: 720, y: -420 }, regions).y, 24 - PET_BODY.top)
})

test('散步从地板出发，在边缘转向，移动后仍能停稳', () => {
  const point = petCorner(main.workArea)
  assert.ok(petOnFloor(point, single))
  assert.equal(planPetWalk({ ...point, y: floor - 100 }, 1, single), null)
  const walk = planPetWalk(point, 1, single)
  assert.equal(walk.direction, -1)
  while (!stepPetWalk(walk, dt, single)) { }
  assert.ok(point.x - walk.point.x > 100)
  assert.equal(walk.point.y, floor)
})

test('自主散步在落脚面消失前停下', () => {
  const lower = screen(4, 1000, 0, 900, 950)
  const regions = petRegions([main, lower])
  const walk = planPetWalk({ x: 930, y: floor }, 1, regions)
  assert.ok(walk)
  while (!stepPetWalk(walk, dt, regions)) { }
  assert.ok(walk.point.x > 930)
  assert.ok(walk.point.x < lower.bounds.x - PET_BODY.left)
  assert.ok(petOnFloor(walk.point, regions))
})
