import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  claimOnboardingTourSetting,
  completeOnboardingSetting,
  loadSettings,
  saveSettings,
  setAutoSyncOnToggleSetting,
  setViewDensitySetting
} from '../src/main/settingsStore'

let userData: string
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

describe('first-use record of the guided tour', () => {
  const file = (): string => path.join(userData, 'adapter-settings.json')
  const write = (settings: object): Promise<void> => fs.writeFile(file(), JSON.stringify(settings))
  const saved = async (): Promise<Record<string, unknown>> => JSON.parse(await fs.readFile(file(), 'utf8'))

  beforeEach(async () => {
    userData = await fs.mkdtemp(path.join(os.tmpdir(), 'onboarding-tour-'))
  })
  afterEach(() => fs.rm(userData, { recursive: true, force: true }))

  it('opens once after setup, and saves that before it opens', async () => {
    expect(await claimOnboardingTourSetting()).toBe(false)
    await setViewDensitySetting('compact')
    await completeOnboardingSetting()
    expect((await saved()).onboardingTour).toBe('pending')

    expect(await Promise.all([claimOnboardingTourSetting(), claimOnboardingTourSetting()])).toEqual([true, false])
    expect((await saved()).onboardingTour).toBe('shown')
  })

  it('stays claimed through other changes and repeated setup', async () => {
    await completeOnboardingSetting()
    const stale = await loadSettings()
    expect('onboardingTour' in stale).toBe(false)
    await claimOnboardingTourSetting()

    await saveSettings(stale)
    await setAutoSyncOnToggleSetting(false)
    await completeOnboardingSetting()
    expect((await saved()).onboardingTour).toBe('shown')
    expect(await claimOnboardingTourSetting()).toBe(false)
  })

  it('never opens by itself in a profile that finished setup before the tour existed', async () => {
    await write({ onboardingCompleted: true, enabledHarnesses: { 'claude-code': true } })
    const before = await fs.readFile(file(), 'utf8')
    expect(await claimOnboardingTourSetting()).toBe(false)
    expect(await fs.readFile(file(), 'utf8')).toBe(before)

    await completeOnboardingSetting()
    expect(await claimOnboardingTourSetting()).toBe(false)
  })

  it('still opens for someone who left an older version during setup', async () => {
    await write({ onboardingCompleted: false, viewDensity: 'expanded' })
    expect(await claimOnboardingTourSetting()).toBe(false)
    await completeOnboardingSetting()
    expect(await claimOnboardingTourSetting()).toBe(true)
    expect((await saved()).viewDensity).toBe('expanded')
  })
})
