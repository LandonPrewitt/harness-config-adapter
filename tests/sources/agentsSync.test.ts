import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUILT_IN_HARNESSES, runApplySync, runPlanSync } from '../../src/core'
import { createAgent, setAgentEnabled } from '../../src/main/sources/agentsStore'
import { ensureCentralRoot } from '../../src/main/sources/localAssets'
import type { AppSettings } from '../../src/shared/ipc'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-agents-sync-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('central agent sync and disable removal', () => {
  it('syncs central agents/*.md to custom harness agentsPath and removes them when disabled', async () => {
    const tmp = await makeTempDir()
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
})
