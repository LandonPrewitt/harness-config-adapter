import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { BUILT_IN_HARNESSES, runApplySync, runPlanSync, runScan } from '../src/core'
import { ensureCentralRoot } from '../src/main/sources/localAssets'
import { setCentralPluginEnabled } from '../src/main/sources/pluginsStore'

it('syncs the release and host-specific Context Mode registrations across enabled harnesses', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'context mode-'))
  vi.spyOn(os, 'homedir').mockReturnValue(home)
  vi.stubEnv('APPDATA', home)
  try {
    const centralRoot = path.join(home, 'central')
    await ensureCentralRoot(centralRoot)
    const name = 'mksglu-context-mode'
    const root = path.join(centralRoot, 'plugins', name)
    const bundle = path.join(root, 'plugins', 'claude-code')
    const put = async (relative: string, content: string) => {
      const file = path.join(bundle, relative)
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.writeFile(file, content)
    }
    await put('package.json', JSON.stringify({
      name: 'context-mode', repository: { url: 'git+https://github.com/mksglu/context-mode.git' },
      exports: { './server': './opencode/plugin.js' }
    }))
    await put('opencode/plugin.js', 'export default {}')
    await put('server.mjs', '// bundled server')
    await put('hook.mjs', '// bundled hook')
    for (const manifest of ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'gemini-extension.json']) {
      await put(manifest, '{"name":"context-mode","version":"2.2.21"}')
    }
    await put('hooks/claude-code.json', '{}')
    await put('codex/skills/test/SKILL.md', 'Codex')
    await put('skills/test/SKILL.md', 'Common')
    await put('pi/index.js', '// unrelated')
    for (const agent of ['vscode', 'kiro']) {
      await put('hooks/' + agent + '.json', JSON.stringify({ hooks: [{ command: 'node hook.mjs --agent ' + agent }] }))
    }
    await fs.mkdir(path.join(root, 'hooks'))
    await fs.writeFile(path.join(root, 'hooks', 'hooks.json'), '{"command":"node plugins/claude-code/hook.mjs"}')
    const hosts = ['claude-code', 'codex-cli', 'gemini-cli', 'vscode-copilot', 'kiro', 'pi']
    const settings = {
      centralRoot, isCustomCentralRoot: true, onboardingCompleted: true, customHarnesses: [],
      enabledHarnesses: Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, hosts.includes(h.id)]))
    }
    const harnesses = (await runScan(settings)).harnesses.filter(h => h.enabled)
    const vscode = harnesses.find(h => h.id === 'vscode-copilot')!.mcpConfigPath!
    await fs.mkdir(path.dirname(vscode), { recursive: true })
    await fs.writeFile(vscode, '{ // keep\n "servers":{"other":{"command":"keep"}}}')
    async function sync(action: string) {
      const plan = await runPlanSync(settings)
      const rows = plan.items.filter(i => i.kind === 'plugin' && i.assetId === name)
      expect(rows.map(i => [i.harnessId, i.action]).sort()).toEqual(hosts.map(id => [id, action]).sort())
      expect((await runApplySync(settings, plan.planId)).errors).toEqual([])
    }
    await sync('create')
    for (const h of harnesses.filter(h => h.pluginsPath)) {
      const dir = path.join(h.pluginsPath!, name)
      const specific = {
        'claude-code': ['.claude-plugin', 'hooks', 'skills'],
        'codex-cli': ['.codex-plugin', 'codex'],
        'gemini-cli': ['gemini-extension.json', 'hooks', 'skills']
      }[h.id]!
      expect((await fs.readdir(dir)).sort()).toEqual([...specific, 'server.mjs', 'hook.mjs', 'package.json'].sort())
      if (h.id !== 'codex-cli') expect(await fs.readdir(path.join(dir, 'hooks')))
        .toEqual([h.id === 'claude-code' ? 'claude-code.json' : 'hooks.json'])
      expect(await fs.readFile(path.join(h.pluginsPath!, name, 'server.mjs'), 'utf8')).toBe('// bundled server')
    }
    const gemini = harnesses.find(h => h.id === 'gemini-cli')!
    expect(await fs.readFile(path.join(gemini.pluginsPath!, name, 'hooks/hooks.json'), 'utf8'))
      .toContain('node hook.mjs')
    const pi = path.join(home, '.pi', 'agent', 'settings.json')
    expect(JSON.parse(await fs.readFile(pi, 'utf8')).packages).toContain('npm:context-mode')
    const hook = path.join(home, '.copilot', 'hooks', 'context-mode-vscode.json')
    expect(await fs.readFile(hook, 'utf8')).toContain('hook.mjs')
    expect(await fs.readFile(vscode, 'utf8')).toContain('server.mjs')
    await sync('unchanged')
    const mcps = path.join(centralRoot, 'mcps.json')
    const listed = await fs.readFile(mcps, 'utf8').catch(() => undefined)
    const viaMcpList = async (enabled: boolean) => {
      await fs.writeFile(mcps, JSON.stringify({ version: 1, servers: {
        'context-mode': { transport: 'stdio', command: 'node', args: ['server.mjs'], enabled }
      } }))
      return (await runPlanSync(settings)).items.find(i => i.kind === 'plugin' && i.harnessId === 'vscode-copilot')
    }
    expect(await viaMcpList(true)).toMatchObject({ action: 'unchanged', reason: expect.stringContaining('already set up') })
    expect(await viaMcpList(false)).toMatchObject({ action: 'skip', reason: expect.stringContaining('turned off') })
    if (listed === undefined) await fs.rm(mcps)
    else await fs.writeFile(mcps, listed)
    const installed = await fs.readFile(hook, 'utf8')
    await fs.writeFile(hook, 'manual')
    const modified = await runPlanSync(settings)
    expect(modified.items.find(i => i.kind === 'plugin' && i.harnessId === 'vscode-copilot')?.action).toBe('skip')
    await runApplySync(settings, modified.planId)
    expect(await fs.readFile(hook, 'utf8')).toBe('manual')
    await fs.writeFile(hook, installed)
    await setCentralPluginEnabled(centralRoot, name, false)
    await sync('remove')
    expect(await fs.readFile(vscode, 'utf8')).toContain('// keep')
    expect(await fs.readFile(vscode, 'utf8')).not.toContain('context-mode')
    await expect(fs.stat(hook)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(JSON.parse(await fs.readFile(pi, 'utf8')).packages).toEqual([])
  } finally {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await fs.rm(home, { recursive: true, force: true, maxRetries: 3 })
  }
}, 30000)
