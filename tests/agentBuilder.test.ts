import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BUILT_IN_HARNESSES, runApplySync, runPlanSync, runResolveConflict, runScan } from '../src/core'
import { createAgent, listAgents, saveAgent, setAgentEnabled } from '../src/main/sources/agentsStore'
import { createInstruction, saveInstruction, setInstructionEnabled } from '../src/main/sources/instructionsStore'
import { ensureCentralRoot, saveCanonicalMcp } from '../src/main/sources/localAssets'
import {
  compileAgentForHarness,
  parseAgentDocument,
  serializeAgentDocument,
  toEditableAgentDefinition,
  type AgentCompileContext,
  type AgentDefinition
} from '../src/shared/agentBuilder'
import type { AppSettings } from '../src/shared/ipc'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hca-agent-builder-test-')))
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

describe('agentBuilder canonical format and per-harness compilation', () => {
  it('round-trips canonical builder frontmatter and preserves unknown frontmatter keys', () => {
    const def: AgentDefinition = {
      name: 'security-reviewer',
      description: 'Audits diffs for auth flaws',
      body: '# Security Reviewer\n\nCheck every auth boundary.',
      builder: {
        role: 'subagent',
        model: 'sonnet',
        permissionPreset: 'read-only',
        scopeToAssigned: true,
        mcps: ['github', 'semgrep'],
        skills: ['ponytail-review'],
        plugins: ['context-mode'],
        instructions: ['security-checklist.md']
      },
      extraFrontmatter: {
        customFlag: 'keep-me'
      }
    }

    const serialized = serializeAgentDocument(def)
    const parsed = parseAgentDocument(serialized, 'security-reviewer.md')
    expect(parsed.name).toBe('security-reviewer')
    expect(parsed.description).toBe('Audits diffs for auth flaws')
    expect(parsed.body.trim()).toBe('# Security Reviewer\n\nCheck every auth boundary.')
    expect(parsed.builder).toEqual(def.builder)
    expect(parsed.extraFrontmatter).toEqual({ customFlag: 'keep-me' })
  })

  it('infers sensible builder defaults when opening a plain hand-written agent file', () => {
    const raw = [
      '---',
      'name: explorer',
      'description: Fast read-only codebase explorer',
      'mode: primary',
      'model: haiku',
      'readonly: true',
      'skills:',
      '  - code-map',
      'mcpServers:',
      '  - github',
      '---',
      '',
      '# Explorer',
      'Search without editing.'
    ].join('\n')

    const editable = toEditableAgentDefinition(raw, 'explorer.md')
    expect(editable.hadBuilderConfig).toBe(false)
    expect(editable.builder.role).toBe('primary')
    expect(editable.builder.model).toBe('haiku')
    expect(editable.builder.permissionPreset).toBe('read-only')
    expect(editable.builder.skills).toEqual(['code-map'])
    expect(editable.builder.mcps).toEqual(['github'])
  })

  it('compiles harness-specific formats including agent-only instructions and Claude inline MCPs', () => {
    const def: AgentDefinition = {
      name: 'security-reviewer',
      description: 'Audits diffs for auth flaws',
      body: '# Security Reviewer\n\nAudit carefully.',
      builder: {
        role: 'subagent',
        model: 'sonnet',
        permissionPreset: 'read-only',
        scopeToAssigned: true,
        mcps: ['github', 'semgrep'],
        skills: ['ponytail-review', 'owasp-audit'],
        plugins: ['context-mode'],
        instructions: ['security-checklist.md']
      }
    }

    const ctx: AgentCompileContext = {
      mcps: [
        { id: 'github', transport: 'stdio', command: 'gh-mcp', args: ['serve'], enabled: true },
        { id: 'semgrep', transport: 'stdio', command: 'semgrep-mcp', args: ['--scan'], enabled: false },
        { id: 'context7', transport: 'http', url: 'https://context7.example/mcp', enabled: true }
      ],
      enabledSkillIds: new Set(['ponytail-review']),
      disabledSkillIds: new Set(['owasp-audit']),
      enabledPluginIds: new Set(['context-mode']),
      disabledPluginIds: new Set(),
      instructions: new Map([
        ['security-checklist.md', { content: 'Always verify JWT expiration.', enabled: false }]
      ])
    }

    const claude = compileAgentForHarness(def, 'claude-code', ctx)
    expect(claude.content).toContain('permissionMode: plan')
    expect(claude.content).toContain('skills:\n  - ponytail-review')
    expect(claude.content).toContain('- github')
    expect(claude.content).toContain('semgrep:')
    expect(claude.content).toContain('command: semgrep-mcp')
    expect(claude.content).toContain('Always verify JWT expiration.')
    expect(claude.notes.some(n => n.level === 'info' && n.kind === 'mcp' && n.assetId === 'semgrep')).toBe(true)
    expect(claude.notes.some(n => n.level === 'info' && n.kind === 'instruction' && n.assetId === 'security-checklist.md')).toBe(true)
    expect(claude.notes.some(n => n.level === 'warning' && n.kind === 'skill' && n.assetId === 'owasp-audit')).toBe(true)

    const opencode = compileAgentForHarness(def, 'opencode', ctx)
    expect(opencode.content).toContain('mode: subagent')
    expect(opencode.content).toContain('write: false')
    expect(opencode.content).toContain('github_*: true')
    expect(opencode.content).toContain('context7_*: false')
    expect(opencode.content).toContain('Always verify JWT expiration.')
    expect(opencode.notes.some(n => n.level === 'warning' && n.kind === 'mcp' && n.assetId === 'semgrep')).toBe(true)

    const cursor = compileAgentForHarness(def, 'cursor', ctx)
    expect(cursor.content).toContain('readonly: true')
    expect(cursor.content).toContain('## Assigned Toolkit')
    expect(cursor.content).toContain('Always verify JWT expiration.')

    const copilot = compileAgentForHarness(def, 'vscode-copilot', ctx)
    expect(copilot.content).toContain('github/*')
    expect(copilot.content).toContain('Always verify JWT expiration.')
  })
})

describe('agentBuilder end-to-end sync engine lifecycle', () => {
  it('syncs per-harness translated agents, live-updates linked instructions, detects conflicts, and removes on disable', async () => {
    const home = await makeTempDir()
    const centralRoot = path.join(home, '.agents')
    const opencodeDir = path.join(home, '.config', 'opencode')
    const claudeDir = path.join(home, '.claude')

    vi.spyOn(os, 'homedir').mockReturnValue(home)
    vi.stubEnv('OPENCODE_CONFIG_DIR', opencodeDir)
    await ensureCentralRoot(centralRoot)
    await fs.mkdir(opencodeDir, { recursive: true })
    await fs.mkdir(claudeDir, { recursive: true })

    // Global MCP (enabled) + agent-only MCP (disabled globally)
    await saveCanonicalMcp(centralRoot, {
      id: 'github',
      transport: 'stdio',
      command: 'gh-mcp',
      enabled: true
    })
    await saveCanonicalMcp(centralRoot, {
      id: 'semgrep',
      transport: 'stdio',
      command: 'semgrep-mcp',
      args: ['--strict'],
      enabled: false
    })

    // Central instruction disabled globally -> agent-only live link
    await createInstruction(centralRoot, {
      name: 'security-rules',
      content: '# Security Rules\n\nRule v1: reject unsigned tokens.'
    })
    await setInstructionEnabled(centralRoot, 'security-rules.md', false)

    // Create builder agent
    const created = await createAgent(centralRoot, {
      name: 'security-reviewer',
      description: 'Reviews auth changes',
      content: '# Security Reviewer\n\nReview every diff.',
      builder: {
        role: 'subagent',
        model: 'sonnet',
        permissionPreset: 'read-only',
        scopeToAssigned: true,
        mcps: ['github', 'semgrep'],
        skills: [],
        plugins: [],
        instructions: ['security-rules.md']
      }
    })
    expect(created.builder?.instructions).toEqual(['security-rules.md'])

    const listed = await listAgents(centralRoot)
    expect(listed.find(a => a.id === 'security-reviewer.md')?.builder?.mcps).toEqual(['github', 'semgrep'])

    const disabledBuiltIns = Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, false]))
    const settings: AppSettings = {
      centralRoot,
      isCustomCentralRoot: true,
      onboardingCompleted: true,
      enabledHarnesses: { ...disabledBuiltIns, 'claude-code': true, opencode: true },
      customHarnesses: []
    }

    // 1. Initial sync creates harness-specific translated agent files
    const plan1 = await runPlanSync(settings)
    const claudeAgentItem = plan1.items.find(
      i => i.harnessId === 'claude-code' && i.kind === 'agent' && i.assetId === 'security-reviewer.md'
    )
    const opencodeAgentItem = plan1.items.find(
      i => i.harnessId === 'opencode' && i.kind === 'agent' && i.assetId === 'security-reviewer.md'
    )
    expect(claudeAgentItem?.action).toBe('create')
    expect(opencodeAgentItem?.action).toBe('create')

    const apply1 = await runApplySync(settings, plan1.planId)
    expect(apply1.errors).toEqual([])

    const claudeTarget = path.join(claudeDir, 'agents', 'security-reviewer.md')
    const opencodeTarget = path.join(opencodeDir, 'agents', 'security-reviewer.md')

    const claudeText1 = await fs.readFile(claudeTarget, 'utf8')
    const opencodeText1 = await fs.readFile(opencodeTarget, 'utf8')
    expect(claudeText1).toContain('permissionMode: plan')
    expect(claudeText1).toContain('command: semgrep-mcp')
    expect(claudeText1).toContain('Rule v1: reject unsigned tokens.')
    expect(opencodeText1).toContain('mode: subagent')
    expect(opencodeText1).toContain('write: false')
    expect(opencodeText1).toContain('Rule v1: reject unsigned tokens.')

    // Confirm scan reports unchanged and zero conflicts
    const scan1 = await runScan(settings)
    expect(scan1.conflicts).toEqual([])

    // 2. Live-linked instruction update automatically flows on next sync
    await saveInstruction(centralRoot, 'security-rules.md', '# Security Rules\n\nRule v2: require mTLS.')
    const plan2 = await runPlanSync(settings)
    expect(
      plan2.items.find(
        i => i.harnessId === 'claude-code' && i.kind === 'agent' && i.assetId === 'security-reviewer.md'
      )?.action
    ).toBe('update')
    expect(
      plan2.items.find(
        i => i.harnessId === 'opencode' && i.kind === 'agent' && i.assetId === 'security-reviewer.md'
      )?.action
    ).toBe('update')

    const apply2 = await runApplySync(settings, plan2.planId)
    expect(apply2.errors).toEqual([])
    expect(await fs.readFile(claudeTarget, 'utf8')).toContain('Rule v2: require mTLS.')
    expect(await fs.readFile(opencodeTarget, 'utf8')).toContain('Rule v2: require mTLS.')

    // 3. Local manual edit in harness triggers safe conflict and backup-and-replace resolves it
    await fs.writeFile(opencodeTarget, '# Local hand edit', 'utf8')
    const plan3 = await runPlanSync(settings)
    const conflict = plan3.conflicts.find(
      c => c.harnessId === 'opencode' && c.kind === 'agent' && c.assetId === 'security-reviewer.md'
    )
    expect(conflict).toBeDefined()

    const resolved = await runResolveConflict(settings, conflict!.id, 'backup-and-replace')
    expect(resolved.ok).toBe(true)
    expect(resolved.backupPath).toBeDefined()
    expect(await fs.readFile(resolved.backupPath!, 'utf8')).toBe('# Local hand edit')
    expect(await fs.readFile(opencodeTarget, 'utf8')).toContain('Rule v2: require mTLS.')

    // 4. Disabling the builder agent cleanly removes managed translated files
    await setAgentEnabled(centralRoot, 'security-reviewer.md', false)
    const plan4 = await runPlanSync(settings)
    expect(
      plan4.items.filter(i => i.kind === 'agent' && i.assetId === 'security-reviewer.md').map(i => i.action)
    ).toEqual(['remove', 'remove'])

    const apply4 = await runApplySync(settings, plan4.planId)
    expect(apply4.errors).toEqual([])
    await expect(fs.lstat(claudeTarget)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(fs.lstat(opencodeTarget)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('upgrades a previously symlinked plain agent to a translated builder agent without conflict', async () => {
    const home = await makeTempDir()
    const centralRoot = path.join(home, '.agents')
    const opencodeDir = path.join(home, '.config', 'opencode')

    vi.spyOn(os, 'homedir').mockReturnValue(home)
    vi.stubEnv('OPENCODE_CONFIG_DIR', opencodeDir)
    await ensureCentralRoot(centralRoot)
    await fs.mkdir(opencodeDir, { recursive: true })

    await createAgent(centralRoot, {
      name: 'helper',
      description: 'Plain agent first',
      content: '# Helper\nOriginal plain body.'
    })

    const disabledBuiltIns = Object.fromEntries(BUILT_IN_HARNESSES.map(h => [h.id, false]))
    const settings: AppSettings = {
      centralRoot,
      isCustomCentralRoot: true,
      onboardingCompleted: true,
      enabledHarnesses: { ...disabledBuiltIns, opencode: true },
      customHarnesses: []
    }

    // Sync as plain symlinked agent
    const p1 = await runPlanSync(settings)
    expect((await runApplySync(settings, p1.planId)).errors).toEqual([])
    const target = path.join(opencodeDir, 'agents', 'helper.md')
    expect((await fs.lstat(target)).isSymbolicLink()).toBe(true)

    // Save builder configuration onto the same agent
    await saveAgent(
      centralRoot,
      'helper.md',
      serializeAgentDocument({
        name: 'helper',
        description: 'Now built in Agent Builder',
        body: '# Helper\nUpgraded body.',
        builder: {
          role: 'primary',
          permissionPreset: 'edits-only',
          scopeToAssigned: true,
          mcps: [],
          skills: [],
          plugins: [],
          instructions: []
        }
      })
    )

    const p2 = await runPlanSync(settings)
    expect(p2.conflicts).toEqual([])
    expect(p2.items.find(i => i.kind === 'agent' && i.assetId === 'helper.md')?.action).toBe('update')
    expect((await runApplySync(settings, p2.planId)).errors).toEqual([])

    expect((await fs.lstat(target)).isFile()).toBe(true)
    const content = await fs.readFile(target, 'utf8')
    expect(content).toContain('mode: primary')
    expect(content).toContain('bash: false')
    expect(content).toContain('Upgraded body.')
  })
})
