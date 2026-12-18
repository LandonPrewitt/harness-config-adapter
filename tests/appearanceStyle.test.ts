import { describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  getAppearanceStyleSetting,
  getViewDensitySetting,
  loadSettings,
  saveSectionGroupsSetting,
  setAppearanceStyleSetting,
  setAutoSyncOnToggleSetting,
  setViewDensitySetting,
  updateCentralRootSetting
} from '../src/main/settingsStore'
import { exportConfig } from '../src/main/sources/publishConfig'

let userData: string
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

describe('appearanceStyle local persistence', () => {
  it('defaults to classic, persists valid values, and rejects invalid values', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'appearance-style-'))
    try {
      userData = tmp
      expect(await getAppearanceStyleSetting()).toBe('classic')

      await fs.writeFile(
        path.join(tmp, 'adapter-settings.json'),
        JSON.stringify({ appearanceStyle: 'bogus' })
      )
      expect(await getAppearanceStyleSetting()).toBe('classic')

      await expect(setAppearanceStyleSetting('bogus')).rejects.toThrow(/Invalid appearance style/)
      expect(
        JSON.parse(await fs.readFile(path.join(tmp, 'adapter-settings.json'), 'utf8')).appearanceStyle
      ).toBe('bogus')

      await setAppearanceStyleSetting('tabular')
      expect(await getAppearanceStyleSetting()).toBe('tabular')

      await setAppearanceStyleSetting('classic')
      expect(await getAppearanceStyleSetting()).toBe('classic')
    } finally {
      await fs.rm(tmp, { recursive: true, force: true })
    }
  })

  it('preserves both viewDensity and appearanceStyle when saving other settings and keeps it out of centralRoot', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'appearance-preserve-'))
    try {
      userData = path.join(tmp, 'userData')
      const centralRoot = path.join(tmp, 'central')
      await updateCentralRootSetting(centralRoot)
      await setViewDensitySetting('compact')
      await setAppearanceStyleSetting('tabular')

      await setAutoSyncOnToggleSetting(false)
      await saveSectionGroupsSetting('skills', {
        groups: [{ id: 'g1', name: 'Core', parentId: null }],
        assignments: {}
      })

      expect(await getViewDensitySetting(null)).toBe('compact')
      expect(await getAppearanceStyleSetting()).toBe('tabular')

      const loaded = await loadSettings()
      expect('appearanceStyle' in loaded).toBe(false)

      await exportConfig(loaded)
      const entries = await fs.readdir(centralRoot, { recursive: true })
      for (const entry of entries) {
        expect(path.basename(entry)).not.toBe('adapter-settings.json')
        const fullPath = path.join(centralRoot, entry)
        const stat = await fs.stat(fullPath)
        if (stat.isFile()) {
          expect(await fs.readFile(fullPath, 'utf8')).not.toMatch(/appearanceStyle/)
        }
      }
    } finally {
      await fs.rm(tmp, { recursive: true, force: true })
    }
  })
})
