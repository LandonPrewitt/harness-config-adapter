import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BUILT_IN_HARNESSES, runApplySync, runPlanSync, runScan } from '../../src/core'
import { createAgent, setAgentEnabled } from '../../src/main/sources/agentsStore'
import { deleteDiscoveredAsset, discoverExternalAssets, replaceDuplicateAsset } from '../../src/main/sources/discoveredAssets'
import { ensureCentralRoot } from '../../src/main/sources/localAssets'
import type { AppSettings } from '../../src/shared/ipc'

const tempDirs: string[] = []

function supportsFileSymlinks(): boolean {
  if (process.platform !== 'win32') return true
  const dir = fsSync.mkdtempSync(path.join(os.tmpdir(), 'hca-symlink-probe-'))
  try {
    const target = path.join(dir, 'target.md')
    fsSync.writeFileSync(target, 'probe')
    fsSync.symlinkSync(target, path.join(dir, 'link.md'), 'file')
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EPERM' || code === 'EACCES') return false
    throw error
  } finally {
    fsSync.rmSync(dir, { recursive: true, force: true })
  }
}

const canSymlinkFiles = supportsFileSymlinks()

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hca-agents-sync-test-')))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('central agent sync and disable removal', () => {
  it('syncs central agents/*.md to custom harness agentsPath and removes them when disabled', async () => {
    const tmp = await makeTempDir()
    vi.spyOn(os, 'homedir').mockReturnValue(tmp)
    const centralRoot = path.join(tmp, '.agents')
    const harnessSkills = path.join(tmp, 'harness', 'skills')
    const harnessAgents = path.join(tmp, 'harness', 'agents')
    await ensureCentralRoot(centralRoot)

    await createAgent(centralRoot, {
      name: 'reviewer',
      description: 'Reviews diffs carefully',
      content: '# Reviewer\nCheck for edge cases.'
    })

    const disabledBuiltIns = Object.fromEntries(BUILT_IN_HARNESSES.map((h) => [h.id, false]))
    const settings: AppSettings = {
      centralRoot,
      isCustomCentralRoot: true,
      onboardingCompleted: true,
      enabledHarnesses: { ...disabledBuiltIns, 'custom-test': true },
      customHarnesses: [
        {
          id: 'custom-test',
          name: 'Test Harness',
          skillsPath: harnessSkills,
          agentsPath: harnessAgents
        }
      ]
    }

    const plan1 = await runPlanSync(settings)
    const agentItem = plan1.items.find(
      (i) => i.harnessId === 'custom-test' && i.kind === 'agent' && i.assetId === 'reviewer.md'
    )
    expect(agentItem?.action).toBe('create')

    const apply1 = await runApplySync(settings, plan1.planId)
    expect(apply1.errors).toEqual([])
    expect(apply1.applied).toBeGreaterThanOrEqual(1)

    const targetAgent = path.join(harnessAgents, 'reviewer.md')
    expect(await fs.readFile(targetAgent, 'utf8')).toContain('Check for edge cases.')

    // Disable agent -> planned for removal & removed cleanly
    await setAgentEnabled(centralRoot, 'reviewer.md', false)
    const plan2 = await runPlanSync(settings)
    const removeItem = plan2.items.find(
      (i) => i.harnessId === 'custom-test' && i.kind === 'agent' && i.assetId === 'reviewer.md'
    )
    expect(removeItem?.action).toBe('remove')

    const apply2 = await runApplySync(settings, plan2.planId)
    expect(apply2.errors).toEqual([])
    const stillExists = await fs.lstat(targetAgent).then(() => true, () => false)
    expect(stillExists).toBe(false)
  })

  it.runIf(canSymlinkFiles)('recognizes central links and removes only links to disabled agents in reviewed sync', async () => {
    const home = await makeTempDir()
    const centralRoot = path.join(home, '.agents')
    const config = path.join(home, '.config', 'opencode')
    const agents = path.join(config, 'agents')
    vi.spyOn(os, 'homedir').mockReturnValue(home)
    vi.stubEnv('OPENCODE_CONFIG_DIR', config)
    await ensureCentralRoot(centralRoot)
    await fs.mkdir(agents, { recursive: true })

    const active = path.join(centralRoot, 'agents')
    const disabled = path.join(centralRoot, '.disabled', 'agents')
    for (const name of ['working', 'superpowers', 'explicitly-disabled', 'copy', 'disabled-alias']) {
      await fs.writeFile(path.join(active, `${name}.md`), `Central ${name}`)
    }
    const working = path.join(agents, 'working.md')
    const dangling = path.join(agents, 'superpowers.md')
    const disabledLink = path.join(agents, 'explicitly-disabled.md')
    const localCopy = path.join(agents, 'copy.md')
    const workingAlias = path.join(agents, 'working-alias.md')
    const disabledAlias = path.join(agents, 'disabled-alias.md')
    const unrelated = path.join(agents, 'unrelated.md')
    const workingTarget = path.relative(agents, path.join(active, 'working.md'))
    await fs.symlink(workingTarget, working, 'file')
    await fs.symlink(workingTarget, workingAlias, 'file')
    await fs.writeFile(dangling, 'Former local duplicate')
    await fs.symlink(path.relative(agents, path.join(disabled, 'explicitly-disabled.md')), disabledLink, 'file')
    await fs.writeFile(localCopy, 'Local copy')
    const disabledAliasTarget = path.join(disabled, 'copy.md')
    await fs.symlink(disabledAliasTarget, disabledAlias, 'file')
    const unrelatedTarget = path.join(home, 'unrelated.md')
    await fs.writeFile(unrelatedTarget, 'Unrelated agent')
    await fs.symlink(unrelatedTarget, unrelated, 'file')

    const settings: AppSettings = {
      centralRoot,
      isCustomCentralRoot: true,
      onboardingCompleted: true,
      enabledHarnesses: { ...Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, false])), opencode: true },
      customHarnesses: []
    }
    const discoverAgents = async () => (await discoverExternalAssets(await runScan(settings)))
      .filter(item => item.harnessId === 'opencode' && item.kind === 'agent')
    const cached = (await discoverAgents()).find(item => item.assetId === 'superpowers.md')!
    expect(cached.canReplace).toBe(true)
    await fs.unlink(dangling)
    await fs.symlink(path.join(active, 'superpowers.md'), dangling, 'file')
    await expect(replaceDuplicateAsset(settings, cached.id)).rejects.toThrow('can no longer be replaced safely')
    expect((await fs.lstat(dangling)).isSymbolicLink()).toBe(true)

    for (const name of ['superpowers', 'explicitly-disabled', 'copy', 'disabled-alias']) {
      await setAgentEnabled(centralRoot, `${name}.md`, false)
    }
    await expect(fs.realpath(dangling)).rejects.toMatchObject({ code: 'ENOENT' })
    const discovered = await discoverAgents()
    expect(discovered.map(item => item.assetId)).toEqual(['copy.md', 'unrelated.md'])
    const copy = discovered.find(item => item.assetId === 'copy.md')!
    expect(copy).toMatchObject({ alreadyInCentral: true, canReplace: false, deletionToken: expect.any(String) })

    const shared = await runPlanSync({
      ...settings,
      customHarnesses: [{ id: 'shared', name: 'Shared', skillsPath: path.join(home, 'shared', 'skills'), agentsPath: agents }],
      enabledHarnesses: { ...settings.enabledHarnesses, shared: false }
    })
    expect(shared.items.some(item => item.kind === 'agent' && item.action === 'remove')).toBe(false)

    const reviewed = await runPlanSync(settings)
    const movedAgents = path.join(config, 'moved-agents')
    await fs.rename(agents, movedAgents)
    await fs.symlink(movedAgents, agents, process.platform === 'win32' ? 'junction' : 'dir')
    const rejected = await runApplySync(settings, reviewed.planId)
    expect(rejected.errors.map(error => error.itemId)).toContain(reviewed.items.find(item => item.targetPath === dangling)?.id)
    expect((await fs.lstat(dangling)).isSymbolicLink()).toBe(true)
    await fs.unlink(agents)
    await fs.rename(movedAgents, agents)

    const plan = await runPlanSync(settings)
    const agentItems = plan.items.filter(item => item.kind === 'agent')
    expect(agentItems.map(item => [item.assetId, item.action]).sort()).toEqual([
      ['explicitly-disabled.md', 'remove'], ['superpowers.md', 'remove'], ['working.md', 'unchanged']
    ])
    expect((await runApplySync(settings, plan.planId)).errors).toEqual([])
    await expect(fs.lstat(dangling)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(fs.lstat(disabledLink)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(fs.readFile(path.join(disabled, 'superpowers.md'), 'utf8')).resolves.toBe('Central superpowers')
    await expect(fs.readFile(path.join(disabled, 'explicitly-disabled.md'), 'utf8')).resolves.toBe('Central explicitly-disabled')
    await expect(fs.readFile(working, 'utf8')).resolves.toBe('Central working')
    expect((await fs.lstat(working)).isSymbolicLink()).toBe(true)
    await expect(fs.readlink(workingAlias)).resolves.toBe(workingTarget)
    await expect(fs.readlink(disabledAlias)).resolves.toBe(disabledAliasTarget)
    await expect(fs.readlink(unrelated)).resolves.toBe(unrelatedTarget)
    await expect(fs.readFile(localCopy, 'utf8')).resolves.toBe('Local copy')

    const refreshedCopy = (await discoverAgents()).find(item => item.assetId === 'copy.md')!
    const deleted = await deleteDiscoveredAsset(await runScan(settings), refreshedCopy.id, refreshedCopy.deletionToken!)
    await expect(fs.readFile(deleted.backupPath, 'utf8')).resolves.toBe('Local copy')
    await expect(fs.readFile(path.join(disabled, 'copy.md'), 'utf8')).resolves.toBe('Central copy')
  })
})
