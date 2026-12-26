// 固定时钟验收盆架结算；不读取或改动真实本机记录。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../apps/desktop/', import.meta.url))
const build = mkdtempSync(join(tmpdir(), 'pet-potting-test-'))
after(() => rmSync(build, { recursive: true, force: true }))
execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--target', 'es2022',
  '--module', 'commonjs', '--strict', '--skipLibCheck', '--outDir', build,
  'src/renderer/app/potting.ts'], { cwd: root, stdio: 'inherit' })
const load = createRequire(join(build, 'test.cjs'))
const { adjacentPot, changeBench, decodeBench, isPlant, newBench, nextHarvest, nextWatering, potView, benchTime, snailOnDuty, EXPANSION_COST, TUTORIAL_MS, SNAIL_BREAK_MS } = load('./potting.js')
const start = new Date(2026, 11, 26, 10).getTime()
const hour = 3_600_000
const apply = (s, a, at = start) => changeBench(s, a, at).bench
const pick = (index, batch = 0, kind = 'pick') => ({ kind, index, batch })
const sow = (index, plant = 'calendula') => ({ kind: 'plant', index, plant })
const water = (index, batch = 0) => ({ kind: 'water', index, batch })
const can = tier => ({ kind: 'equip-can', tier })
const feed = (index, tier, batch = 0) => ({ kind: 'fertilize', index, tier, batch })
const snailWater = (index, batch = 0) => ({ kind: 'snail-water', index, batch })
const watered = () => apply(apply(apply(newBench(start), pick(0)), sow(1)), water(1))

test('首次扩盆只扣一次，旧四盆原样保留，六盆档可重读', () => {
  const action = { kind: 'expand' }
  const old = { ...watered(), drops: EXPANSION_COST - 1 }
  assert.strictEqual(decodeBench(old, start), old)
  assert.strictEqual(apply(old, action), old)
  assert.strictEqual(apply(old, sow(4)), old)
  const funded = { ...old, drops: EXPANSION_COST + 2 }
  const expanded = apply(funded, action)
  assert.equal(expanded.drops, 2)
  assert.deepEqual(expanded.pots, [...old.pots, null, null])
  assert.equal(funded.pots.length, 4)
  assert.strictEqual(apply(expanded, action), expanded)
  assert.deepEqual(decodeBench(JSON.parse(JSON.stringify(expanded)), start), expanded)
  assert.throws(() => decodeBench({ ...old, pots: [...old.pots, null] }, start), /盆栽记录无法读取/)
  assert.throws(() => decodeBench({ ...expanded, pots: [...expanded.pots.slice(0, 5), { plant: 'bad' }] }, start), /盆栽记录无法读取/)
})

test('解锁后金壶、蜗牛与手采使用 5、6 号盆的真实批次', () => {
  const base = apply(watered(), water(0, 1))
  let state = apply({ ...base, can: 3, canUnlocked: 3, drops: EXPANSION_COST }, { kind: 'expand' })
  state = apply(state, sow(4, 'mint'))
  state = apply(state, sow(5, 'calendula'))
  assert.equal(nextWatering(state, start), 4)
  const assisted = apply(state, snailWater(5))
  assert.equal(assisted.pots[5].wetUntil, start + 24 * hour)
  state = apply(state, water(4))
  for (const i of [4, 5]) assert.equal(state.pots[i].wetUntil, start + 96 * hour)
  const at = start + 6 * hour
  assert.equal(nextHarvest(state, at), 0)
  const picked = apply(state, pick(4), at)
  assert.equal(picked.pots[4].batch, 1)
  assert.equal(picked.drops, 2)
  assert.strictEqual(apply(picked, pick(4, 0, 'snail'), at), picked)
})

test('方向键在空间邻盆停住，不跳到另一排或未解锁的盆', () => {
  assert.equal(adjacentPot(1, 'ArrowRight', 4), undefined)
  assert.equal(adjacentPot(1, 'ArrowRight', 6), 4)
  assert.equal(adjacentPot(4, 'ArrowDown', 6), 5)
  assert.equal(adjacentPot(5, 'ArrowLeft', 6), 3)
  assert.equal(adjacentPot(3, 'ArrowRight', 6), 5)
  assert.equal(adjacentPot(5, 'ArrowRight', 6), undefined)
  assert.equal(adjacentPot(0, 'ArrowDown', 4), 2)
})

test('四盆开局，第一朵花浇水后生长，5 滴换迷迭香后剩 1 滴', () => {
  const opening = newBench(start)
  assert.deepEqual(opening.pots.slice(1), [null, null, null])
  const planted = apply(opening, sow(1))
  assert.equal(potView(planted.pots[1], start + 24 * hour).note, '等第一壶水')
  const grown = watered()
  assert.equal(grown.drops, 2)
  assert.equal(potView(grown.pots[1], start).stage, 'sprout')
  assert.equal(potView(grown.pots[1], start + 25_000).stage, 'leaf')
  assert.equal(potView(grown.pots[1], start + TUTORIAL_MS - 1).ready, false)
  const picked = apply(grown, pick(1), start + TUTORIAL_MS)
  assert.equal(picked.drops, 5)
  const paid = apply(picked, { kind: 'exchange' }, start + TUTORIAL_MS)
  assert.equal(paid.drops, 1)
  assert.strictEqual(apply(paid, { kind: 'exchange' }), paid)
  assert.equal(apply(paid, sow(2, 'rosemary')).pots[2].plant, 'rosemary')
})

test('三种新增种子免费播下，各有各的成熟时长和露珠，不改变旧档', () => {
  const original = newBench(start)
  assert.strictEqual(decodeBench(original, start), original)
  let s = original
  for (const [index, plant] of [[1, 'viola'], [2, 'strawberry'], [3, 'lavender']]) {
    s = apply(apply(s, sow(index, plant)), water(index))
    assert.equal(s.pots[index].plant, plant)
    assert.equal(s.pots[index].tutorial, false)
  }
  assert.equal(s.drops, 0)
  assert.equal(s.tutorialUsed, false)
  assert.equal(isPlant('constructor'), false)
  assert.deepEqual(decodeBench(JSON.parse(JSON.stringify(s)), start), s)
  for (const [index, hours, drops] of [[1, 6, 2], [2, 10, 3], [3, 12, 4]]) {
    assert.equal(potView(s.pots[index], start + hours * hour - 1).ready, false)
    assert.equal(apply(s, pick(index), start + hours * hour).drops, drops)
  }
})

test('首盆花的快档只发一次，干土减速，成熟不枯死，采后仍保留成株', () => {
  let s = watered()
  s = apply(s, sow(2))
  assert.equal(s.pots[2].tutorial, false)
  assert.equal(potView(s.pots[2], start + 8 * hour).ready, false)
  assert.equal(potView(s.pots[2], start + 32 * hour).ready, true)
  s = apply(s, pick(1), start + 100 * hour)
  assert.equal(s.pots[1].batch, 1)
  assert.equal(potView(s.pots[1], s.at).stage, 'mature')
  assert.equal(potView(s.pots[1], s.at).ready, false)
})

test('交易有批次：重复手采、手采与代收争同一批，余额只涨一次', () => {
  const s = watered()
  const at = start + TUTORIAL_MS
  for (const first of ['pick', 'snail']) {
    let state = apply(s, pick(1, 0, first), at)
    assert.equal(state.drops, 5)
    for (const second of ['pick', 'snail']) assert.strictEqual(apply(state, pick(1, 0, second), at), state)
  }
})

test('不用授权：保留首次亲手采摘，白天干活，晚上缩回窝', () => {
  const fresh = newBench(start)
  assert.strictEqual(apply(fresh, pick(0, 0, 'snail')), fresh)
  const s = watered()
  assert.equal(s.assisted, false)
  assert.equal(s.autoWater, undefined)
  const night = new Date(2026, 11, 26, 22).getTime()
  assert.equal(snailOnDuty(night - 1), true)
  assert.equal(snailOnDuty(night), false)
  assert.strictEqual(apply(s, pick(1, 0, 'snail'), night), s)
  assert.equal(nextWatering(s, night), -1)
  const morning = new Date(2026, 11, 27, 7).getTime()
  assert.equal(snailOnDuty(morning - 1), false)
  assert.equal(snailOnDuty(morning), true)
  assert.equal(apply(s, pick(1, 0, 'snail'), morning).drops, 5)
})

test('离开一周每盆最多记一笔，接续重开在同一时刻不会重复', () => {
  const s = watered()
  const later = start + 7 * 24 * hour
  const result = changeBench(s, { kind: 'open' }, later)
  assert.match(result.note, /离开时.*拾回 5 滴/)
  assert.equal(result.bench.drops, 7)
  assert.deepEqual(result.bench.pots.map(p => p?.batch ?? null), [2, 1, null, null])
  assert.strictEqual(apply(result.bench, { kind: 'open' }, later), result.bench)
  assert.equal(result.bench.assisted, false)
})

test('回拨不产生新批次，损坏或未来版本不能重置，未解锁不能播种', () => {
  const s = apply(watered(), pick(1), start + TUTORIAL_MS)
  assert.equal(benchTime(s, start - 1000), s.at)
  assert.equal(nextHarvest(s, start - 1000), -1)
  assert.strictEqual(apply(s, sow(3, 'rosemary')), s)
  assert.throws(() => decodeBench({ ...s, pots: [] }, start))
  assert.throws(() => decodeBench({ ...s, version: 2 }, start))
  assert.throws(() => decodeBench(null, start))
  assert.deepEqual(decodeBench(JSON.parse(JSON.stringify(s)), start), s)
})

test('旧授权字段保留不迁档，自动巡查不读取它们', () => {
  const s = apply(newBench(start), pick(0))
  const archive = { ...s, assisted: true, autoWater: false }
  assert.deepEqual(decodeBench(JSON.parse(JSON.stringify(archive)), start), archive)
  assert.equal(nextWatering(archive, start), 0)
  assert.equal(nextWatering(s, start), 0)
  assert.throws(() => decodeBench({ ...archive, autoWater: 'true' }, start))
  assert.throws(() => decodeBench({ ...archive, can: 3, canUnlocked: 1 }, start))
  assert.throws(() => decodeBench({ ...archive, snailRestUntil: archive.at + SNAIL_BREAK_MS + 1 }, start))
})

test('自动照料不花费，普通干盆才浇；做完一件要先休息', () => {
  let s = apply(apply(newBench(start), pick(0)), sow(1))
  s = apply(s, sow(2, 'mint'))
  assert.equal(nextWatering(s, start), 0)
  assert.strictEqual(apply(s, snailWater(1), start + hour), s)
  assert.strictEqual(apply(s, snailWater(0, 0)), s)
  const at = start + hour
  for (const action of [snailWater(0, 1), water(0, 1)]) {
    const settled = apply(s, action, at)
    assert.equal(settled.pots[0].credit, hour / 4)
    assert.equal(settled.drops, 2)
    assert.equal(potView(settled.pots[0], at).wet, true)
    assert.strictEqual(apply(settled, snailWater(0, 1), at + 1), settled)
    assert.strictEqual(apply(settled, water(0, 1), at + 1), settled)
    if (action.kind === 'snail-water') {
      assert.equal(settled.snailRestUntil, at + SNAIL_BREAK_MS)
      assert.equal(nextWatering(settled, at + SNAIL_BREAK_MS - 1), -1)
      assert.strictEqual(apply(settled, snailWater(2), at + SNAIL_BREAK_MS - 1), settled)
    }
    assert.equal(nextWatering(settled, at + SNAIL_BREAK_MS), 2)
  }
})

test('短暂离开不一扫而空；夜间只代收上一次巡查前已成熟的作物', () => {
  const night = new Date(2026, 11, 26, 22).getTime()
  const earlier = watered()
  assert.strictEqual(apply(earlier, { kind: 'open' }, start + hour), earlier)
  const pot = apply(apply(newBench(start), pick(0)), sow(1, 'mint'))
  const beforeBed = apply(pot, water(1), night - hour)
  const tomorrow = apply(beforeBed, { kind: 'open' }, night + 5 * hour)
  assert.equal(tomorrow.pots[1].batch, 0)
  assert.equal(tomorrow.pots[1].wetUntil, beforeBed.pots[1].wetUntil)
  assert.equal(tomorrow.pots[0].batch, 1)
  assert.equal(potView(tomorrow.pots[1], night + 5 * hour).ready, true)
})

test('四把壶逐级兑换，重复不扣费，换旧壶免费，等级作用真实', () => {
  let s = { ...newBench(start), drops: 40 }
  assert.strictEqual(apply(s, can(3)), s)
  s = apply(s, sow(1, 'mint'))
  s = apply(s, sow(2, 'mint'))
  s = apply(s, sow(3))
  const base = apply(s, water(1))
  assert.equal(base.pots[1].wetUntil, start + 24 * hour)
  assert.equal(base.pots[1].credit, 0)

  s = apply(s, can(1))
  assert.equal(s.drops, 35)
  assert.strictEqual(apply(s, can(1)), s)
  const iron = apply(s, water(1))
  assert.equal(iron.pots[1].wetUntil, start + 48 * hour)
  assert.equal(iron.pots[2].wetUntil, start)

  s = apply(s, can(2))
  const silver = apply(s, water(1))
  assert.equal(silver.pots[1].wetUntil, start + 72 * hour)
  assert.equal(silver.pots[1].credit, .10 * 4 * hour)

  s = apply(s, can(3))
  assert.equal(s.drops, 9)
  const gold = apply(s, water(1))
  assert.equal(gold.pots[1].wetUntil, start + 96 * hour)
  assert.equal(gold.pots[2].wetUntil, start + 96 * hour)
  assert.equal(gold.pots[2].credit, .20 * 4 * hour)
  assert.equal(gold.pots[3].wetUntil, start)
  const tutorial = apply(s, water(3))
  assert.equal(tutorial.pots[3].credit, 0)
  assert.equal(tutorial.pots[1].wetUntil, start)
  assert.equal(apply(apply(s, can(0)), can(3)).drops, 9)
  assert.deepEqual(decodeBench(JSON.parse(JSON.stringify(gold)), start), gold)
})

test('三个肥料价格和进度不同：只施湿润普通盆，每茬最多一次', () => {
  let s = { ...newBench(start), drops: 8 }
  s = apply(s, sow(1, 'mint'))
  s = apply(s, sow(2))
  assert.strictEqual(apply(s, feed(1, 0)), s)
  s = apply(apply(s, water(1)), water(2))
  assert.strictEqual(apply(s, feed(2, 0)), s)
  assert.strictEqual(apply({ ...s, drops: 0 }, feed(1, 0)).drops, 0)
  for (const [tier, boost, cost, model] of [[0, .15, 1, 'FeedBasic'], [1, .30, 2, 'FeedMineral'], [2, .50, 3, 'FeedTonic']]) {
    const result = changeBench(s, feed(1, tier), start)
    const next = result.bench
    assert.equal(next.drops, 8 - cost)
    assert.equal(next.pots[1].credit, 4 * hour * boost)
    assert.equal(next.pots[1].wetUntil, s.pots[1].wetUntil)
    assert.deepEqual(result.effect, { model, index: 1 })
    assert.strictEqual(apply(next, feed(1, tier)), next)
    const picked = apply(next, pick(1), start + 4 * hour)
    assert.equal(picked.pots[1].fertilized, undefined)
    assert.strictEqual(apply(picked, feed(1, tier), start + 4 * hour), picked)
    assert.equal(apply(picked, feed(1, tier, 1), start + 4 * hour).pots[1].fertilized, true)
  }
})
