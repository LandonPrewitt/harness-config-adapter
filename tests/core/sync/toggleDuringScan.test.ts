import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BUILT_IN_HARNESSES, changeBetweenScans, runApplySync, runPlanSync, runScanAnd } from '../../../src/core'
import { inspectPlugin } from '../../../src/core/sync/plugins'
import { discoverExternalAssets } from '../../../src/main/sources/discoveredAssets'
import { listDisabledSkills, setSkillEnabled } from '../../../src/main/sources/localAssets'
import type { AppSettings } from '../../../src/shared/ipc'

let home: string, root: string, settings: AppSettings
beforeEach(async () => {
  home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'toggle-scan-')))
  vi.spyOn(os, 'homedir').mockReturnValue(home)
  vi.stubEnv('APPDATA', path.join(home, 'roaming'))
  root = path.join(home, 'central')
  settings = {
    centralRoot: root, isCustomCentralRoot: true, onboardingCompleted: true,
    enabledHarnesses: Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, false])),
    customHarnesses: ['one', 'two'].map(id => ({ id, name: id, skillsPath: path.join(home, id, 'skills') }))
  }
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await fs.rm(home, { recursive: true, force: true })
})

it('does not report duplicates when a skill is turned off during a scan', async () => {
  await fs.mkdir(path.join(root, 'skills', 'demo'), { recursive: true })
  await fs.writeFile(path.join(root, 'skills', 'demo', 'SKILL.md'), '---\nname: demo\ndescription: Demo\n---\n')
  await runApplySync(settings, (await runPlanSync(settings)).planId)
  await fs.lstat(path.join(home, 'one', 'skills', 'demo'))

  let toggled!: Promise<void>
  const during = await runScanAnd(settings, undefined, async scan => {
    toggled = changeBetweenScans(() => setSkillEnabled(root, 'demo', false))
    // Long enough for the move to happen if it did not wait.
    await new Promise(resolve => setTimeout(resolve, 100))
    return {
      enabled: scan.skills.map(skill => skill.id),
      disabled: (await listDisabledSkills(root)).map(skill => skill.id),
      duplicates: (await discoverExternalAssets(scan)).filter(asset => asset.alreadyInCentral)
    }
  })
  expect(during).toEqual({ enabled: ['demo'], disabled: [], duplicates: [] })

  await toggled
  expect((await listDisabledSkills(root)).map(skill => skill.id)).toEqual(['demo'])
})

it('lets later changes run after one fails', async () => {
  await expect(changeBetweenScans(() => Promise.reject(new Error('no')))).rejects.toThrow('no')
  expect(await changeBetweenScans(async () => 'ok')).toBe('ok')
})

it('builds a plugin copy again only after its source changes', async () => {
  const source = path.join(root, 'plugins', 'demo')
  const skill = path.join(source, 'skills', 'hello', 'SKILL.md')
  await fs.mkdir(path.dirname(skill), { recursive: true })
  await fs.mkdir(path.join(source, '.git'))
  await fs.mkdir(path.join(source, '.claude-plugin'))
  await fs.writeFile(path.join(source, '.claude-plugin', 'plugin.json'), '{"name":"demo"}')
  await fs.writeFile(skill, 'aaaa')
  const copies = vi.spyOn(fs, 'cp')
  const target = path.join(home, 'one', 'plugins', 'demo')
  const inspect = async () => {
    copies.mockClear()
    const result = await inspectPlugin(source, 'demo', target, 'claude-code')
    return { action: result.action, rebuilt: copies.mock.calls.length > 0 }
  }

  expect(await inspect()).toEqual({ action: 'create', rebuilt: true })
  expect(await inspect()).toEqual({ action: 'create', rebuilt: false })

  // Repository bookkeeping is never copied, so it does not matter.
  await fs.writeFile(path.join(source, '.git', 'FETCH_HEAD'), 'x')
  expect((await inspect()).rebuilt).toBe(false)

  // Same size, with the old modification time put back.
  const before = await fs.stat(skill)
  await fs.writeFile(skill, 'bbbb')
  await fs.utimes(skill, before.atime, before.mtime)
  expect((await inspect()).rebuilt).toBe(true)

  await fs.writeFile(path.join(source, 'skills', 'hello', 'extra.md'), 'new')
  expect((await inspect()).rebuilt).toBe(true)
  await fs.rm(path.join(source, 'skills', 'hello', 'extra.md'))
  expect((await inspect()).rebuilt).toBe(true)
})
