import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BUILT_IN_HARNESSES, runApplySync, runPlanSync, runScan } from '../../src/core'
import { fingerprint } from '../../src/core/linking'
import { digest, openState } from '../../src/core/state/store'
import { deleteDiscoveredAsset, discoverExternalAssets } from '../../src/main/sources/discoveredAssets'
import { ensureCentralRoot } from '../../src/main/sources/localAssets'
import { setCentralPluginEnabled } from '../../src/main/sources/pluginsStore'
import type { AppSettings } from '../../src/shared/ipc'

let home: string, root: string, skills: string, oldPlugins: string, settings: AppSettings
const write = async (file: string, content: string) => {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, content)
}
const exists = (file: string) => fs.lstat(file).then(() => true, () => false)
const sync = async () => runApplySync(settings, (await runPlanSync(settings)).planId)
const addPlugin = async (id: string) => {
  const dir = path.join(root, 'plugins', id)
  await write(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: id }))
  await write(path.join(dir, 'skills', 'inner', 'SKILL.md'), '---\nname: inner\ndescription: Inner\n---\n')
  await write(path.join(dir, 'hooks', 'hooks.json'), '{"hooks":{}}')
}

beforeEach(async () => {
  home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'claude-plugins-')))
  vi.spyOn(os, 'homedir').mockReturnValue(home)
  vi.stubEnv('APPDATA', path.join(home, 'roaming'))
  root = path.join(home, '.agents')
  skills = path.join(home, '.claude', 'skills')
  oldPlugins = path.join(home, '.claude', 'plugins')
  settings = {
    centralRoot: root, isCustomCentralRoot: false, onboardingCompleted: true, customHarnesses: [],
    enabledHarnesses: Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, h.id === 'claude-code']))
  }
  await ensureCentralRoot(root)
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await fs.rm(home, { recursive: true, force: true })
})

it('installs plugins where Claude Code loads them and removes them when disabled', async () => {
  await addPlugin('demo')
  expect(await sync()).toMatchObject({ applied: 1, errors: [], warnings: [] })
  expect(await exists(path.join(skills, 'demo', '.claude-plugin', 'plugin.json'))).toBe(true)
  expect(await exists(path.join(skills, 'demo', 'hooks', 'hooks.json'))).toBe(true)
  expect(await exists(oldPlugins)).toBe(false)

  const scan = await runScan(settings)
  expect(scan.conflicts).toEqual([])
  expect(scan.harnesses.find(h => h.id === 'claude-code')?.existingSkillCount).toBe(0)
  expect(await discoverExternalAssets(scan)).toEqual([])
  expect((await runPlanSync(settings)).summary).toMatchObject({ toCreate: 0, toUpdate: 0, unchanged: 1 })

  await setCentralPluginEnabled(root, 'demo', false)
  expect((await sync()).errors).toEqual([])
  expect(await exists(path.join(skills, 'demo'))).toBe(false)
})

it('moves an earlier copy, keeping edited copies and everything Claude Code put there', async () => {
  await addPlugin('demo')
  const state = await openState(root)
  for (const name of ['demo', 'edited']) {
    const copy = path.join(oldPlugins, name)
    await write(path.join(copy, '.claude-plugin', 'plugin.json'), JSON.stringify({ name }))
    state.entries[digest(['claude-code', 'plugin', name, copy])] = { managed: await fingerprint(copy) }
  }
  await state.save()
  await write(path.join(oldPlugins, 'edited', 'note.txt'), 'mine')
  await write(path.join(oldPlugins, 'known_marketplaces.json'), '{}')

  const plan = await runPlanSync(settings)
  expect(plan.items.map(i => [i.assetId, i.action]).sort()).toEqual([['demo', 'create'], ['demo', 'remove']])
  const states = (await runScan(settings)).plugins!.find(p => p.id === 'demo')!.harnessStates!
  expect(states.filter(s => s.harnessId === 'claude-code')).toHaveLength(1)

  expect((await sync()).errors).toEqual([])
  expect(await exists(path.join(skills, 'demo'))).toBe(true)
  expect((await fs.readdir(oldPlugins)).sort()).toEqual(['edited', 'known_marketplaces.json'])
})

it('never replaces a skill that has the same name as a plugin', async () => {
  await addPlugin('demo')
  await write(path.join(root, 'skills', 'demo', 'SKILL.md'), '---\nname: demo\ndescription: Demo\n---\n')
  const result = await sync()
  expect(result.errors).toEqual([])
  expect(result.warnings.join()).toContain('A skill named "demo"')
  expect((await fs.lstat(path.join(skills, 'demo'))).isSymbolicLink()).toBe(true)
  expect((await runPlanSync(settings)).conflicts).toEqual([])
})

it('leaves the central skills folder alone when Claude Code links straight to it', async () => {
  await addPlugin('demo')
  await fs.mkdir(path.dirname(skills), { recursive: true })
  await fs.symlink(path.join(root, 'skills'), skills, process.platform === 'win32' ? 'junction' : 'dir')
  expect((await sync()).applied).toBe(0)
  expect(await fs.readdir(path.join(root, 'skills'))).toEqual([])
})

it('lists local skills and plugins once each and still allows deleting them', async () => {
  await write(path.join(skills, 'mine', 'SKILL.md'), '---\nname: mine\ndescription: Mine\n---\n')
  await write(path.join(skills, 'local-plugin', '.claude-plugin', 'plugin.json'), '{"name":"local-plugin"}')
  await write(path.join(skills, 'local-plugin', 'skills', 'inner', 'SKILL.md'), '---\nname: inner\ndescription: Inner\n---\n')
  const scan = await runScan(settings)
  const found = await discoverExternalAssets(scan)
  expect(found.map(a => [a.kind, a.assetId]).sort()).toEqual([['plugin', 'local-plugin'], ['skill', 'mine']])
  for (const asset of found) await deleteDiscoveredAsset(scan, asset.id, asset.deletionToken!)
  expect((await fs.readdir(skills)).filter(name => !name.startsWith('.'))).toEqual([])
})
