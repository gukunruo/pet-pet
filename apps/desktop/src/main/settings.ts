// Saved settings: one small JSON file in the app's user data folder.
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import type { Settings } from '../shared/types'
import { DEFAULT_SETTINGS, mergeSettings } from '../shared/settings-schema'

export { DEFAULT_SETTINGS, mergeSettings }

export class SettingsStore {
  private readonly file: string
  private current: Settings

  constructor(dir: string) {
    this.file = join(dir, 'settings.json')
    this.current = DEFAULT_SETTINGS
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Settings>
      this.current = mergeSettings(DEFAULT_SETTINGS, raw)
    } catch {
      // No file yet, or it is unreadable: start from the defaults.
    }
  }

  get(): Settings {
    return this.current
  }

  /** Returns the settings that are now in force. A change that could not be written to disk is not in force. */
  update(patch: Partial<Settings>): Settings {
    const next = mergeSettings(this.current, patch)
    if (!this.save(next)) return this.current
    this.current = next
    return this.current
  }

  private save(settings: Settings): boolean {
    const temp = this.file + '.' + randomUUID() + '.tmp'
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(temp, JSON.stringify(settings, null, 2), { mode: 0o600, flag: 'wx' })
      renameSync(temp, this.file)
      return true
    } catch {
      try { unlinkSync(temp) } catch { /* 临时文件未创建。 */ }
      // A full or read-only disk must not take the app down, nor leave memory ahead of the file.
      return false
    }
  }
}
