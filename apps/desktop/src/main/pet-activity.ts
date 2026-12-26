import { powerMonitor } from 'electron'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { generatePetLine, modelUsable } from '../shared/ai'
import { modelConfigForScene } from '../shared/ai-models'
import type { PetCompanionLine } from '../shared/pet-companion'
import { createPetCompanionScheduler, type WorkCategory } from './pet-companion-scheduler'
import { createPetNewsReader } from './pet-news'
import type { Settings, WeatherState } from '../shared/types'

const SAMPLE_MS = 60_000
const IDLE_SECONDS = 75

const FRONTMOST = 'ObjC.import("AppKit"); ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier)'
const APP_CATEGORY = new Map<string, WorkCategory>([
  ['com.t3tools.t3code', '开发工具'],
  ['com.microsoft.vscode', '开发工具'],
  ['com.microsoft.vscodeinsiders', '开发工具'],
  ['com.todesktop.230313mzl4w4u92', '开发工具'],
  ['com.apple.dt.xcode', '开发工具'],
  ['com.jetbrains.intellij', '开发工具'],
  ['com.sublimetext.4', '开发工具'],
  ['com.apple.iwork.pages', '文档编辑工具'],
  ['com.microsoft.word', '文档编辑工具'],
  ['com.figma.desktop', '设计工具'],
  ['com.bohemiancoding.sketch3', '设计工具'],
])
const readApplication = promisify(execFile)

/**
 * 只有用户开启前台类别后，临近一次关心时才查前台。这里不读取标题、内容或输入。
 * 推送日志只保存节流和去重信息，绝不存采样结果。
 */
export function watchPetActivity(dir: string, readSettings: () => Settings, careSurface: () => boolean, weather: () => WeatherState, say: (line: PetCompanionLine) => void) {
  const file = join(dir, 'pet-companion-history.json')
  let initial: unknown
  try { initial = JSON.parse(readFileSync(file, 'utf8')) } catch { /* 首次使用或历史不可读。 */ }
  const scheduler = createPetCompanionScheduler({
    now: Date.now,
    settings: readSettings,
    careSurface,
    weather,
    available: () => powerMonitor.getSystemIdleState(IDLE_SECONDS) === 'active',
    async category() {
      if (process.platform !== 'darwin') return undefined
      const { stdout } = await readApplication('/usr/bin/osascript', ['-l', 'JavaScript', '-e', FRONTMOST], { timeout: 3000, maxBuffer: 4096 })
      return APP_CATEGORY.get(stdout.trim().toLowerCase())
    },
    async writeLine(settings, facts) {
      const model = modelConfigForScene(settings, 'activity')
      if (!model.enabled || !modelUsable(model)) return undefined
      const result = await generatePetLine(model, settings.petProfile, { kind: 'activity', facts })
      return result.ok ? result.text : undefined
    },
    news: createPetNewsReader(),
    deliver: say,
    save(history) {
      const temp = file + '.' + randomUUID() + '.tmp'
      try {
        writeFileSync(temp, JSON.stringify(history), { mode: 0o600, flag: 'wx' })
        renameSync(temp, file)
      } catch {
        try { unlinkSync(temp) } catch { /* 临时文件未创建；本次继续用内存限频。 */ }
      }
    },
  }, initial)
  const sample = (): void => { void scheduler.sample().catch(() => scheduler.reset()) }
  const timer = setInterval(sample, SAMPLE_MS)
  sample()
  powerMonitor.on('suspend', scheduler.reset)
  powerMonitor.on('lock-screen', scheduler.reset)
  return {
    reset: scheduler.resetPreferences,
    resetCare: scheduler.resetCare,
    stop() {
      clearInterval(timer)
      powerMonitor.removeListener('suspend', scheduler.reset)
      powerMonitor.removeListener('lock-screen', scheduler.reset)
      scheduler.reset()
    },
  }
}
