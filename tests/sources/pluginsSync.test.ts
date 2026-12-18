import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parse as parseJsonc } from 'jsonc-parser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BUILT_IN_HARNESSES,
  runApplySync,
  runPlanSync,
  runResolveConflict,
  runScan
} from '../../src/core'
import { linkSkill } from '../../src/core/linking'
import { digest, openState } from '../../src/core/state/store'
import { discoverExternalAssets } from '../../src/main/sources/discoveredAssets'
import { ensureCentralRoot } from '../../src/main/sources/localAssets'
import {
  clonePluginRepo,
  listCentralPlugins,
  setCentralPluginEnabled,
  setRepoPluginEnabled
} from '../../src/main/sources/pluginsStore'
import type { AppSettings } from '../../src/shared/ipc'

const execFileAsync = promisify(execFile)
const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-plugins-sync-test-'))
  tempDirs.push(dir)
  return dir
}

async function runGit(args: string[], cwd: string): Promise<void> {
  await execFileAsync('git', args, { cwd, windowsHide: true })
}

async function seedOldBundledSkill(
  centralRoot: string, harnessId: string, source: string, target: string, copy = false
) {
  const { fingerprint } = await linkSkill(source, target, undefined, copy)
  const state = await openState(centralRoot)
  const id = digest([harnessId, 'skill', path.basename(target), target])
  state.entries[id] = { managed: fingerprint }
  await state.save()
  return id
}

async function createClaudePluginFixtureRepo(rootDir: string): Promise<string> {
  const repoDir = path.join(rootDir, 'fixture-plugin-repo')
  const pluginDir = path.join(repoDir, 'plugins', 'super-helper')
  await fs.mkdir(path.join(pluginDir, '.claude-plugin'), { recursive: true })
  await fs.mkdir(path.join(pluginDir, 'hooks'), { recursive: true })
  await fs.mkdir(path.join(pluginDir, 'skills', 'review-skill'), { recursive: true })
  await fs.mkdir(path.join(pluginDir, 'agents'), { recursive: true })
  await fs.mkdir(path.join(pluginDir, 'rules'), { recursive: true })

  await fs.writeFile(
    path.join(pluginDir, '.claude-plugin', 'plugin.json'),
    JSON.stringify(
      {
        name: 'super-helper',
        description: 'Cross-harness helper plugin',
        version: '1.2.3'
      },
      null,
      2
    ),
    'utf8'
  )
  await fs.writeFile(
    path.join(pluginDir, '.mcp.json'),
    JSON.stringify(
      {
        mcpServers: {
          docs: { command: 'npx', args: ['-y', '@example/docs-mcp'] }
        }
      },
      null,
      2
    ),
    'utf8'
  )
  await fs.writeFile(
    path.join(pluginDir, 'hooks', 'hooks.json'),
    JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', command: 'echo ok' }] } }, null, 2),
    'utf8'
  )
  await fs.writeFile(
    path.join(pluginDir, 'skills', 'review-skill', 'SKILL.md'),
    '---\nname: review-skill\ndescription: Reviews code\n---\n\n# Review\n',
    'utf8'
  )
  await fs.writeFile(
    path.join(pluginDir, 'agents', 'triage.md'),
    '---\nname: triage\ndescription: Triage agent\n---\n\n# Triage\n',
    'utf8'
  )
  await fs.writeFile(
    path.join(pluginDir, 'rules', 'AGENTS.md'),
    '# Plugin Rules\nAlways check edge cases.\n',
    'utf8'
  )

  await runGit(['init', '-b', 'main'], repoDir)
  await runGit(['config', 'user.email', 'test@example.com'], repoDir)
  await runGit(['config', 'user.name', 'Test User'], repoDir)
  await runGit(['add', '.'], repoDir)
  await runGit(['commit', '-m', 'Initial plugin fixture'], repoDir)
  return repoDir
}

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('central plugins discovery, adaptation, sync, and disable removal', () => {
  it('discovers a Claude Code plugin from a git repo, adapts and syncs across harnesses, skips declarative bundles for OpenCode, and cleans up on disable', async () => {
    const tmp = await makeTempDir()
    vi.spyOn(os, 'homedir').mockReturnValue(tmp)
    const centralRoot = path.join(tmp, '.agents')
    await ensureCentralRoot(centralRoot)

    const fixtureRepo = await createClaudePluginFixtureRepo(tmp)
    const cloned = await clonePluginRepo(centralRoot, fixtureRepo, 'fixture-plugins')

    expect(cloned.plugins).toHaveLength(1)
    const discovered = cloned.plugins[0]
    expect(discovered.pluginName).toBe('super-helper')
    expect(discovered.format).toBe('claude-code')
    expect(discovered.version).toBe('1.2.3')
    expect(discovered.hasSkills).toBe(true)
    expect(discovered.skillCount).toBe(1)
    expect(discovered.hasAgents).toBe(true)
    expect(discovered.agentCount).toBe(1)
    expect(discovered.hasHooks).toBe(true)
    expect(discovered.hasMcp).toBe(true)
    expect(discovered.hasRules).toBe(true)
    expect(discovered.enabled).toBe(false)

    // Enable plugin into ~/.agents/plugins/super-helper
    const updatedList = await setRepoPluginEnabled(
      centralRoot,
      'fixture-plugins',
      discovered.relativePath,
      discovered.pluginName,
      true
    )
    expect(updatedList[0].enabled).toBe(true)

    const centralPlugins = await listCentralPlugins(centralRoot)
    expect(centralPlugins).toHaveLength(1)
    expect(centralPlugins[0].origin).toBe('repo')
    expect(centralPlugins[0].repoSlug).toBe('fixture-plugins')

    // Set up 4 isolated harness targets (Antigravity, Claude Code, Gemini CLI, OpenCode)
    const agyPlugins = path.join(tmp, 'antigravity', 'plugins')
    const claudePlugins = path.join(tmp, 'claude', 'plugins')
    const geminiPlugins = path.join(tmp, 'gemini', 'extensions')
    const opencodePlugins = path.join(tmp, 'opencode', 'plugins')

    const disabledBuiltIns = Object.fromEntries(BUILT_IN_HARNESSES.map((h) => [h.id, false]))
    const settings: AppSettings = {
      centralRoot,
      isCustomCentralRoot: true,
      onboardingCompleted: true,
      enabledHarnesses: {
        ...disabledBuiltIns,
        'test-antigravity': true,
        'test-claude': true,
        'test-gemini': true,
        'test-opencode': true
      },
      customHarnesses: [
        {
          id: 'test-antigravity',
          name: 'Test Antigravity',
          skillsPath: path.join(tmp, 'antigravity', 'skills'),
          pluginsPath: agyPlugins,
          pluginFormat: 'antigravity'
        },
        {
          id: 'test-claude',
          name: 'Test Claude Code',
          skillsPath: path.join(tmp, 'claude', 'skills'),
          pluginsPath: claudePlugins,
          pluginFormat: 'claude-code'
        },
        {
          id: 'test-gemini',
          name: 'Test Gemini CLI',
          skillsPath: path.join(tmp, 'gemini', 'skills'),
          pluginsPath: geminiPlugins,
          pluginFormat: 'gemini-cli'
        },
        {
          id: 'test-opencode',
          name: 'Test OpenCode',
          skillsPath: path.join(tmp, 'opencode', 'skills'),
          pluginsPath: opencodePlugins,
          pluginFormat: 'opencode'
        },
        {
          id: 'test-no-loader', name: 'Test without a plugin loader',
          skillsPath: path.join(tmp, 'no-loader', 'skills')
        }
      ]
    }

    const plan1 = await runPlanSync(settings)
    const pluginItems = plan1.items.filter((i) => i.kind === 'plugin' && i.assetId === 'super-helper')
    expect(pluginItems.find((i) => i.harnessId === 'test-antigravity')?.action).toBe('create')
    expect(pluginItems.find((i) => i.harnessId === 'test-claude')?.action).toBe('create')
    expect(pluginItems.find((i) => i.harnessId === 'test-gemini')?.action).toBe('create')

    expect(pluginItems.map((i) => i.action)).toEqual(['create', 'create', 'create'])
    expect((await runScan(settings)).plugins?.[0].harnessStates).toEqual(expect.arrayContaining([
      expect.objectContaining({
        harnessId: 'test-opencode', status: 'unsupported',
        reason: 'No supported OpenCode V2 server plugin entrypoint was found.'
      }),
      expect.objectContaining({
        harnessId: 'test-no-loader', status: 'unsupported', reason: 'Harness does not support plugins.'
      })
    ]))
    expect(plan1.items.filter(i => i.kind === 'skill')).toEqual([])

    const apply1 = await runApplySync(settings, plan1.planId)
    expect(apply1.errors).toEqual([])
    expect(apply1.warnings).toEqual([])
    expect(apply1.applied).toBe(3)
    const opencodeSkill = path.join(tmp, 'opencode', 'skills', 'review-skill')
    const noLoaderSkill = path.join(tmp, 'no-loader', 'skills', 'review-skill')
    for (const target of [opencodeSkill, noLoaderSkill]) await expect(fs.lstat(target)).rejects.toMatchObject({ code: 'ENOENT' })

    // Simulate the old fallback creating entries and recording their ownership.
    const source = await fs.realpath(path.join(centralPlugins[0].pluginPath, 'skills', 'review-skill'))
    const linkId = await seedOldBundledSkill(centralRoot, 'test-opencode', source, opencodeSkill)
    const copyId = await seedOldBundledSkill(centralRoot, 'test-no-loader', source, noLoaderSkill, true)
    const cleanup = await runPlanSync(settings)
    expect(cleanup.items.filter(i => i.action === 'remove').map(i => i.id).sort()).toEqual([linkId, copyId].sort())
    expect(await runApplySync(settings, cleanup.planId)).toMatchObject({ errors: [], warnings: [], applied: 2 })
    for (const target of [opencodeSkill, noLoaderSkill]) await expect(fs.lstat(target)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await fs.readFile(path.join(source, 'SKILL.md'), 'utf8')).toContain('Reviews code')
    expect((await openState(centralRoot)).entries).not.toHaveProperty(linkId)
    expect((await openState(centralRoot)).entries).not.toHaveProperty(copyId)

    // Verify Antigravity adapted output
    const agyRoot = path.join(agyPlugins, 'super-helper')
    const agyManifest = JSON.parse(await fs.readFile(path.join(agyRoot, 'plugin.json'), 'utf8'))
    expect(agyManifest).toEqual({
      name: 'super-helper',
      description: 'Cross-harness helper plugin',
      version: '1.2.3'
    })
    const agyMcp = JSON.parse(await fs.readFile(path.join(agyRoot, 'mcp_config.json'), 'utf8'))
    expect(agyMcp.mcpServers.docs.command).toBe('npx')
    const agyHooks = JSON.parse(await fs.readFile(path.join(agyRoot, 'hooks.json'), 'utf8'))
    expect(agyHooks.hooks.PreToolUse).toHaveLength(1)
    expect(await fs.readFile(path.join(agyRoot, 'rules', 'AGENTS.md'), 'utf8')).toContain(
      'Always check edge cases.'
    )
    expect(
      await fs.readFile(path.join(agyRoot, 'skills', 'review-skill', 'SKILL.md'), 'utf8')
    ).toContain('Reviews code')
    // Ensure it is a real copied directory, not a symlink
    expect((await fs.lstat(agyRoot)).isSymbolicLink()).toBe(false)

    // Verify Claude Code adapted output
    const claudeRoot = path.join(claudePlugins, 'super-helper')
    const claudeManifest = JSON.parse(
      await fs.readFile(path.join(claudeRoot, '.claude-plugin', 'plugin.json'), 'utf8')
    )
    expect(claudeManifest.name).toBe('super-helper')
    const claudeMcp = JSON.parse(await fs.readFile(path.join(claudeRoot, '.mcp.json'), 'utf8'))
    expect(claudeMcp.mcpServers.docs.command).toBe('npx')
    expect(
      await fs.readFile(path.join(claudeRoot, 'hooks', 'hooks.json'), 'utf8')
    ).toContain('PreToolUse')
    expect(await fs.readFile(path.join(claudeRoot, 'agents', 'triage.md'), 'utf8')).toContain(
      'Triage'
    )

    // Verify Gemini CLI adapted output
    const geminiRoot = path.join(geminiPlugins, 'super-helper')
    const geminiManifest = JSON.parse(
      await fs.readFile(path.join(geminiRoot, 'gemini-extension.json'), 'utf8')
    )
    expect(geminiManifest.name).toBe('super-helper')
    expect(geminiManifest.version).toBe('1.2.3')
    expect(geminiManifest.mcpServers.docs.command).toBe('npx')
    expect(await fs.readFile(path.join(geminiRoot, 'GEMINI.md'), 'utf8')).toContain(
      'Always check edge cases.'
    )
    expect(
      await fs.readFile(path.join(geminiRoot, 'skills', 'review-skill', 'SKILL.md'), 'utf8')
    ).toContain('Reviews code')

    // Re-planning should show all 3 as unchanged
    const plan2 = await runPlanSync(settings)
    expect(
      plan2.items.find((i) => i.harnessId === 'test-antigravity' && i.kind === 'plugin')?.action
    ).toBe('unchanged')
    expect(
      plan2.items.find((i) => i.harnessId === 'test-claude' && i.kind === 'plugin')?.action
    ).toBe('unchanged')
    expect(
      plan2.items.find((i) => i.harnessId === 'test-gemini' && i.kind === 'plugin')?.action
    ).toBe('unchanged')

    // Discovered external assets must skip managed plugin copies
    const scanAfterSync = await runScan(settings)
    const external = await discoverExternalAssets(scanAfterSync)
    expect(
      external.filter((a) => a.kind === 'plugin' && a.harnessId.startsWith('test-'))
    ).toEqual([])

    // Local modification in Claude Code should be detected as a conflict (never silently overwritten)
    await fs.writeFile(path.join(claudeRoot, 'local-note.txt'), 'my local edit', 'utf8')
    const planConflict = await runPlanSync(settings)
    const claudeConflict = planConflict.conflicts.find(
      (c) => c.harnessId === 'test-claude' && c.kind === 'plugin' && c.assetId === 'super-helper'
    )
    expect(claudeConflict).toBeDefined()

    // Resolving with backup-and-replace restores the managed copy and saves a backup
    const resolved = await runResolveConflict(settings, claudeConflict!.id, 'backup-and-replace')
    expect(resolved.ok).toBe(true)
    expect(resolved.backupPath).toBeTruthy()
    expect(await fs.readFile(path.join(resolved.backupPath!, 'local-note.txt'), 'utf8')).toBe(
      'my local edit'
    )

    // Disable centrally -> planned for removal & cleaned up across all 3 harnesses
    await setCentralPluginEnabled(centralRoot, 'super-helper', false)
    const planDisable = await runPlanSync(settings)
    const removals = planDisable.items.filter(
      (i) => i.kind === 'plugin' && i.assetId === 'super-helper' && i.action === 'remove'
    )
    expect(removals).toHaveLength(3)

    const applyDisable = await runApplySync(settings, planDisable.planId)
    expect(applyDisable.errors).toEqual([])
    expect(applyDisable.applied).toBe(3)

    for (const target of [agyRoot, claudeRoot, geminiRoot, opencodeSkill]) {
      const exists = await fs.lstat(target).then(() => true, () => false)
      expect(exists).toBe(false)
    }
  })

  it('installs only the OpenCode release files, migrates managed links, preserves manual registrations and cleans up on disable', async () => {
    const tmp = await makeTempDir()
    vi.spyOn(os, 'homedir').mockReturnValue(tmp)
    const centralRoot = path.join(tmp, 'central')
    await ensureCentralRoot(centralRoot)
    const name = 'mksglu-context-mode'
    const root = path.join(centralRoot, 'plugins', name)
    const release = path.join(root, 'plugins', 'claude-code')
    const server = path.join(release, 'opencode', 'plugin.js')
    await fs.mkdir(path.dirname(server), { recursive: true })
    await fs.mkdir(path.join(root, 'skills', 'ctx-doctor'), { recursive: true })
    await fs.writeFile(path.join(root, 'skills', 'ctx-doctor', 'SKILL.md'), '# Doctor')
    await fs.writeFile(path.join(root, 'package.json'), '{"name":"context-mode"}')
    const pkg = {
      name: 'context-mode', repository: { url: 'git+https://github.com/mksglu/context-mode.git' },
      exports: { './server': './opencode/plugin.js' }
    }
    await fs.writeFile(path.join(release, 'package.json'), JSON.stringify(pkg))
    const source = 'async function setup(ctx) {}\nvar bundled = { id: PLUGIN_ID, server, setup };\nexport { bundled as default, setup };'
    await fs.writeFile(server, source)
    await fs.mkdir(path.join(release, '.claude-plugin'))
    await fs.writeFile(path.join(release, 'gemini-extension.json'), '{}')
    const oc = path.join(tmp, 'opencode')
    const config = path.join(oc, 'opencode.jsonc')
    const pluginsPath = path.join(oc, 'plugins')
    const target = path.join(pluginsPath, name)
    const skillsPath = path.join(oc, 'skills')
    await fs.mkdir(oc)
    const settings: AppSettings = {
      centralRoot, isCustomCentralRoot: true, onboardingCompleted: true,
      enabledHarnesses: Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, h.id === 'cursor'])),
      customHarnesses: [{ id: 'test-opencode', name: 'OpenCode', skillsPath, pluginsPath,
        pluginFormat: 'opencode', mcpConfigPath: config, mcpFormat: 'opencode-mcp-json' }]
    }
    async function sync(action: string) {
      const plan = await runPlanSync(settings)
      expect(plan.items.find(i => i.harnessId === 'test-opencode' && i.assetId === name)?.action).toBe(action)
      expect((await runApplySync(settings, plan.planId)).errors).toEqual([])
    }
    const registered = '{ // preserve\n "plugins": ["context-mode@2.2.20"], }'
    await fs.writeFile(config, registered)
    await sync('unchanged')
    expect(await fs.readFile(config, 'utf8')).toBe(registered)
    await expect(fs.lstat(target)).rejects.toMatchObject({ code: 'ENOENT' })
    await fs.writeFile(config, '{"plugin":[]}')
    // Simulate an installation made by the previous adapter version.
    const old = await linkSkill(release, target)
    const state = await openState(centralRoot)
    state.entries[digest(['test-opencode', 'plugin', name, target])] = { managed: old.fingerprint }
    await state.save()
    await sync('update')
    expect((await fs.lstat(target)).isSymbolicLink()).toBe(false)
    expect(await fs.readFile(path.join(release, 'gemini-extension.json'), 'utf8')).toBe('{}')
    expect((await fs.readdir(target)).sort()).toEqual(['opencode', 'package.json'])
    expect(JSON.parse(await fs.readFile(path.join(target, 'package.json'), 'utf8')).exports['./server'])
      .toBe('./opencode/plugin.js')
    expect(await fs.readFile(path.join(target, 'opencode', 'plugin.js'), 'utf8')).toBe(source)
    expect(await fs.readFile(path.join(skillsPath, 'ctx-doctor', 'SKILL.md'), 'utf8')).toBe('# Doctor')
    await sync('unchanged')
    await setCentralPluginEnabled(centralRoot, name, false)
    await sync('remove')
    await expect(fs.lstat(target)).rejects.toMatchObject({ code: 'ENOENT' })
    await setCentralPluginEnabled(centralRoot, name, true)
    await sync('create')
    await fs.writeFile(server, '// ' + source.replaceAll('\n', ' '))
    const scan = await runScan(settings)
    expect(scan.plugins?.find(p => p.id === name)?.harnessStates?.some(h =>
      h.harnessId === 'test-opencode' && h.status === 'unsupported')).toBe(true)
  })

  it('links native OpenCode sources and removes only an owned legacy npm entry on reviewed sync', async () => {
    const tmp = await makeTempDir()
    vi.spyOn(os, 'homedir').mockReturnValue(tmp)
    const centralRoot = path.join(tmp, 'central')
    const repo = path.join(tmp, 'repo')
    async function write(relative: string, value: string) {
      const file = path.join(repo, relative)
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.writeFile(file, value)
    }
    for (const [directory, name] of [['owned', 'tool-installer'], ['manual', 'manual-installer']]) {
      await write(`${directory}/.claude-plugin/plugin.json`, '{"name":"claude-tool"}')
      await write(`${directory}/.codex-plugin/plugin.json`, '{"name":"codex-tool"}')
      await write(`${directory}/package.json`, JSON.stringify({
        name, main: './index.js', bin: './index.js', keywords: ['opencode'], dependencies: { '@opencode/plugin': '*' }
      }))
      await write(`${directory}/index.js`, '// export default Plugin.define({ id: "fake", setup() {} })\nexport const install = true')
      await write(`${directory}/src/plugins/opencode/plugin.js`, 'export default async function legacy() { return {} }')
    }
    await write('generic-code/package.json', '{"name":"generic-code","main":"index.js","keywords":["opencode"]}')
    await write('generic-code/index.js', 'export default function install() {}')
    await write('stub/package.json', '{"name":"stub","exports":{".":"./index.js"}}')
    await write('stub/index.js', 'import { Plugin } from "@opencode/plugin"; const other = Plugin.define({ id: "stub", setup() {} }); export default other.setup')
    await write('loose-code/index.js', 'export default function run() {}')
    await write('cursor-native/.cursor-plugin/plugin.json', '{"name":"cursor-native"}')
    await write('cursor-native/notes.txt', 'native bundle contents')
    await write('standalone/index.ts', `import { Plugin } from '@opencode/plugin/effect';
      import { Effect } from 'effect';
      export default Plugin.define({ id: 'standalone', effect: () => Effect.void })`)
    const pkg = '{"name":"not-a-registry-install","type":"module","exports":{"./server":"./src/server.js"}}'
    await write('native/package.json', pkg)
    await write('native/src/server.js', `import { Plugin as Server } from '@opencode/plugin';
      import { initialize } from './helper.js';
      export default Server.define({ id: 'native', async setup() { initialize() } })`)
    await write('native/src/helper.js', 'export function initialize() {}')
    await write('native/skills/shared/SKILL.md', '# Supported skill')
    await write('native/skills/new-native/SKILL.md', '# New native skill')
    await write('owned/skills/shared/SKILL.md', '# Unsupported skill')
    await write('owned/skills/stale/SKILL.md', '# Old adapter link')
    await write('owned/skills/standalone/SKILL.md', '# Bundled version')
    await write('owned/skills/independent-repo/SKILL.md', '# Bundled repo namesake')
    await write('loose-code/skills/independent-repo/SKILL.md', '# Independently enabled repo skill')
    await write('owned/skills/manual-link/SKILL.md', '# Manual link source')
    await write('owned/skills/manual-copy/SKILL.md', '# Manual copy')
    await write('owned/skills/edited/SKILL.md', '# Original bundle')
    await runGit(['init', '-b', 'main'], repo)
    await runGit(['config', 'user.email', 'test@example.com'], repo)
    await runGit(['config', 'user.name', 'Test User'], repo)
    await runGit(['add', '.'], repo)
    await runGit(['commit', '-m', 'Initial plugin fixtures'], repo)

    const cloned = await clonePluginRepo(centralRoot, repo, 'fixture')
    expect(cloned.plugins.map(({ pluginName, format, hasCodePlugin }) => [pluginName, format, hasCodePlugin])).toEqual([
      ['cursor-native', 'cursor', false],
      ['manual', 'claude-code', false], ['native', 'opencode', true],
      ['owned', 'claude-code', false], ['standalone', 'opencode', true]
    ])
    for (const plugin of cloned.plugins) {
      await setRepoPluginEnabled(centralRoot, cloned.slug, plugin.relativePath, plugin.pluginName, true)
    }

    const opencode = path.join(tmp, 'opencode')
    const config = path.join(opencode, 'opencode.jsonc')
    const pluginsPath = path.join(opencode, 'plugins')
    await fs.mkdir(opencode)
    await fs.writeFile(config, `{
      // model comment
      "model": "custom/model",
      "plugin": ["legacy-user-plugin", "tool-installer", /* keep note */ "manual-installer", ["configured", {}]],
      "plugins": ["tool-installer", {"package":"modern-user-plugin","options":{"on":true}}],
    }\n`)
    const legacyId = digest(['test-opencode', 'plugin', 'owned', config])
    const stateFile = path.join(centralRoot, '.adapter-state.json')
    await fs.writeFile(stateFile, JSON.stringify({ version: 1, entries: { [legacyId]: { managed: 'opencode-pkg:tool-installer' } } }))
    const settings: AppSettings = {
      centralRoot, isCustomCentralRoot: true, onboardingCompleted: true,
      enabledHarnesses: Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, h.id === 'cursor'])),
      customHarnesses: [
        { id: 'test-opencode', name: 'Test OpenCode', skillsPath: path.join(opencode, 'skills'),
          pluginsPath, pluginFormat: 'opencode', mcpConfigPath: config, mcpFormat: 'opencode-mcp-json' }
      ]
    }
    const skillsPath = path.join(opencode, 'skills')
    const ownedSkills = await fs.realpath(path.join(cloned.repoPath, 'owned', 'skills'))
    const nativeSkills = await fs.realpath(path.join(cloned.repoPath, 'native', 'skills'))
    await seedOldBundledSkill(centralRoot, 'test-opencode', path.join(nativeSkills, 'shared'), path.join(skillsPath, 'shared'))
    const staleId = await seedOldBundledSkill(centralRoot, 'test-opencode', path.join(ownedSkills, 'stale'), path.join(skillsPath, 'stale'))
    await seedOldBundledSkill(centralRoot, 'test-opencode', path.join(ownedSkills, 'edited'), path.join(skillsPath, 'edited'), true)
    await fs.writeFile(path.join(skillsPath, 'edited', 'SKILL.md'), '# Local edit')
    await linkSkill(path.join(ownedSkills, 'manual-link'), path.join(skillsPath, 'manual-link'))
    await linkSkill(path.join(ownedSkills, 'manual-copy'), path.join(skillsPath, 'manual-copy'), undefined, true)
    const standaloneSource = path.join(centralRoot, 'skills', 'standalone')
    await fs.mkdir(standaloneSource, { recursive: true })
    await fs.writeFile(path.join(standaloneSource, 'SKILL.md'), '# Independently enabled skill')
    await seedOldBundledSkill(centralRoot, 'test-opencode', standaloneSource, path.join(skillsPath, 'standalone'))
    const repoSkill = path.join(centralRoot, 'skills', 'independent-repo')
    await linkSkill(path.join(cloned.repoPath, 'loose-code', 'skills', 'independent-repo'), repoSkill)
    await seedOldBundledSkill(centralRoot, 'test-opencode', repoSkill, path.join(skillsPath, 'independent-repo'))
    const conflictingPlugin = path.join(pluginsPath, 'native')
    await fs.mkdir(conflictingPlugin, { recursive: true })
    const conflict = await runPlanSync(settings)
    expect(conflict.conflicts.some(i => i.targetPath === conflictingPlugin)).toBe(true)
    expect(conflict.items.some(i => i.harnessId === 'test-opencode' && i.assetId === 'new-native')).toBe(false)
    await fs.rmdir(conflictingPlugin)
    const plan = await runPlanSync(settings)
    expect(plan.items.filter(i => i.kind === 'plugin' && i.harnessId === 'test-opencode')
      .map(i => [i.assetId, i.action]).sort()).toEqual([
      ['native', 'create'], ['owned', 'remove'], ['standalone', 'create']
    ])
    expect(plan.items.filter(i => i.kind === 'plugin' && i.harnessId === 'cursor').map(i => [i.assetId, i.action])).toEqual([
      ['cursor-native', 'create']
    ])
    expect(plan.items.filter(i => i.kind === 'skill' && i.action === 'remove').map(i => i.id)).toEqual([staleId])
    expect(plan.items.find(i => i.harnessId === 'test-opencode' && i.assetId === 'new-native')?.action).toBe('create')
    expect(parseJsonc(await fs.readFile(config, 'utf8')).plugin).toContain('tool-installer')
    expect((await runApplySync(settings, plan.planId)).errors).toEqual([])

    const cursorPlugin = path.join(tmp, '.cursor', 'plugins', 'local', 'cursor-native')
    expect((await fs.lstat(cursorPlugin)).isDirectory()).toBe(true)
    expect(await fs.readFile(path.join(cursorPlugin, '.cursor-plugin', 'plugin.json'), 'utf8')).toBe('{"name":"cursor-native"}')
    expect(await fs.readFile(path.join(cursorPlugin, 'notes.txt'), 'utf8')).toBe('native bundle contents')

    const raw = await fs.readFile(config, 'utf8')
    expect(raw).toContain('// model comment')
    expect(raw).toContain('/* keep note */')
    expect(parseJsonc(raw)).toEqual({ model: 'custom/model',
      plugin: ['legacy-user-plugin', 'manual-installer', ['configured', {}]],
      plugins: ['tool-installer', { package: 'modern-user-plugin', options: { on: true } }]
    })
    expect(JSON.parse(await fs.readFile(stateFile, 'utf8')).entries[legacyId]).toBeUndefined()
    expect((await fs.readdir(pluginsPath)).sort()).toEqual(['native', 'standalone'])
    expect((await fs.lstat(path.join(pluginsPath, 'native'))).isSymbolicLink()).toBe(true)
    expect(await fs.realpath(path.join(pluginsPath, 'native'))).toBe(await fs.realpath(path.join(cloned.repoPath, 'native')))
    expect(await fs.readFile(path.join(pluginsPath, 'native', 'package.json'), 'utf8')).toBe(pkg)
    expect(await fs.readFile(path.join(pluginsPath, 'native', 'src', 'helper.js'), 'utf8')).toContain('initialize')
    await expect(fs.lstat(path.join(skillsPath, 'stale'))).rejects.toMatchObject({ code: 'ENOENT' })
    for (const [name, content] of [
      ['shared', '# Supported skill'], ['new-native', '# New native skill'],
      ['standalone', '# Independently enabled skill'], ['independent-repo', '# Independently enabled repo skill'],
      ['manual-link', '# Manual link source'], ['manual-copy', '# Manual copy'], ['edited', '# Local edit']
    ]) {
      expect(await fs.readFile(path.join(skillsPath, name, 'SKILL.md'), 'utf8')).toBe(content)
    }
    expect((await runPlanSync(settings)).items.find(i => i.assetId === 'native' && i.harnessId === 'test-opencode')?.action).toBe('unchanged')

    await setCentralPluginEnabled(centralRoot, 'native', false)
    const disable = await runPlanSync(settings)
    expect(disable.items.find(i => i.assetId === 'native' && i.harnessId === 'test-opencode')?.action).toBe('remove')
    expect((await runApplySync(settings, disable.planId)).errors).toEqual([])
    expect(await fs.readdir(pluginsPath)).toEqual(['standalone'])
    await expect(fs.lstat(path.join(skillsPath, 'shared'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await fs.readFile(config, 'utf8')).toBe(raw)

    const ambiguous = '{"plugin":["tool-installer", "tool-installer"]}'
    await fs.writeFile(config, ambiguous)
    const state = JSON.parse(await fs.readFile(stateFile, 'utf8'))
    state.entries[legacyId] = { managed: 'opencode-pkg:tool-installer' }
    await fs.writeFile(stateFile, JSON.stringify(state))
    const ambiguousPlan = await runPlanSync(settings)
    expect(ambiguousPlan.items.find(i => i.id === legacyId)).toMatchObject({
      action: 'skip', reason: 'Cannot determine which "tool-installer" entry the adapter added.'
    })
    expect(await runApplySync(settings, ambiguousPlan.planId)).toMatchObject({
      errors: [], warnings: [
        expect.stringContaining('Cannot determine which'),
        'Test OpenCode — edited — Keeping an unmanaged or locally modified skill.'
      ]
    })
    expect(await fs.readFile(config, 'utf8')).toBe(ambiguous)

    // A package file read during an incomplete write is not proof of incompatibility.
    await fs.writeFile(path.join(cloned.repoPath, 'owned', 'package.json'), '{')
    await seedOldBundledSkill(centralRoot, 'test-opencode', path.join(ownedSkills, 'stale'), path.join(skillsPath, 'stale'))
    const failedInspection = await runPlanSync(settings)
    expect(failedInspection.items.find(i => i.harnessId === 'test-opencode' && i.assetId === 'owned')?.reason)
      .toBe('Cannot safely inspect the OpenCode plugin or its target.')
    expect(failedInspection.items.some(i => i.id === staleId && i.action === 'remove')).toBe(false)
    expect((await runApplySync(settings, failedInspection.planId)).errors).toEqual([])
    expect((await fs.lstat(path.join(skillsPath, 'stale'))).isSymbolicLink()).toBe(true)
  })

  it('resolves built-in OpenCode paths from an absolute override, then XDG, then the user config directory', async () => {
    const home = await makeTempDir()
    const override = path.join(home, 'override')
    const xdg = path.join(home, 'xdg')
    const resolvePaths = BUILT_IN_HARNESSES.find(h => h.id === 'opencode')!.resolvePaths

    vi.stubEnv('OPENCODE_CONFIG_DIR', override)
    vi.stubEnv('XDG_CONFIG_HOME', xdg)
    expect(resolvePaths(home, process.platform)).toMatchObject({
      detectDirs: [override], pluginsPath: path.join(override, 'plugins'),
      mcpConfigCandidates: [path.join(override, 'opencode.jsonc'), path.join(override, 'opencode.json')]
    })

    vi.stubEnv('OPENCODE_CONFIG_DIR', 'relative-override')
    expect(resolvePaths(home, process.platform).pluginsPath).toBe(path.join(xdg, 'opencode', 'plugins'))

    vi.stubEnv('OPENCODE_CONFIG_DIR', undefined)
    vi.stubEnv('XDG_CONFIG_HOME', 'relative-xdg')
    expect(resolvePaths(home, process.platform).pluginsPath).toBe(path.join(home, '.config', 'opencode', 'plugins'))
  })
})
