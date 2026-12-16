import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  AppSettings, CanonicalMcpEntry, HarnessStatus, ScanResult, SyncPlanItem
} from '../../shared/ipc'
import { ensureCentralRoot, listCentralSkills } from '../../main/sources/localAssets'
import { listRepositories } from '../../main/sources/gitSources'
import { listCentralPlugins, listPluginRepos } from '../../main/sources/pluginsStore'
import { detectHarnesses } from '../harnesses/detect'
import { toNative } from '../harnesses/mcp'
import { inspectSkill } from '../linking'
import { disabledIds, inspectRemoval } from '../linking/disabled'
import { compileInstructions, inspectBlock, type BlockEdit } from './instructions'
import { digest, openState } from '../state/store'
import { current, readConfig, readRegistry } from './mcp'
import {
  getOpenCodePackageName,
  inspectOpenCodeConfigPlugin,
  inspectOpenCodeConfigPluginRemoval,
  inspectPlugin
} from './plugins'

export interface Work {
  item: SyncPlanItem
  harness: HarnessStatus
  entry?: CanonicalMcpEntry
  block?: BlockEdit
  bundledPluginRemoval?: boolean
  fingerprint: string
  signature: string
}

async function skillsAt(root: string) {
  const skills = await listCentralSkills(root)
  const dir = path.join(root, 'skills')
  for (const file of await fs.readdir(dir, { withFileTypes: true })) {
    if (file.isFile() && !file.name.startsWith('.')) {
      skills.push({ id: file.name, displayName: file.name, description: '',
        skillPath: path.join(dir, file.name), origin: 'local' })
    }
  }
  return skills
}

async function agentsAt(root: string) {
  const dir = path.join(root, 'agents')
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries
    .filter(file => file.isFile() && !file.name.startsWith('.') && /\.md$/i.test(file.name))
    .map(file => ({ id: file.name, filePath: path.join(dir, file.name) }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

async function bundledPluginSkillsAt(pluginDir: string): Promise<Array<{ id: string; skillPath: string }>> {
  const realDir = await fs.realpath(pluginDir).catch(() => null)
  if (!realDir) return []
  const skillsDir = path.join(realDir, 'skills')
  const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch(() => [])
  const out: Array<{ id: string; skillPath: string }> = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || !entry.isDirectory()) continue
    const skillPath = path.join(skillsDir, entry.name)
    const hasMd = await fs.access(path.join(skillPath, 'SKILL.md')).then(() => true, () => false)
    if (hasMd) out.push({ id: entry.name, skillPath })
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

export async function inspect(settings: AppSettings) {
  const root = settings.centralRoot
  if (!path.isAbsolute(root)) throw new Error('Expected an absolute central root')
  await ensureCentralRoot(root)
  const [state, harnesses, skills, agents, plugins, registry, repos, pluginRepos] = await Promise.all([
    openState(root),
    detectHarnesses(settings),
    skillsAt(root),
    agentsAt(root),
    listCentralPlugins(root),
    readRegistry(root),
    listRepositories(root),
    listPluginRepos(root)
  ])
  const work = new Map<string, Work>()
  const [disabled, disabledAgents, disabledPlugins, compiled] = await Promise.all([
    disabledIds(root, 'skills'),
    disabledIds(root, 'agents'),
    disabledIds(root, 'plugins'),
    compileInstructions(root).catch(() => null)
  ])
  const destinations = new Set<string>()
  const centralSkills = await fs.realpath(path.join(root, 'skills'))
  const centralAgents = await fs.realpath(path.join(root, 'agents'))
  const centralPlugins = await fs.realpath(path.join(root, 'plugins'))
  for (const h of harnesses) {
    const config = h.mcpConfigPath && h.mcpFormat !== 'none'
      ? await readConfig(h).catch(() => null) : undefined
    if (config) h.existingMcpCount = Object.keys(config.servers).length
    if (!h.enabled) continue

    function add(kind: SyncPlanItem['kind'], assetId: string, targetPath: string,
      sourcePath?: string, entry?: CanonicalMcpEntry) {
      const id = kind === 'instruction' ? digest([kind, targetPath]) : digest([h.id, kind, assetId, targetPath])
      const owner = state.entries[id]
      return {
        managed: owner?.managed,
        record(
          action: SyncPlanItem['action'],
          reason: string,
          fingerprint = '',
          block?: BlockEdit,
          bundledPluginRemoval = false
        ) {
          if (action === 'conflict' && owner?.ignored === fingerprint) {
            action = 'skip'
            reason = 'Keeping the local version.'
          }
          if (action === 'conflict') h.conflictCount++
          if (action === 'unchanged' && kind === 'skill') h.syncedSkillCount++
          const item = { id, harnessId: h.id, harnessName: h.name, kind, assetId, targetPath,
            sourcePath, action, reason }
          const signature = digest([root, id, action, fingerprint, entry, h.mcpFormat, h.pluginFormat, owner, block, bundledPluginRemoval])
          work.set(id, { item, harness: h, entry, fingerprint, signature, block, bundledPluginRemoval })
        }
      }
    }

    // A harness may already expose the whole central directory via a junction.
    const targetDir = await fs.realpath(h.skillsPath).catch(() => path.resolve(h.skillsPath))
    const centralSkillNameSet = new Set(skills.map((s) => s.id.toLowerCase()))
    for (const skill of skills) {
      const target = path.join(h.skillsPath, skill.id)
      const row = add('skill', skill.id, target, skill.skillPath)
      if (!path.relative(centralSkills, targetDir)) {
        row.record('unchanged', 'Already in the central skills directory.')
        continue
      }
      try {
        const result = await inspectSkill(skill.skillPath, target, row.managed, Boolean(h.copySkills))
        row.record(result.action, result.reason, result.fingerprint)
      } catch {
        row.record('skip', 'Cannot safely inspect the skill or its target.')
      }
    }

    if (path.relative(centralSkills, targetDir)) {
      for (const name of disabled) {
        const target = path.join(h.skillsPath, name)
        const row = add('skill', name, target)
        if (!row.managed) continue
        try {
          const removal = await inspectRemoval(target, row.managed, Boolean(h.copySkills))
          if (removal) row.record(removal.action, removal.reason, removal.fingerprint)
        } catch {
          row.record('skip', 'Cannot verify ownership of disabled skill.')
        }
      }
    }

    if (h.agentsPath) {
      const targetAgentsDir = await fs.realpath(h.agentsPath).catch(() => path.resolve(h.agentsPath!))
      for (const agent of agents) {
        const target = path.join(h.agentsPath, agent.id)
        const row = add('agent', agent.id, target, agent.filePath)
        if (!path.relative(centralAgents, targetAgentsDir)) {
          row.record('unchanged', 'Already in the central agents directory.')
          continue
        }
        try {
          const result = await inspectSkill(agent.filePath, target, row.managed)
          row.record(result.action, result.reason, result.fingerprint)
        } catch {
          row.record('skip', 'Cannot safely inspect the agent file or its target.')
        }
      }

      if (path.relative(centralAgents, targetAgentsDir)) {
        for (const name of disabledAgents) {
          const target = path.join(h.agentsPath, name)
          const row = add('agent', name, target)
          if (!row.managed) continue
          try {
            const removal = await inspectRemoval(target, row.managed)
            if (removal) row.record(removal.action, removal.reason, removal.fingerprint)
          } catch {
            row.record('skip', 'Cannot verify ownership of disabled agent.')
          }
        }
      }
    }

    // Collect active bundled skill names so we never remove a skill still provided by an active plugin
    const activeBundledSkillNames = new Set<string>()
    for (const plugin of plugins) {
      for (const bSkill of await bundledPluginSkillsAt(plugin.pluginPath)) {
        activeBundledSkillNames.add(bSkill.id.toLowerCase())
      }
    }

    const planDisabledPluginBundledSkillRemovals = async (disabledPluginName: string): Promise<void> => {
      if (!path.relative(centralSkills, targetDir)) return
      const candidateDirs = new Set<string>([
        path.join(root, '.disabled', 'plugins', disabledPluginName)
      ])
      for (const repo of pluginRepos) {
        for (const discovered of repo.plugins) {
          if (discovered.pluginName === disabledPluginName) {
            candidateDirs.add(
              discovered.relativePath === '.'
                ? repo.repoPath
                : path.join(repo.repoPath, discovered.relativePath)
            )
          }
        }
      }
      const seenSkills = new Set<string>()
      for (const dir of candidateDirs) {
        for (const bSkill of await bundledPluginSkillsAt(dir)) {
          const lower = bSkill.id.toLowerCase()
          if (seenSkills.has(lower) || centralSkillNameSet.has(lower) || activeBundledSkillNames.has(lower)) {
            continue
          }
          seenSkills.add(lower)
          const skillTarget = path.join(h.skillsPath, bSkill.id)
          const skillRow = add('skill', bSkill.id, skillTarget)
          if (!skillRow.managed) continue
          try {
            const removal = await inspectRemoval(skillTarget, skillRow.managed, Boolean(h.copySkills))
            if (removal) {
              const reason =
                removal.action === 'remove'
                  ? `Bundled skill from disabled plugin "${disabledPluginName}".`
                  : removal.reason
              skillRow.record(removal.action, reason, removal.fingerprint, undefined, true)
            }
          } catch {
            skillRow.record('skip', 'Cannot verify ownership of disabled plugin skill.')
          }
        }
      }
    }

    if (h.pluginsPath && h.pluginFormat && h.pluginFormat !== 'none') {
      const targetPluginsDir = await fs.realpath(h.pluginsPath).catch(() => path.resolve(h.pluginsPath!))
      for (const plugin of plugins) {
        if (h.pluginFormat === 'opencode' && h.mcpConfigPath) {
          const pkgName = await getOpenCodePackageName(plugin.pluginPath)
          if (pkgName) {
            const row = add('plugin', plugin.id, h.mcpConfigPath, plugin.pluginPath)
            try {
              const result = await inspectOpenCodeConfigPlugin(pkgName, h.mcpConfigPath, row.managed)
              row.record(result.action, result.reason, result.fingerprint)
            } catch {
              row.record('skip', 'Cannot safely inspect OpenCode plugin registration.')
            }
            // OpenCode's npm plugin loader does not auto-load bundled skills/ as slash-command skills,
            // so link/copy the plugin's bundled skills directly into OpenCode's skills directory.
            if (path.relative(centralSkills, targetDir)) {
              const bundled = await bundledPluginSkillsAt(plugin.pluginPath)
              for (const bSkill of bundled) {
                if (centralSkillNameSet.has(bSkill.id.toLowerCase())) continue
                const skillTarget = path.join(h.skillsPath, bSkill.id)
                const skillRow = add('skill', bSkill.id, skillTarget, bSkill.skillPath)
                try {
                  const res = await inspectSkill(bSkill.skillPath, skillTarget, skillRow.managed, Boolean(h.copySkills))
                  skillRow.record(res.action, res.reason, res.fingerprint)
                } catch {
                  skillRow.record('skip', 'Cannot safely inspect bundled plugin skill.')
                }
              }
            }
            continue
          }
        }

        const target = path.join(h.pluginsPath, plugin.id)
        const row = add('plugin', plugin.id, target, plugin.pluginPath)
        if (!path.relative(centralPlugins, targetPluginsDir)) {
          row.record('unchanged', 'Already in the central plugins directory.')
          continue
        }
        try {
          const result = await inspectPlugin(
            plugin.pluginPath,
            plugin.id,
            target,
            h.pluginFormat,
            row.managed
          )
          row.record(result.action, result.reason, result.fingerprint)
        } catch {
          row.record('skip', 'Cannot safely inspect the plugin or its target.')
        }
      }

      if (path.relative(centralPlugins, targetPluginsDir)) {
        for (const name of disabledPlugins) {
          if (h.pluginFormat === 'opencode' && h.mcpConfigPath) {
            const cfgRow = add('plugin', name, h.mcpConfigPath)
            if (cfgRow.managed?.startsWith('opencode-pkg:')) {
              try {
                const removal = await inspectOpenCodeConfigPluginRemoval(
                  h.mcpConfigPath,
                  cfgRow.managed
                )
                if (removal) cfgRow.record(removal.action, removal.reason, removal.fingerprint)
              } catch {
                cfgRow.record('skip', 'Cannot verify OpenCode plugin registration.')
              }
              await planDisabledPluginBundledSkillRemovals(name)
              continue
            }
          }

          const target = path.join(h.pluginsPath, name)
          const row = add('plugin', name, target)
          if (!row.managed) continue
          try {
            const removal = await inspectRemoval(target, row.managed, true)
            if (removal) {
              const reason =
                removal.action === 'remove'
                  ? 'Plugin is disabled centrally.'
                  : 'Keeping an unmanaged or locally modified plugin.'
              row.record(removal.action, reason, removal.fingerprint)
            }
          } catch {
            row.record('skip', 'Cannot verify ownership of disabled plugin.')
          }
        }
      }
    } else if (path.relative(centralSkills, targetDir)) {
      // Harnesses without a native plugin loader still receive any bundled skills from enabled plugins.
      for (const plugin of plugins) {
        const bundled = await bundledPluginSkillsAt(plugin.pluginPath)
        for (const bSkill of bundled) {
          if (centralSkillNameSet.has(bSkill.id.toLowerCase())) continue
          const skillTarget = path.join(h.skillsPath, bSkill.id)
          const skillRow = add('skill', bSkill.id, skillTarget, bSkill.skillPath)
          try {
            const res = await inspectSkill(bSkill.skillPath, skillTarget, skillRow.managed, Boolean(h.copySkills))
            skillRow.record(res.action, res.reason, res.fingerprint)
          } catch {
            skillRow.record('skip', 'Cannot safely inspect bundled plugin skill.')
          }
        }
      }
      for (const name of disabledPlugins) {
        await planDisabledPluginBundledSkillRemovals(name)
      }
    }

    if (h.instructionsPath && !destinations.has(h.instructionsPath)) {
      const file = h.instructionsPath
      destinations.add(file)
      const modules = path.join(root, 'instructions')
      const row = add('instruction', path.basename(file), file, modules)
      if (!path.relative(modules, path.dirname(file)) || file === h.mcpConfigPath || file === registry.file) {
        row.record('skip', 'Instruction destination overlaps a source or configuration file.')
      } else if (compiled === null) row.record('skip', 'Cannot safely read all instruction modules.')
      else if (compiled || row.managed) {
        try {
          const block = await inspectBlock(file, compiled, row.managed)
          if (block) row.record(block.action, block.reason, block.fingerprint, block)
        } catch {
          row.record('skip', 'Cannot safely read the global instructions file.')
        }
      }
    }

    if (config === undefined) continue
    for (const entry of registry.entries) {
      const row = add('mcp', entry.id, h.mcpConfigPath!, registry.file, entry)
      if (!config) {
        row.record('skip', 'Cannot safely parse or read the harness configuration.')
        continue
      }
      const fp = current(config.servers, entry.id)
      if (!entry.enabled && (!row.managed || fp === 'missing')) continue
      try {
        const desired = entry.enabled ? digest([toNative(h.mcpFormat, entry)]) : 'missing'
        if (fp === 'missing') row.record('create', 'Add server.', fp)
        else if (fp === desired) row.record('unchanged', 'Server already matches.', fp)
        else if (fp !== row.managed) row.record('conflict', 'Local or modified MCP server.', fp)
        else if (!entry.enabled) row.record('remove', 'Remove disabled managed server.', fp)
        else row.record('update', 'Update managed server.', fp)
      } catch (error) {
        row.record('skip', error instanceof Error ? error.message : 'Unsupported server.')
      }
    }
  }
  const items = Array.from(work.values(), w => w.item)
  const pluginsWithState = plugins.map((plugin) => {
    const harnessStates = items
      .filter((i) => i.kind === 'plugin' && i.assetId === plugin.id)
      .map((i) => ({
        harnessId: i.harnessId,
        harnessName: i.harnessName,
        status:
          i.action === 'unchanged'
            ? ('configured' as const)
            : i.action === 'create'
              ? ('needs-setup' as const)
              : i.action === 'update'
                ? ('outdated' as const)
                : i.action === 'conflict'
                  ? ('conflict' as const)
                  : ('unsupported' as const),
        reason: i.reason
      }))
    return { ...plugin, harnessStates }
  })
  const scan: ScanResult = {
    centralRoot: root, platform: process.platform, harnesses, skills, plugins: pluginsWithState, mcps: registry.entries, repos,
    conflicts: items.filter(i => i.action === 'conflict'), scannedAt: new Date().toISOString()
  }
  return { state, work, scan, items }
}
