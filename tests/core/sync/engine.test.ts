import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parse } from 'smol-toml'
import { BUILT_IN_HARNESSES, runScan, runPlanSync, runApplySync, runResolveConflict } from '../../../src/core'
import type { AppSettings } from '../../../src/shared/ipc'
import { setSkillEnabled } from '../../../src/main/sources/localAssets'
import { createInstruction, setInstructionEnabled } from '../../../src/main/sources/instructionsStore'

let home: string, root: string, claude: string, codex: string, settings: AppSettings
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'adapter-test-'))
  vi.spyOn(os, 'homedir').mockReturnValue(home)
  vi.stubEnv('APPDATA', path.join(home, 'roaming'))
  root = path.join(home, 'central')
  claude = path.join(home, '.claude.json')
  codex = path.join(home, '.codex', 'config.toml')
  settings = {
    centralRoot: root, isCustomCentralRoot: true, onboardingCompleted: true,
    enabledHarnesses: Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, h.id === 'claude-code'])),
    customHarnesses: []
  }
  await fs.mkdir(path.join(root, 'skills'), { recursive: true })
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await fs.rm(home, { recursive: true, force: true })
})

const read = (file: string) => fs.readFile(file, 'utf8')
const json = async (file: string) => JSON.parse(await read(file))
const registry = (servers: Record<string, unknown>) =>
  fs.writeFile(path.join(root, 'mcps.json'), JSON.stringify({ version: 1, servers }))
const server = (command: string) => ({ command, transport: 'stdio', enabled: true })
const sync = async () => runApplySync(settings, (await runPlanSync(settings)).planId)

it('keeps only expected incompatibilities out of sync preview and apply', async () => {
  settings.enabledHarnesses['claude-code'] = false
  settings.customHarnesses = [
    {
      id: 'test-opencode', name: 'Test OpenCode', skillsPath: path.join(home, 'opencode', 'skills'),
      pluginsPath: path.join(home, 'opencode', 'plugins'), pluginFormat: 'opencode',
      mcpConfigPath: path.join(home, 'opencode', 'opencode.json'), mcpFormat: 'opencode-mcp-json'
    },
    { id: 'no-loader', name: 'No Loader', skillsPath: path.join(home, 'no-loader', 'skills') }
  ]
  const plugin = path.join(root, 'plugins', 'caveman')
  await fs.mkdir(plugin, { recursive: true })
  await fs.writeFile(path.join(plugin, 'plugin.json'), '{"name":"Caveman"}')
  const sse = { transport: 'sse', url: 'https://example.test/events' }
  await registry({ events: sse })

  const plan = await runPlanSync(settings)
  expect(plan.items).toEqual([])
  expect(plan.summary).toEqual({ toCreate: 0, toUpdate: 0, unchanged: 0, conflicts: 0 })
  expect(await runApplySync(settings, plan.planId)).toMatchObject({
    applied: 0, unchanged: 0, conflicts: [], errors: [], warnings: []
  })
  const scan = await runScan(settings)
  expect(scan.plugins?.find(p => p.id === 'caveman')?.harnessStates).toMatchObject([
    { harnessId: 'test-opencode', status: 'unsupported', reason: 'No supported OpenCode V2 server plugin entrypoint was found.' },
    { harnessId: 'no-loader', status: 'unsupported', reason: 'Harness does not support plugins.' }
  ])
  expect(scan.mcpCompatibility).toMatchObject([
    { harnessId: 'test-opencode', assetId: 'events', status: 'unsupported', reason: 'Unsupported MCP transport for opencode-mcp-json' }
  ])

  const skill = path.join(root, 'skills', 'local', 'SKILL.md')
  const local = path.join(home, 'no-loader', 'skills', 'local', 'SKILL.md')
  await fs.mkdir(path.dirname(local), { recursive: true })
  await fs.mkdir(path.dirname(skill), { recursive: true })
  await fs.writeFile(local, 'local')
  await fs.writeFile(skill, 'central')
  await registry({ events: sse, invalid: { transport: 'sse' } })
  const mixed = await runPlanSync(settings)
  expect(mixed.items).toHaveLength(3)
  expect(mixed.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ action: 'skip', assetId: 'invalid', reason: 'Invalid MCP URL' }),
    expect.objectContaining({ action: 'conflict', assetId: 'local' }),
    expect.objectContaining({ action: 'create', assetId: 'local' })
  ]))
  expect(await runApplySync(settings, mixed.planId)).toMatchObject({
    applied: 1, conflicts: [{ assetId: 'local' }], errors: [],
    warnings: ['Test OpenCode — invalid — Invalid MCP URL']
  })
})

it('unlinks only disabled managed skills and restores them on re-enable', async () => {
  const source = path.join(root, 'skills', 'example')
  const target = path.join(home, '.claude', 'skills', 'example')
  await fs.mkdir(source)
  await fs.writeFile(path.join(source, 'SKILL.md'), 'original')
  expect((await sync()).applied).toBe(1)
  await setSkillEnabled(root, 'example', false)
  const preview = await runPlanSync(settings)
  expect(preview.items).toMatchObject([{ action: 'remove', assetId: 'example' }])
  expect(await runApplySync(settings, preview.planId)).toMatchObject({ applied: 1, errors: [] })
  await expect(fs.lstat(target)).rejects.toMatchObject({ code: 'ENOENT' })
  await setSkillEnabled(root, 'example', true)
  expect((await sync()).applied).toBe(1)
  expect(await read(path.join(target, 'SKILL.md'))).toBe('original')
  await setSkillEnabled(root, 'example', false)
  await fs.unlink(target)
  await fs.mkdir(target)
  expect((await sync()).applied).toBe(0)
  expect((await fs.lstat(target)).isDirectory()).toBe(true)
})

it('cleans up repo links only with explicit intent and leaves the checkout intact', async () => {
  const source = path.join(root, 'skills', 'repo')
  const repo = path.join(root, '.sources', 'example')
  await fs.mkdir(repo, { recursive: true })
  await fs.writeFile(path.join(repo, 'SKILL.md'), '# Repo skill\n')
  await fs.symlink(repo, source, process.platform === 'win32' ? 'junction' : 'dir')
  expect((await sync()).applied).toBe(1)
  await setSkillEnabled(root, 'repo', false)
  expect(await sync()).toMatchObject({ applied: 1, errors: [] })
  expect((await fs.stat(repo)).isDirectory()).toBe(true)
  await expect(fs.lstat(path.join(home, '.claude', 'skills', 'repo'))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('merges sorted modules, preserves personal text and restores original bytes on disable', async () => {
  const target = path.join(home, '.claude', 'CLAUDE.md')
  await fs.mkdir(path.dirname(target))
  const personal = '\uFEFF# Mine\r\nKeep this'
  await fs.writeFile(target, personal)
  await createInstruction(root, { name: 'z', content: 'Last' })
  await createInstruction(root, { name: 'a', content: 'First' })
  expect(await sync()).toMatchObject({ applied: 1, errors: [] })
  const combined = await read(target)
  expect(combined).toContain(personal + '\r\n<!-- BEGIN:')
  expect(combined).toContain('First\r\nLast')
  expect((await sync()).unchanged).toBe(1)
  await setInstructionEnabled(root, 'a.md', false)
  expect((await sync()).applied).toBe(1)
  expect(await read(target)).not.toContain('First')
  await setInstructionEnabled(root, 'z.md', false)
  expect((await sync()).applied).toBe(1)
  expect(await read(target)).toBe(personal)
})

it('protects local edits and backs up a valid block before explicit replacement', async () => {
  const target = path.join(home, '.claude', 'CLAUDE.md')
  await createInstruction(root, { name: 'a', content: 'Initial' })
  await sync()
  const local = (await read(target)).replace('Initial', 'Local') + '\nPersonal note'
  await fs.writeFile(target, local)
  const [conflict] = (await sync()).conflicts
  expect(conflict.kind).toBe('instruction')
  expect(await read(target)).toBe(local)
  const resolved = await runResolveConflict(settings, conflict.id, 'backup-and-replace')
  expect(await read(resolved.backupPath!)).toBe(local)
  expect(await read(target)).toBe(local.replace('Local', 'Initial'))
  await fs.writeFile(target, local + '\n' + local)
  const [duplicate] = (await sync()).conflicts
  await expect(runResolveConflict(settings, duplicate.id, 'backup-and-replace')).rejects.toThrow(/markers/)
  expect(await read(target)).toBe(local + '\n' + local)
})

it('rejects stale module previews and skips invalid input without erasing current instructions', async () => {
  await createInstruction(root, { name: 'a', content: 'Initial' })
  const preview = await runPlanSync(settings)
  const module = path.join(root, 'instructions', 'a.md')
  await fs.writeFile(module, 'Changed')
  expect((await runApplySync(settings, preview.planId)).errors).toHaveLength(1)
  await sync()
  await fs.writeFile(module, Buffer.from([0xff]))
  expect((await runPlanSync(settings)).items[0].action).toBe('skip')
  expect(await read(path.join(home, '.claude', 'CLAUDE.md'))).toContain('Changed')
})

it('writes one block per shared custom destination and skips disabled harnesses', async () => {
  settings.enabledHarnesses['claude-code'] = false
  const instructionsPath = path.join(home, 'shared.md')
  settings.customHarnesses = ['a', 'b'].map(id => ({
    id, name: id, skillsPath: path.join(home, id), instructionsPath
  }))
  await createInstruction(root, { name: 'a', content: 'Shared' })
  expect(await sync()).toMatchObject({ applied: 1, errors: [] })
  expect(await read(instructionsPath)).toContain('Shared')
  await expect(fs.stat(path.join(home, '.claude', 'CLAUDE.md'))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('treats an existing junction to the entire skills directory as shared', async () => {
  const skills = path.join(root, 'skills')
  await fs.mkdir(path.join(skills, 'example'))
  await fs.writeFile(path.join(skills, 'example', 'SKILL.md'), '# Example\n')
  await fs.mkdir(path.join(home, '.claude'))
  await fs.symlink(skills, path.join(home, '.claude', 'skills'),
    process.platform === 'win32' ? 'junction' : 'dir')
  expect(await sync()).toMatchObject({ applied: 0, unchanged: 1, conflicts: [] })
})

it('refuses invalid ownership data without touching the harness', async () => {
  await registry({ demo: server('new') })
  await fs.writeFile(path.join(root, '.adapter-state.json'), '{"version":1,"entries":{"bad":{}}}')
  await expect(runPlanSync(settings)).rejects.toThrow(/adapter state/)
  await expect(fs.stat(claude)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('rejects a preview after a harness is disabled', async () => {
  await registry({ demo: server('new') })
  const plan = await runPlanSync(settings)
  settings.enabledHarnesses['claude-code'] = false
  await expect(runApplySync(settings, plan.planId)).rejects.toThrow(/settings changed/)
  await expect(fs.stat(claude)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('syncs Claude and Codex, preserving user settings and leaving the second run untouched', async () => {
  settings.enabledHarnesses['codex-cli'] = true
  await fs.mkdir(path.dirname(codex))
  await fs.writeFile(codex, '# keep this\nmodel = "local"\n')
  await fs.writeFile(claude, '{"other":123}')
  await fs.mkdir(path.join(root, 'skills', 'example'))
  await fs.writeFile(path.join(root, 'skills', 'example', 'SKILL.md'), '# Example\n')
  await registry({ demo: { ...server('tool'), env: { TOKEN: 'private' } } })
  expect(await sync()).toMatchObject({ applied: 4, errors: [] })
  expect((await json(claude)).other).toBe(123)
  expect(await read(codex)).toContain('# keep this')
  expect(parse(await read(codex))).toMatchObject({ model: 'local', mcp_servers: { demo: { command: 'tool' } } })
  const state = path.join(root, '.adapter-state.json')
  expect(await read(state)).not.toContain('private')
  const files = [state, claude, codex]
  const before = await Promise.all(files.map(read))
  expect(await sync()).toMatchObject({ applied: 0, unchanged: 4, conflicts: [], errors: [] })
  expect(await Promise.all(files.map(read))).toEqual(before)
  const scan = await runScan(settings)
  expect(scan.harnesses.find(h => h.id === 'codex-cli')).toMatchObject({
    detected: true, existingMcpCount: 1, syncedSkillCount: 1
  })
})

it('preserves edits made after preview and applies independent updates in the same file', async () => {
  await registry({ a: server('old'), b: server('old') })
  expect((await sync()).applied).toBe(2)
  await registry({ a: server('new'), b: server('new') })
  const plan = await runPlanSync(settings)
  const data = await json(claude)
  data.mcpServers.a.command = 'local'
  await fs.writeFile(claude, JSON.stringify(data))
  const result = await runApplySync(settings, plan.planId)
  expect(result.applied).toBe(1)
  expect(result.conflicts.map(c => c.assetId)).toEqual(['a'])
  expect((await json(claude)).mcpServers).toMatchObject({ a: { command: 'local' }, b: { command: 'new' } })
  expect((await sync()).conflicts).toHaveLength(1)
  await runResolveConflict(settings, result.conflicts[0].id, 'ignore')
  expect((await runScan(settings)).conflicts).toEqual([])
  expect((await json(claude)).mcpServers.a.command).toBe('local')
})

it.each(['adopt', 'backup-and-replace'] as const)('resolves MCP conflicts with %s and a backup', async action => {
  await registry({ demo: server('central') })
  await fs.writeFile(claude, '{"mcpServers":{"demo":{"command":"local"}}}')
  const [conflict] = (await runScan(settings)).conflicts
  const { backupPath } = await runResolveConflict(settings, conflict.id, action)
  expect(await read(backupPath!)).toContain(action === 'adopt' ? 'central' : 'local')
  expect((await json(claude)).mcpServers.demo.command).toBe(action === 'adopt' ? 'local' : 'central')
  expect((await runScan(settings)).conflicts).toEqual([])
})

it('does not write stale plans or accept stale conflict decisions', async () => {
  await registry({ a: server('one') })
  const { planId } = await runPlanSync(settings)
  await registry({ a: server('two') })
  expect((await runApplySync(settings, planId)).errors).toHaveLength(1)
  await expect(runApplySync(settings, planId)).rejects.toThrow()
  await fs.writeFile(claude, '{"mcpServers":{"a":{"command":"local"}}}')
  const [conflict] = (await runScan(settings)).conflicts
  await fs.writeFile(claude, '{"mcpServers":{"a":{"command":"changed"}}}')
  await expect(runResolveConflict(settings, conflict.id, 'backup-and-replace')).rejects.toThrow()
  expect(await read(claude)).toContain('changed')
})

it('removes only managed disabled entries and leaves invalid configs intact', async () => {
  await registry({ demo: server('tool') })
  await sync()
  await registry({ demo: { ...server('tool'), enabled: false } })
  expect((await sync()).applied).toBe(1)
  expect((await json(claude)).mcpServers?.demo).toBeUndefined()
  await registry({ demo: server('tool') })
  await fs.writeFile(claude, '{broken')
  expect((await runPlanSync(settings)).items[0].action).toBe('skip')
  expect(await read(claude)).toBe('{broken')
})

it('handles a custom harness and a local file appearing after preview', async () => {
  settings.enabledHarnesses['claude-code'] = false
  const skillsPath = path.join(home, 'custom')
  settings.customHarnesses.push({ id: 'custom', name: 'Custom', skillsPath })
  await fs.writeFile(path.join(root, 'skills', 'guide.md'), 'central')
  const plan = await runPlanSync(settings)
  await fs.mkdir(skillsPath)
  const target = path.join(skillsPath, 'guide.md')
  await fs.writeFile(target, 'local')
  const result = await runApplySync(settings, plan.planId)
  expect(result.applied).toBe(0)
  const resolved = await runResolveConflict(settings, result.conflicts[0].id, 'backup-and-replace')
  expect(await read(resolved.backupPath!)).toBe('local')
  expect(await read(target)).toBe('central')
  expect((await sync()).unchanged).toBe(1)
})
