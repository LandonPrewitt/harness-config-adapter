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
})
