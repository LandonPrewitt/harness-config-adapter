import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILT_IN_HARNESSES, runApplySync, runPlanSync, runScan } from '../../../src/core'
import {
  isPathInsideDir,
  normalizeComparablePath,
  stripWindowsExtendedPrefix
} from '../../../src/core/linking'
import { openState } from '../../../src/core/state/store'
import { discoverExternalAssets } from '../../../src/main/sources/discoveredAssets'
import { setRepoSkillEnabled } from '../../../src/main/sources/gitSources'
import {
  createLocalSkill,
  deleteCentralSkill,
  ensureCentralRoot,
  setSkillEnabled
} from '../../../src/main/sources/localAssets'
import type { AppSettings } from '../../../src/shared/ipc'

let home: string
let root: string
let settings: AppSettings

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-delete-skill-cleanup-'))
  vi.spyOn(os, 'homedir').mockReturnValue(home)
  vi.stubEnv('APPDATA', path.join(home, 'AppData', 'Roaming'))
  vi.stubEnv('XDG_CONFIG_HOME', path.join(home, '.config'))
  vi.stubEnv('OPENCODE_CONFIG_DIR', '')
  root = path.join(home, '.agents')
  settings = {
    centralRoot: root,
    isCustomCentralRoot: true,
    onboardingCompleted: true,
    autoSyncOnToggle: false,
    enabledHarnesses: Object.fromEntries(BUILT_IN_HARNESSES.map((h) => [h.id, false])),
    customHarnesses: []
  }
  await ensureCentralRoot(root)
})

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await fs.rm(home, { recursive: true, force: true })
})

const syncAll = async () => runApplySync(settings, (await runPlanSync(settings)).planId)

async function exists(targetPath: string): Promise<boolean> {
  return fs.lstat(targetPath).then(
    () => true,
    () => false
  )
}

describe('central skill deletion cleans up synced harness links and managed copies', () => {
  it('removes symlink/junction links, copy-mode directories, custom harness links, and state, leaving Discovered clean', async () => {
    const customSkillsPath = path.join(home, 'custom-harness', 'skills')
    settings.enabledHarnesses['claude-code'] = true
    settings.enabledHarnesses['codex-cli'] = true
    settings.enabledHarnesses['opencode'] = true
    settings.enabledHarnesses['vscode-copilot'] = true
    settings.enabledHarnesses['antigravity'] = true
    settings.enabledHarnesses['gemini-cli'] = true
    settings.customHarnesses = [
      { id: 'custom-one', name: 'Custom One', skillsPath: customSkillsPath }
    ]

    await createLocalSkill(root, {
      name: 'test-skill',
      description: 'Test deletion cleanup',
      instructions: '# Test Skill\n'
    })

    const applyResult = await syncAll()
    expect(applyResult.errors).toEqual([])
    expect(applyResult.applied).toBe(7)

    const targets = [
      path.join(home, '.claude', 'skills', 'test-skill'),
      path.join(home, '.codex', 'skills', 'test-skill'),
      path.join(home, '.config', 'opencode', 'skills', 'test-skill'),
      path.join(home, '.copilot', 'skills', 'test-skill'),
      path.join(home, '.gemini', 'config', 'skills', 'test-skill'),
      path.join(home, '.gemini', 'skills', 'test-skill'),
      path.join(customSkillsPath, 'test-skill')
    ]
    for (const target of targets) {
      expect(await exists(target)).toBe(true)
    }
    expect((await fs.lstat(targets[0])).isSymbolicLink()).toBe(true)
    expect((await fs.lstat(targets[4])).isSymbolicLink()).toBe(false)
    expect((await fs.lstat(targets[4])).isDirectory()).toBe(true)
    expect(Object.keys((await openState(root)).entries)).toHaveLength(7)

    await deleteCentralSkill(root, 'test-skill', {
      customHarnesses: settings.customHarnesses
    })

    expect(await exists(path.join(root, 'skills', 'test-skill'))).toBe(false)
    for (const target of targets) {
      expect(await exists(target)).toBe(false)
    }
    expect(Object.keys((await openState(root)).entries)).toHaveLength(0)

    const scan = await runScan(settings)
    const discovered = await discoverExternalAssets(scan)
    expect(discovered.filter((d) => d.kind === 'skill')).toEqual([])
  })

  it('never removes unrelated user directories, local files, modified copies, or external symlinks', async () => {
    settings.enabledHarnesses['claude-code'] = true
    settings.enabledHarnesses['codex-cli'] = true
    settings.enabledHarnesses['antigravity'] = true
    settings.enabledHarnesses['opencode'] = true

    await createLocalSkill(root, {
      name: 'shared-name',
      description: 'Central skill',
      instructions: '# Central\n'
    })

    // Unrelated user-created local directory in Codex with the same name
    const codexUserDir = path.join(home, '.codex', 'skills', 'shared-name')
    await fs.mkdir(codexUserDir, { recursive: true })
    await fs.writeFile(path.join(codexUserDir, 'SKILL.md'), '# User local copy\n', 'utf8')

    // Unrelated external symlink in OpenCode pointing outside centralRoot
    const externalRepoSkill = path.join(home, 'external-repo', 'shared-name')
    await fs.mkdir(externalRepoSkill, { recursive: true })
    await fs.writeFile(path.join(externalRepoSkill, 'SKILL.md'), '# External skill\n', 'utf8')
    const opencodeExtLink = path.join(home, '.config', 'opencode', 'skills', 'shared-name')
    await fs.mkdir(path.dirname(opencodeExtLink), { recursive: true })
    await fs.symlink(
      externalRepoSkill,
      opencodeExtLink,
      process.platform === 'win32' ? 'junction' : 'dir'
    )

    // Sync -> Claude gets central link, Antigravity gets managed copy, Codex & OpenCode conflict and are left alone
    const applyResult = await syncAll()
    expect(applyResult.applied).toBe(2)

    // Locally modify Antigravity's managed copy so it becomes user-owned
    const antigravityCopy = path.join(home, '.gemini', 'config', 'skills', 'shared-name')
    await fs.writeFile(path.join(antigravityCopy, 'SKILL.md'), '# Edited locally\n', 'utf8')

    // Also place an unrelated loose local file with the same name in another harness (Cursor)
    const cursorLocalFile = path.join(home, '.cursor', 'skills', 'shared-name')
    await fs.mkdir(path.dirname(cursorLocalFile), { recursive: true })
    await fs.writeFile(cursorLocalFile, '# Unrelated file\n', 'utf8')

    await deleteCentralSkill(root, 'shared-name')

    // Central skill and synced Claude link are deleted
    expect(await exists(path.join(root, 'skills', 'shared-name'))).toBe(false)
    expect(await exists(path.join(home, '.claude', 'skills', 'shared-name'))).toBe(false)

    // Unrelated user assets and modified copy are preserved intact
    expect(await fs.readFile(path.join(codexUserDir, 'SKILL.md'), 'utf8')).toBe(
      '# User local copy\n'
    )
    expect((await fs.lstat(opencodeExtLink)).isSymbolicLink()).toBe(true)
    expect(await fs.readFile(path.join(opencodeExtLink, 'SKILL.md'), 'utf8')).toBe(
      '# External skill\n'
    )
    expect(await fs.readFile(path.join(antigravityCopy, 'SKILL.md'), 'utf8')).toBe(
      '# Edited locally\n'
    )
    expect(await fs.readFile(cursorLocalFile, 'utf8')).toBe('# Unrelated file\n')

    // Stale ownership entries for Claude and Antigravity are cleaned up
    expect(Object.keys((await openState(root)).entries)).toHaveLength(0)
  })

  it('cleans up links and managed copies in disabled harnesses and custom harnesses', async () => {
    const customSkillsPath = path.join(home, 'my-custom', 'skills')
    settings.enabledHarnesses['claude-code'] = true
    settings.enabledHarnesses['antigravity'] = true
    settings.customHarnesses = [
      { id: 'custom-ide', name: 'Custom IDE', skillsPath: customSkillsPath }
    ]

    await createLocalSkill(root, {
      name: 'portable-skill',
      description: 'Synced before harness disabled',
      instructions: '# Portable\n'
    })
    expect((await syncAll()).applied).toBe(3)

    // Disable built-in harnesses before deleting the central skill
    settings.enabledHarnesses['claude-code'] = false
    settings.enabledHarnesses['antigravity'] = false

    await deleteCentralSkill(root, 'portable-skill', {
      customHarnesses: settings.customHarnesses
    })

    expect(await exists(path.join(home, '.claude', 'skills', 'portable-skill'))).toBe(false)
    expect(await exists(path.join(home, '.gemini', 'config', 'skills', 'portable-skill'))).toBe(
      false
    )
    expect(await exists(path.join(customSkillsPath, 'portable-skill'))).toBe(false)
    expect(Object.keys((await openState(root)).entries)).toHaveLength(0)
  })

  it('cleans up copy-fallback single-file skills while preserving locally edited copies', async () => {
    settings.enabledHarnesses['claude-code'] = true
    settings.enabledHarnesses['codex-cli'] = true

    const centralFile = path.join(root, 'skills', 'quick-note.md')
    await fs.writeFile(centralFile, '# Quick Note\n', 'utf8')

    // Force copy fallback for file symlinks on Windows (and direct copy on Antigravity)
    if (process.platform === 'win32') {
      const origSymlink = fs.symlink
      vi.spyOn(fs, 'symlink').mockImplementation(async (target, linkPath, type) => {
        if (type === 'file') {
          throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
        }
        return origSymlink(target, linkPath, type)
      })
    }
    settings.enabledHarnesses['antigravity'] = true

    const res = await syncAll()
    expect(res.applied).toBe(3)

    const claudeFile = path.join(home, '.claude', 'skills', 'quick-note.md')
    const codexFile = path.join(home, '.codex', 'skills', 'quick-note.md')
    const antigravityFile = path.join(home, '.gemini', 'config', 'skills', 'quick-note.md')
    expect(await exists(claudeFile)).toBe(true)
    expect(await exists(codexFile)).toBe(true)
    expect(await exists(antigravityFile)).toBe(true)

    // Edit Antigravity's copy locally so it must be preserved
    await fs.writeFile(antigravityFile, '# Locally customized note\n', 'utf8')

    await deleteCentralSkill(root, 'quick-note.md')

    expect(await exists(centralFile)).toBe(false)
    expect(await exists(claudeFile)).toBe(false)
    expect(await exists(codexFile)).toBe(false)
    expect(await fs.readFile(antigravityFile, 'utf8')).toBe('# Locally customized note\n')
    expect(Object.keys((await openState(root)).entries)).toHaveLength(0)
  })

  it('cleans up repo-linked central skill links (both central and direct .sources links) without deleting the cloned repo', async () => {
    settings.enabledHarnesses['claude-code'] = true
    settings.enabledHarnesses['antigravity'] = true
    settings.enabledHarnesses['codex-cli'] = true

    const repoSkillDir = path.join(root, '.sources', 'sample-repo', 'skills', 'repo-skill')
    await fs.mkdir(repoSkillDir, { recursive: true })
    await fs.writeFile(
      path.join(repoSkillDir, 'SKILL.md'),
      '---\nname: repo-skill\ndescription: From git repo\n---\n\n# Repo Skill\n',
      'utf8'
    )

    await setRepoSkillEnabled(root, 'sample-repo', 'skills/repo-skill', 'repo-skill', true)

    // Pre-place a direct symlink in Codex pointing straight to the .sources skill directory
    const codexDirectLink = path.join(home, '.codex', 'skills', 'repo-skill')
    await fs.mkdir(path.dirname(codexDirectLink), { recursive: true })
    await fs.symlink(
      repoSkillDir,
      codexDirectLink,
      process.platform === 'win32' ? 'junction' : 'dir'
    )

    // Sync Claude (link to central/skills/repo-skill) and Antigravity (managed copy)
    const res = await syncAll()
    expect(res.applied).toBe(2)

    await deleteCentralSkill(root, 'repo-skill')

    // Central link and all harness entries are removed
    expect(await exists(path.join(root, 'skills', 'repo-skill'))).toBe(false)
    expect(await exists(path.join(home, '.claude', 'skills', 'repo-skill'))).toBe(false)
    expect(await exists(path.join(home, '.gemini', 'config', 'skills', 'repo-skill'))).toBe(false)
    expect(await exists(codexDirectLink)).toBe(false)
    expect(Object.keys((await openState(root)).entries)).toHaveLength(0)

    // Cloned repository skill remains intact
    expect(await fs.readFile(path.join(repoSkillDir, 'SKILL.md'), 'utf8')).toContain('# Repo Skill')

    const scan = await runScan(settings)
    const discovered = await discoverExternalAssets(scan)
    expect(discovered.filter((d) => d.kind === 'skill')).toEqual([])
  })

  it('cleans up lingering harness links and copies when deleting a skill that was already disabled', async () => {
    settings.enabledHarnesses['claude-code'] = true
    settings.enabledHarnesses['antigravity'] = true

    await createLocalSkill(root, {
      name: 'disabled-then-deleted',
      description: 'Toggled off before delete',
      instructions: '# Disabled\n'
    })
    expect((await syncAll()).applied).toBe(2)

    // Disable without running sync yet (leaving dangling link in Claude and copy in Antigravity)
    await setSkillEnabled(root, 'disabled-then-deleted', false)
    expect(await exists(path.join(root, '.disabled', 'skills', 'disabled-then-deleted'))).toBe(true)

    await deleteCentralSkill(root, 'disabled-then-deleted')

    expect(await exists(path.join(root, '.disabled', 'skills', 'disabled-then-deleted'))).toBe(
      false
    )
    expect(await exists(path.join(home, '.claude', 'skills', 'disabled-then-deleted'))).toBe(false)
    expect(
      await exists(path.join(home, '.gemini', 'config', 'skills', 'disabled-then-deleted'))
    ).toBe(false)
    expect(Object.keys((await openState(root)).entries)).toHaveLength(0)
  })

  it('handles shared central skills directory junction safely without affecting sibling skills', async () => {
    settings.enabledHarnesses['claude-code'] = true

    await createLocalSkill(root, {
      name: 'keep-me',
      description: 'Sibling skill',
      instructions: '# Keep\n'
    })
    await createLocalSkill(root, {
      name: 'remove-me',
      description: 'Deleted skill',
      instructions: '# Remove\n'
    })

    const claudeSkills = path.join(home, '.claude', 'skills')
    await fs.mkdir(path.dirname(claudeSkills), { recursive: true })
    await fs.symlink(
      path.join(root, 'skills'),
      claudeSkills,
      process.platform === 'win32' ? 'junction' : 'dir'
    )

    await deleteCentralSkill(root, 'remove-me')

    expect(await exists(path.join(root, 'skills', 'remove-me'))).toBe(false)
    expect(await exists(path.join(root, 'skills', 'keep-me'))).toBe(true)
    expect((await fs.lstat(claudeSkills)).isSymbolicLink()).toBe(true)
  })

  it('normalizes Windows extended prefixes, trailing slashes, and case-insensitive paths', () => {
    expect(
      stripWindowsExtendedPrefix('\\\\?\\C:\\Users\\Lando\\.agents\\skills\\test-skill\\', 'win32')
    ).toBe('C:\\Users\\Lando\\.agents\\skills\\test-skill\\')
    expect(stripWindowsExtendedPrefix('\\\\?\\UNC\\server\\share\\skills\\a', 'win32')).toBe(
      '\\\\server\\share\\skills\\a'
    )
    expect(stripWindowsExtendedPrefix('\\\\?\\C:\\foo', 'linux')).toBe('\\\\?\\C:\\foo')

    if (process.platform === 'win32') {
      expect(
        normalizeComparablePath('\\\\?\\C:\\Users\\Lando\\.agents\\skills\\Test-Skill\\', 'win32')
      ).toBe(normalizeComparablePath('c:\\users\\lando\\.agents\\skills\\test-skill', 'win32'))
      expect(
        isPathInsideDir(
          '\\\\?\\C:\\Users\\Lando\\.agents\\skills\\test-skill\\',
          'c:\\users\\lando\\.agents\\skills',
          'win32'
        )
      ).toBe(true)
    }
  })
})
