import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  discoverSkillsInRepo,
  removeRepository,
  setRepoSkillEnabled
} from '../../src/main/sources/gitSources'
import {
  createLocalSkill,
  ensureCentralRoot,
  listCentralSkills,
  listDisabledSkills,
  setSkillEnabled
} from '../../src/main/sources/localAssets'
import {
  createInstruction,
  deleteInstruction,
  listInstructions,
  readInstruction,
  saveInstruction,
  setInstructionEnabled
} from '../../src/main/sources/instructionsStore'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-toggles-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('skill enable/disable toggles', () => {
  it('moves local skills between skills/ and .disabled/skills/', async () => {
    const root = await makeTempDir()
    await ensureCentralRoot(root)

    await createLocalSkill(root, {
      name: 'refactor-helper',
      description: 'Helps refactor safely',
      instructions: '# Refactor\nKeep diffs small.'
    })

    expect((await listCentralSkills(root)).map((s) => s.id)).toEqual(['refactor-helper'])
    expect(await listDisabledSkills(root)).toHaveLength(0)

    await setSkillEnabled(root, 'refactor-helper', false)
    expect(await listCentralSkills(root)).toHaveLength(0)
    expect((await listDisabledSkills(root)).map((s) => s.id)).toEqual(['refactor-helper'])

    await setSkillEnabled(root, 'refactor-helper', true)
    expect((await listCentralSkills(root)).map((s) => s.id)).toEqual(['refactor-helper'])
    expect(await listDisabledSkills(root)).toHaveLength(0)
  })

  it('preserves Git-cloned skills in .disabled/skills/ on disable and only removes on explicit repo unlink', async () => {
    const root = await makeTempDir()
    await ensureCentralRoot(root)

    const repoDir = path.join(root, '.sources', 'playwright-repo')
    const skillDir = path.join(repoDir, 'skills', 'playwright-cli')
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: playwright-cli\ndescription: Browser automation skill\n---\n\n# Playwright\n',
      'utf8'
    )

    // Link skill from cloned repo into central skills/
    await setRepoSkillEnabled(root, 'playwright-repo', 'skills/playwright-cli', 'playwright-cli', true)
    expect((await listCentralSkills(root)).map((s) => ({ id: s.id, origin: s.origin, repoSlug: s.repoSlug }))).toEqual([
      { id: 'playwright-cli', origin: 'repo', repoSlug: 'playwright-repo' }
    ])

    // Disabling in central moves symlink to .disabled/skills/ instead of deleting it
    await setSkillEnabled(root, 'playwright-cli', false)
    expect(await listCentralSkills(root)).toHaveLength(0)
    const disabled = await listDisabledSkills(root)
    expect(disabled).toHaveLength(1)
    expect(disabled[0]).toMatchObject({
      id: 'playwright-cli',
      origin: 'repo',
      repoSlug: 'playwright-repo'
    })
    const disabledStat = await fs.lstat(path.join(root, '.disabled', 'skills', 'playwright-cli'))
    expect(disabledStat.isSymbolicLink()).toBe(true)

    // Git repo view still considers the skill linked/checked
    const repoWhileDisabled = await discoverSkillsInRepo(root, repoDir, 'playwright-repo')
    expect(repoWhileDisabled[0].enabled).toBe(true)

    // Re-enabling moves symlink back to skills/
    await setSkillEnabled(root, 'playwright-cli', true)
    expect((await listCentralSkills(root)).map((s) => ({ id: s.id, origin: s.origin, repoSlug: s.repoSlug }))).toEqual([
      { id: 'playwright-cli', origin: 'repo', repoSlug: 'playwright-repo' }
    ])
    expect(await listDisabledSkills(root)).toHaveLength(0)

    // Disable again, then explicitly remove from Git repo view -> removes from both skills/ and .disabled/skills/
    await setSkillEnabled(root, 'playwright-cli', false)
    const afterExplicitRemove = await setRepoSkillEnabled(
      root,
      'playwright-repo',
      'skills/playwright-cli',
      'playwright-cli',
      false
    )
    expect(afterExplicitRemove[0].enabled).toBe(false)
    expect(await listCentralSkills(root)).toHaveLength(0)
    expect(await listDisabledSkills(root)).toHaveLength(0)

    // Re-link, disable, and remove the entire repository -> cleans up disabled symlink too
    await setRepoSkillEnabled(root, 'playwright-repo', 'skills/playwright-cli', 'playwright-cli', true)
    await setSkillEnabled(root, 'playwright-cli', false)
    await removeRepository(root, 'playwright-repo')
    expect(await listCentralSkills(root)).toHaveLength(0)
    expect(await listDisabledSkills(root)).toHaveLength(0)
  })
})

describe('modular global instructions store', () => {
  it('creates, edits, toggles, and deletes modular instruction files', async () => {
    const root = await makeTempDir()
    await ensureCentralRoot(root)

    await createInstruction(root, {
      name: '02-git-workflow',
      content: '# Git Workflow\nUse small commits.'
    })
    await createInstruction(root, {
      name: '01-coding-style',
      content: '# Coding Style\nPrefer clear names.'
    })

    const listed = await listInstructions(root)
    expect(listed.map((i) => i.filename)).toEqual(['01-coding-style.md', '02-git-workflow.md'])
    expect(listed.every((i) => i.enabled)).toBe(true)

    await setInstructionEnabled(root, '02-git-workflow.md', false)
    const afterDisable = await listInstructions(root)
    expect(afterDisable.find((i) => i.id === '02-git-workflow.md')?.enabled).toBe(false)

    // Still editable while disabled
    await saveInstruction(root, '02-git-workflow.md', '# Git Workflow\nSquash merges.\n')
    expect(await readInstruction(root, '02-git-workflow.md')).toContain('Squash merges.')

    await setInstructionEnabled(root, '02-git-workflow.md', true)
    expect((await listInstructions(root)).every((i) => i.enabled)).toBe(true)

    await deleteInstruction(root, '01-coding-style.md')
    expect((await listInstructions(root)).map((i) => i.filename)).toEqual(['02-git-workflow.md'])
  })
})
