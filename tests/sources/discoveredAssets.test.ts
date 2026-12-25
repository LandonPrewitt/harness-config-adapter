import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  discoverExternalAssets,
  importDiscoveredAsset,
  replaceDuplicateAsset
} from '../../src/main/sources/discoveredAssets'
import { ensureCentralRoot, listCentralSkills, readCanonicalMcps } from '../../src/main/sources/localAssets'
import type { ScanResult } from '../../src/shared/ipc'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-discovered-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('discoverExternalAssets & importDiscoveredAsset', () => {
  it('discovers pre-existing OpenCode skills and opencode.jsonc MCPs and transfers them to central', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const opencodeDir = path.join(tmp, '.config', 'opencode')
    const opencodeSkills = path.join(opencodeDir, 'skills')
    const featureSkillDir = path.join(opencodeSkills, 'feature-workflow')
    await fs.mkdir(featureSkillDir, { recursive: true })
    await fs.writeFile(
      path.join(featureSkillDir, 'SKILL.md'),
      '---\nname: feature-workflow\ndescription: Ship features cleanly\n---\n\n# Workflow\n',
      'utf8'
    )

    const opencodeConfig = path.join(opencodeDir, 'opencode.jsonc')
    await fs.writeFile(
      opencodeConfig,
      `{
  // OpenCode MCP servers
  "mcp": {
    "github": {
      "type": "local",
      "command": ["npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
`,
      'utf8'
    )

    const scan: ScanResult = {
      centralRoot,
      platform: process.platform,
      harnesses: [
        {
          id: 'opencode',
          name: 'OpenCode',
          category: 'cli',
          detected: true,
          enabled: true,
          skillsPath: opencodeSkills,
          mcpConfigPath: opencodeConfig,
          mcpFormat: 'opencode-mcp-json',
          usesNativeAgentsDir: true,
          existingSkillCount: 1,
          existingMcpCount: 1,
          syncedSkillCount: 0,
          conflictCount: 0
        }
      ],
      skills: [],
      mcps: [],
      repos: [],
      conflicts: [],
      scannedAt: new Date().toISOString()
    }

    const discovered = await discoverExternalAssets(scan)
    const skillItem = discovered.find((d) => d.kind === 'skill' && d.assetId === 'feature-workflow')
    const mcpItem = discovered.find((d) => d.kind === 'mcp' && d.assetId === 'github')

    expect(skillItem).toBeDefined()
    expect(skillItem?.canImport).toBe(true)
    expect(skillItem?.description).toBe('Ship features cleanly')

    expect(mcpItem).toBeDefined()
    expect(mcpItem?.canImport).toBe(true)
    expect(mcpItem?.detail).toContain('npx')

    // Transfer skill to central and verify link-back
    const skillRes = await importDiscoveredAsset(centralRoot, skillItem!.id)
    expect(skillRes.ok).toBe(true)

    const centralSkills = await listCentralSkills(centralRoot)
    expect(centralSkills.map((s) => s.id)).toContain('feature-workflow')

    const harnessLinkStat = await fs.lstat(featureSkillDir)
    expect(harnessLinkStat.isSymbolicLink()).toBe(true)

    // Transfer MCP to central mcps.json
    const mcpRes = await importDiscoveredAsset(centralRoot, mcpItem!.id)
    expect(mcpRes.ok).toBe(true)

    const centralMcps = await readCanonicalMcps(centralRoot)
    expect(centralMcps.map((m) => m.id)).toContain('github')
  })

  it('supports copy-keep-original, detects duplicate, and replaces duplicate with a link', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const claudeSkills = path.join(tmp, '.claude', 'skills')
    const syncedDir = path.join(claudeSkills, 'synced')
    await fs.mkdir(syncedDir, { recursive: true })
    await fs.writeFile(
      path.join(syncedDir, 'SKILL.md'),
      '---\nname: synced\ndescription: Local Claude skill\n---\n\nBody\n',
      'utf8'
    )

    const baseScan: ScanResult = {
      centralRoot,
      platform: process.platform,
      harnesses: [
        {
          id: 'claude-code',
          name: 'Claude Code',
          category: 'cli',
          detected: true,
          enabled: true,
          skillsPath: claudeSkills,
          mcpFormat: 'mcpServers-json',
          usesNativeAgentsDir: false,
          existingSkillCount: 1,
          existingMcpCount: 0,
          syncedSkillCount: 0,
          conflictCount: 0
        }
      ],
      skills: [],
      mcps: [],
      repos: [],
      conflicts: [],
      scannedAt: new Date().toISOString()
    }

    const first = await discoverExternalAssets(baseScan)
    const item = first.find((d) => d.assetId === 'synced')!
    expect(item.canImport).toBe(true)

    // Copy while keeping original
    const copyRes = await importDiscoveredAsset(centralRoot, item.id, 'copy-keep-original')
    expect(copyRes.ok).toBe(true)
    expect((await fs.lstat(syncedDir)).isSymbolicLink()).toBe(false)

    // Rescan with central skill present -> flagged as duplicate & replaceable
    const centralSkills = await listCentralSkills(centralRoot)
    const second = await discoverExternalAssets({ ...baseScan, skills: centralSkills })
    const dupe = second.find((d) => d.assetId === 'synced')!
    expect(dupe.alreadyInCentral).toBe(true)
    expect(dupe.canReplace).toBe(true)

    // Replace duplicate with link (backup created)
    const replaceRes = await replaceDuplicateAsset(
      {
        centralRoot,
        isCustomCentralRoot: true,
        onboardingCompleted: true,
        enabledHarnesses: { 'claude-code': true },
        customHarnesses: []
      },
      dupe.id
    )
    expect(replaceRes.ok).toBe(true)
    expect((await fs.lstat(syncedDir)).isSymbolicLink()).toBe(true)
  })

  it('discovers OpenCode instructions/*.md files and transfers them to central instructions/', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const opencodeDir = path.join(tmp, '.config', 'opencode')
    const opencodeSkills = path.join(opencodeDir, 'skills')
    const opencodeInstructions = path.join(opencodeDir, 'instructions')
    await fs.mkdir(opencodeSkills, { recursive: true })
    await fs.mkdir(opencodeInstructions, { recursive: true })
    await fs.writeFile(
      path.join(opencodeInstructions, 'commit-messages.md'),
      '# Commit Messages\nUse conventional commits.\n',
      'utf8'
    )

    const scan: ScanResult = {
      centralRoot,
      platform: process.platform,
      harnesses: [
        {
          id: 'opencode',
          name: 'OpenCode',
          category: 'cli',
          detected: true,
          enabled: true,
          skillsPath: opencodeSkills,
          mcpFormat: 'opencode-mcp-json',
          usesNativeAgentsDir: true,
          existingSkillCount: 0,
          existingMcpCount: 0,
          syncedSkillCount: 0,
          conflictCount: 0
        }
      ],
      skills: [],
      mcps: [],
      repos: [],
      conflicts: [],
      scannedAt: new Date().toISOString()
    }

    const discovered = await discoverExternalAssets(scan)
    const instr = discovered.find((d) => d.kind === 'instruction' && d.assetId === 'commit-messages.md')
    expect(instr).toBeDefined()
    expect(instr?.displayName).toBe('Commit Messages')
    expect(instr?.canImport).toBe(true)

    const transferRes = await importDiscoveredAsset(centralRoot, instr!.id, 'move-and-link')
    expect(transferRes.ok).toBe(true)

    const centralFile = await fs.readFile(path.join(centralRoot, 'instructions', 'commit-messages.md'), 'utf8')
    expect(centralFile).toContain('conventional commits')
    const stillInOpencode = await fs
      .lstat(path.join(opencodeInstructions, 'commit-messages.md'))
      .then(() => true, () => false)
    expect(stillInOpencode).toBe(false)
  })

  it('discovers skills inside nested category folders, stops descending at SKILL.md, and ignores dot-folders', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const opencodeSkills = path.join(tmp, '.config', 'opencode', 'skills')
    const cavemanDir = path.join(opencodeSkills, 'open-source', 'caveman')
    const mockSimpleDir = path.join(opencodeSkills, 'personalized-skills', 'mock-simple')
    const mockTemplatesDir = path.join(mockSimpleDir, 'templates')
    const nestedInsideSkill = path.join(mockTemplatesDir, 'example-child')
    const archivedDir = path.join(opencodeSkills, '.archived', 'old-skill')

    await fs.mkdir(cavemanDir, { recursive: true })
    await fs.mkdir(nestedInsideSkill, { recursive: true })
    await fs.mkdir(archivedDir, { recursive: true })

    await fs.writeFile(
      path.join(cavemanDir, 'SKILL.md'),
      '---\nname: caveman\ndescription: Talk like caveman\n---\n\n# Caveman\n',
      'utf8'
    )
    await fs.writeFile(
      path.join(mockSimpleDir, 'SKILL.md'),
      '---\nname: mock-simple\ndescription: Interactive UI mockups\n---\n\n# Mock Simple\n',
      'utf8'
    )
    await fs.writeFile(path.join(mockTemplatesDir, 'demo.html'), '<h1>Demo</h1>\n', 'utf8')
    await fs.writeFile(path.join(nestedInsideSkill, 'SKILL.md'), '# Should not be discovered separately\n', 'utf8')
    await fs.writeFile(path.join(archivedDir, 'SKILL.md'), '# Archived skill\n', 'utf8')

    const scan: ScanResult = {
      centralRoot,
      platform: process.platform,
      harnesses: [
        {
          id: 'opencode',
          name: 'OpenCode',
          category: 'cli',
          detected: true,
          enabled: true,
          skillsPath: opencodeSkills,
          mcpFormat: 'opencode-mcp-json',
          usesNativeAgentsDir: true,
          existingSkillCount: 2,
          existingMcpCount: 0,
          syncedSkillCount: 0,
          conflictCount: 0
        }
      ],
      skills: [],
      mcps: [],
      repos: [],
      conflicts: [],
      scannedAt: new Date().toISOString()
    }

    const discovered = await discoverExternalAssets(scan)
    const skills = discovered.filter((d) => d.kind === 'skill')
    expect(skills.map((s) => s.assetId)).toEqual(['caveman', 'mock-simple'])
    expect(skills.find((s) => s.assetId === 'caveman')?.sourcePath).toBe(cavemanDir)
    expect(skills.find((s) => s.assetId === 'mock-simple')?.sourcePath).toBe(mockSimpleDir)
    expect(skills.every((s) => s.canImport)).toBe(true)
  })

  it('imports a nested skill with move-and-link to central, links at top-level skillsPath, and leaves no nested symlink', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const opencodeSkills = path.join(tmp, '.config', 'opencode', 'skills')
    const mockSimpleDir = path.join(opencodeSkills, 'personalized-skills', 'mock-simple')
    const mockTemplatesDir = path.join(mockSimpleDir, 'templates')
    await fs.mkdir(mockTemplatesDir, { recursive: true })
    await fs.writeFile(
      path.join(mockSimpleDir, 'SKILL.md'),
      '---\nname: mock-simple\ndescription: Interactive UI mockups\n---\n\n# Mock Simple\n',
      'utf8'
    )
    await fs.writeFile(path.join(mockTemplatesDir, 'demo.html'), '<h1>Demo</h1>\n', 'utf8')

    const scan: ScanResult = {
      centralRoot,
      platform: process.platform,
      harnesses: [
        {
          id: 'opencode',
          name: 'OpenCode',
          category: 'cli',
          detected: true,
          enabled: true,
          skillsPath: opencodeSkills,
          mcpFormat: 'opencode-mcp-json',
          usesNativeAgentsDir: true,
          existingSkillCount: 1,
          existingMcpCount: 0,
          syncedSkillCount: 0,
          conflictCount: 0
        }
      ],
      skills: [],
      mcps: [],
      repos: [],
      conflicts: [],
      scannedAt: new Date().toISOString()
    }

    const discovered = await discoverExternalAssets(scan)
    const item = discovered.find((d) => d.kind === 'skill' && d.assetId === 'mock-simple')!
    expect(item).toBeDefined()

    const res = await importDiscoveredAsset(centralRoot, item.id, 'move-and-link')
    expect(res.ok).toBe(true)

    const centralSkillDir = path.join(centralRoot, 'skills', 'mock-simple')
    expect(await fs.readFile(path.join(centralSkillDir, 'SKILL.md'), 'utf8')).toContain('Mock Simple')
    expect(await fs.readFile(path.join(centralSkillDir, 'templates', 'demo.html'), 'utf8')).toContain('Demo')

    const topLevelLink = path.join(opencodeSkills, 'mock-simple')
    expect((await fs.lstat(topLevelLink)).isSymbolicLink()).toBe(true)
    expect(await fs.realpath(topLevelLink)).toBe(await fs.realpath(centralSkillDir))

    const nestedExists = await fs.lstat(mockSimpleDir).then(() => true, () => false)
    expect(nestedExists).toBe(false)
  })

  it('replaceDuplicateAsset on a nested duplicate backs up and removes the nested copy and links at top-level', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const centralSkillDir = path.join(centralRoot, 'skills', 'caveman')
    await fs.mkdir(centralSkillDir, { recursive: true })
    await fs.writeFile(
      path.join(centralSkillDir, 'SKILL.md'),
      '---\nname: caveman\ndescription: Central version\n---\n\n# Central\n',
      'utf8'
    )

    const opencodeSkills = path.join(tmp, '.config', 'opencode', 'skills')
    const nestedCavemanDir = path.join(opencodeSkills, 'open-source', 'caveman')
    await fs.mkdir(nestedCavemanDir, { recursive: true })
    await fs.writeFile(
      path.join(nestedCavemanDir, 'SKILL.md'),
      '---\nname: caveman\ndescription: Local nested duplicate\n---\n\n# Nested\n',
      'utf8'
    )

    const centralSkills = await listCentralSkills(centralRoot)
    const scan: ScanResult = {
      centralRoot,
      platform: process.platform,
      harnesses: [
        {
          id: 'opencode',
          name: 'OpenCode',
          category: 'cli',
          detected: true,
          enabled: true,
          skillsPath: opencodeSkills,
          mcpFormat: 'opencode-mcp-json',
          usesNativeAgentsDir: true,
          existingSkillCount: 1,
          existingMcpCount: 0,
          syncedSkillCount: 0,
          conflictCount: 0
        }
      ],
      skills: centralSkills,
      mcps: [],
      repos: [],
      conflicts: [],
      scannedAt: new Date().toISOString()
    }

    const discovered = await discoverExternalAssets(scan)
    const dupe = discovered.find((d) => d.kind === 'skill' && d.assetId === 'caveman')!
    expect(dupe).toBeDefined()
    expect(dupe.alreadyInCentral).toBe(true)
    expect(dupe.canReplace).toBe(true)

    const res = await replaceDuplicateAsset(
      {
        centralRoot,
        isCustomCentralRoot: true,
        onboardingCompleted: true,
        enabledHarnesses: { opencode: true },
        customHarnesses: []
      },
      dupe.id
    )
    expect(res.ok).toBe(true)
    expect(res.backupPath).toBeDefined()
    expect(await fs.readFile(path.join(res.backupPath!, 'SKILL.md'), 'utf8')).toContain('# Nested')

    const nestedExists = await fs.lstat(nestedCavemanDir).then(() => true, () => false)
    expect(nestedExists).toBe(false)

    const topLevelLink = path.join(opencodeSkills, 'caveman')
    expect((await fs.lstat(topLevelLink)).isSymbolicLink()).toBe(true)
    expect(await fs.realpath(topLevelLink)).toBe(await fs.realpath(centralSkillDir))
  })

  it('ignores dangling symlinks pointing inside centralRoot while still reporting external symlinks outside centralRoot', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const claudeSkills = path.join(tmp, '.claude', 'skills')
    await fs.mkdir(claudeSkills, { recursive: true })

    // 1. Dangling symlink pointing to a removed skill inside centralRoot/skills
    const deletedCentralSkill = path.join(centralRoot, 'skills', 'orphan-central')
    await fs.mkdir(deletedCentralSkill, { recursive: true })
    const danglingCentralLink = path.join(claudeSkills, 'orphan-central')
    await fs.symlink(
      deletedCentralSkill,
      danglingCentralLink,
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await fs.rm(deletedCentralSkill, { recursive: true, force: true })

    // 2. Valid external symlink pointing outside centralRoot
    const externalSkill = path.join(tmp, 'external-repo', 'ext-valid')
    await fs.mkdir(externalSkill, { recursive: true })
    await fs.writeFile(
      path.join(externalSkill, 'SKILL.md'),
      '---\nname: ext-valid\ndescription: External repo skill\n---\n\n# External\n',
      'utf8'
    )
    const validExternalLink = path.join(claudeSkills, 'ext-valid')
    await fs.symlink(
      externalSkill,
      validExternalLink,
      process.platform === 'win32' ? 'junction' : 'dir'
    )

    // 3. Dangling external symlink pointing outside centralRoot
    const deletedExternalSkill = path.join(tmp, 'external-repo', 'ext-dangling')
    await fs.mkdir(deletedExternalSkill, { recursive: true })
    const danglingExternalLink = path.join(claudeSkills, 'ext-dangling')
    await fs.symlink(
      deletedExternalSkill,
      danglingExternalLink,
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    await fs.rm(deletedExternalSkill, { recursive: true, force: true })

    const scan: ScanResult = {
      centralRoot,
      platform: process.platform,
      harnesses: [
        {
          id: 'claude-code',
          name: 'Claude Code',
          category: 'cli',
          detected: true,
          enabled: true,
          skillsPath: claudeSkills,
          mcpFormat: 'mcpServers-json',
          usesNativeAgentsDir: false,
          existingSkillCount: 1,
          existingMcpCount: 0,
          syncedSkillCount: 0,
          conflictCount: 0
        }
      ],
      skills: [],
      mcps: [],
      repos: [],
      conflicts: [],
      scannedAt: new Date().toISOString()
    }

    const discovered = await discoverExternalAssets(scan)
    const skillIds = discovered.filter((d) => d.kind === 'skill').map((d) => d.assetId)
    expect(skillIds).not.toContain('orphan-central')
    expect(skillIds).toEqual(['ext-dangling', 'ext-valid'])
    expect(discovered.find((d) => d.assetId === 'ext-dangling')?.description).toBe(
      'External symlink (outside central store)'
    )
    expect(discovered.find((d) => d.assetId === 'ext-valid')?.isSymlink).toBe(true)
  })
})
