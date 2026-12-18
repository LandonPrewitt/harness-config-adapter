import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { digest } from '../src/core/state/store'
import { deleteDiscoveredAsset, discoverExternalAssets } from '../src/main/sources/discoveredAssets'
import type { HarnessStatus, ScanResult } from '../src/shared/ipc'

let root: string
let harness: HarnessStatus
let scan: ScanResult

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hca-discovered-')))
  const configRootPath = path.join(root, 'opencode')
  harness = {
    id: 'opencode', name: 'OpenCode', category: 'cli', detected: true, enabled: true,
    configRootPath, skillsPath: path.join(configRootPath, 'skills'),
    instructionsPath: path.join(configRootPath, 'AGENTS.md'),
    mcpConfigPath: path.join(configRootPath, 'opencode.jsonc'), mcpFormat: 'opencode-mcp-json',
    pluginFormat: 'opencode', usesNativeAgentsDir: true,
    existingSkillCount: 0, existingMcpCount: 0, syncedSkillCount: 0, conflictCount: 0
  }
  scan = {
    centralRoot: path.join(root, 'central'), platform: process.platform, harnesses: [harness],
    skills: [], mcps: [], repos: [], conflicts: [], scannedAt: new Date().toISOString()
  }
})

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

async function write(file: string, text = '# Local\n'): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, text)
}

const config = `{
  // Keep config and peer comments.
  "plugin": ["other-plugin"],
  "mcp": {
    "selected": { "type": "local", "command": ["foo"] },
    // Keep this server.
    "peer": { "type": "local", "command": ["bar"] }
  }
}\n`

describe('deleting a discovered harness asset', () => {
  it('moves each standalone local asset to recovery and keeps sibling assets and symlink targets', async () => {
    const skill = path.join(harness.skillsPath, 'group', 'local-skill')
    const agent = path.join(harness.configRootPath!, 'agents', 'local-agent.md')
    const standaloneInstruction = path.join(harness.configRootPath!, 'instructions', 'personal.md')
    const plugin = path.join(harness.configRootPath!, 'plugins', 'local-plugin.ts')
    const sibling = path.join(harness.configRootPath!, 'plugins', 'sibling.ts')
    const target = path.join(root, 'elsewhere')
    const targetFile = path.join(target, 'outside.txt')
    await write(path.join(skill, 'SKILL.md'))
    await write(path.join(skill, 'notes.txt'))
    await write(targetFile, 'outside')
    await fs.symlink(target, path.join(skill, 'external-link'), process.platform === 'win32' ? 'junction' : 'dir')
    for (const file of [agent, standaloneInstruction, harness.instructionsPath!, plugin, sibling]) {
      await write(file)
    }
    const assets = await discoverExternalAssets(scan)
    const hiddenId = assets.find(asset => asset.sourcePath === agent)!.id
    const hiddenAssets = await discoverExternalAssets(scan, [hiddenId])
    expect(hiddenAssets.find(asset => asset.id === hiddenId)?.ignored).toBe(true)
    for (const source of [skill, agent, standaloneInstruction, harness.instructionsPath!, plugin]) {
      const asset = hiddenAssets.find(item => item.sourcePath === source)!
      expect(asset.deletionToken).toBeTruthy()
      const { backupPath } = await deleteDiscoveredAsset(scan, asset.id, asset.deletionToken!)
      await expect(fs.lstat(source)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(await fs.readFile(source === skill ? path.join(backupPath, 'notes.txt') : backupPath, 'utf8')).toBe('# Local\n')
      if (source === skill) {
        const link = path.join(backupPath, 'external-link')
        expect((await fs.lstat(link)).isSymbolicLink()).toBe(true)
        expect(await fs.realpath(link)).toBe(target)
      }
    }
    expect(await fs.readFile(targetFile, 'utf8')).toBe('outside')
    expect((await discoverExternalAssets(scan)).map(asset => asset.sourcePath)).toEqual([sibling])
  })

  it('deletes only the selected MCP entry and backs up the exact JSONC config', async () => {
    await write(harness.mcpConfigPath!, config)
    const [selected] = (await discoverExternalAssets(scan)).filter(asset => asset.assetId === 'selected')
    const { backupPath } = await deleteDiscoveredAsset(scan, selected.id, selected.deletionToken!)
    expect(await fs.readFile(backupPath, 'utf8')).toBe(config)
    const current = await fs.readFile(harness.mcpConfigPath!, 'utf8')
    expect(current).not.toContain('"selected"')
    for (const preserved of ['// Keep config and peer comments.', '// Keep this server.', '"peer"', '"other-plugin"']) {
      expect(current).toContain(preserved)
    }
    expect((await discoverExternalAssets(scan)).map(asset => asset.assetId)).toEqual(['peer'])
  })

  it('moves a manifest-backed plugin without touching the parent or an unrecognized installation', async () => {
    harness.pluginFormat = 'gemini-cli'
    harness.pluginsPath = path.join(harness.configRootPath!, 'extensions')
    const installed = path.join(harness.pluginsPath, 'extension')
    const manifest = 'gemini-extension.json'
    const unknown = path.join(harness.pluginsPath, 'unknown', 'data.txt')
    await write(path.join(installed, manifest), '{"name":"extension"}')
    await write(unknown, 'installation data')
    const assets = await discoverExternalAssets(scan)
    const asset = assets.find(item => item.sourcePath === installed)!
    expect(asset.deletionToken).toBeTruthy()
    expect(assets.find(item => item.sourcePath === harness.pluginsPath)?.deletionToken).toBeUndefined()
    const { backupPath } = await deleteDiscoveredAsset(scan, asset.id, asset.deletionToken!)
    await expect(fs.lstat(installed)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await fs.readFile(path.join(backupPath, manifest), 'utf8')).toBe('{"name":"extension"}')
    expect(await fs.readFile(unknown, 'utf8')).toBe('installation data')
  })

  it('rejects forged IDs, changed assets, stale confirmation after a rescan, and a swapped parent symlink', async () => {
    const skill = path.join(harness.skillsPath, 'a.md')
    await write(skill)
    const [asset] = await discoverExternalAssets(scan)
    expect(asset.deletionToken).toBeTruthy()
    await expect(deleteDiscoveredAsset(scan, skill, asset.deletionToken!)).rejects.toThrow(/no longer available/)
    await write(skill, 'new content')
    await expect(deleteDiscoveredAsset(scan, asset.id, asset.deletionToken!)).rejects.toThrow(/changed/)
    const [latest] = await discoverExternalAssets(scan)
    await expect(deleteDiscoveredAsset(scan, asset.id, asset.deletionToken!)).rejects.toThrow(/no longer available/)
    const moved = path.join(root, 'redirected')
    await fs.rename(harness.skillsPath, moved)
    await fs.symlink(moved, harness.skillsPath, 'junction')
    await expect(deleteDiscoveredAsset(scan, latest.id, latest.deletionToken!)).rejects.toThrow(/changed/)
    expect(await fs.readFile(path.join(moved, 'a.md'), 'utf8')).toBe('new content')
  })

  it('refuses built-in, read-only, managed, linked, shared and aggregate sources', async () => {
    const readOnly = path.join(harness.skillsPath, 'readonly.md')
    const copied = path.join(harness.skillsPath, 'managed.md')
    const external = path.join(root, 'external-skill')
    const pluginRegistry = path.join(harness.configRootPath!, 'plugins', 'installed_plugins.json')
    await write(readOnly)
    await fs.chmod(readOnly, 0o400)
    try {
      await write(path.join(harness.skillsPath, 'bundled', 'item', 'SKILL.md'))
      await write(copied)
      await write(path.join(external, 'SKILL.md'))
      await fs.symlink(external, path.join(harness.skillsPath, 'linked-skill'), process.platform === 'win32' ? 'junction' : 'dir')
      await write(pluginRegistry, '{}')
      await write(harness.instructionsPath!, '# Personal\n<!-- BEGIN: harness-config-adapter managed instructions -->\ntext\n<!-- END: harness-config-adapter managed instructions -->\n')
      await write(harness.mcpConfigPath!, config)
      await write(path.join(scan.centralRoot, '.adapter-state.json'), JSON.stringify({
        version: 1, entries: { [digest([harness.id, 'skill', 'managed.md', copied])]: { managed: 'old fingerprint' } }
      }))
      scan.harnesses.push({
        ...harness, id: 'other', detected: false, enabled: false,
        skillsPath: path.join(root, 'other', 'skills'), instructionsPath: undefined
      })
      const items = await discoverExternalAssets(scan)
      expect(items.map(item => item.assetId)).toEqual(expect.arrayContaining([
        'readonly.md', 'managed.md', 'linked-skill', 'item', 'plugins', 'selected', 'opencode-agents.md'
      ]))
      expect(items.every(item => !item.deletionToken)).toBe(true)
      for (const item of items) {
        await expect(deleteDiscoveredAsset(scan, item.id, 'forged')).rejects.toThrow(/no longer available/)
      }
    } finally {
      await fs.chmod(readOnly, 0o600).catch(() => {})
    }
  })

  it('rechecks config contents and current harness ownership before mutating', async () => {
    await write(harness.mcpConfigPath!, config)
    const getSelected = async () => (await discoverExternalAssets(scan)).find(item => item.assetId === 'selected')!
    const old = await getSelected()
    await write(harness.mcpConfigPath!, config.replace('"bar"', '"new peer"'))
    await expect(deleteDiscoveredAsset(scan, old.id, old.deletionToken!)).rejects.toThrow(/changed/)
    const next = await getSelected()
    const changedScan = { ...scan, harnesses: [{ ...harness, mcpConfigPath: path.join(root, 'other.jsonc') }] }
    await expect(deleteDiscoveredAsset(changedScan, next.id, next.deletionToken!)).rejects.toThrow(/changed/)
    expect(await fs.readFile(harness.mcpConfigPath!, 'utf8')).toContain('"selected"')
  })
})
