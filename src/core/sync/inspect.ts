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

export interface InspectOptions {
  includeRepos?: boolean
  refreshVersions?: boolean
}

async function bundledPluginSkillsAt(pluginDir: string): Promise<Array<{ id: string; skillPath: string }>> {
  const realDir = await fs.realpath(pluginDir).catch(() => null)
  if (!realDir) return []
  const skillsDir = path.join(realDir, 'skills')
  const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch(() => [])
  const candidates = entries.filter((entry) => !entry.name.startsWith('.') && entry.isDirectory())
  const checked = await Promise.all(
    candidates.map(async (entry) => {
      const skillPath = path.join(skillsDir, entry.name)
      const hasMd = await fs.access(path.join(skillPath, 'SKILL.md')).then(() => true, () => false)
      return hasMd ? { id: entry.name, skillPath } : null
    })
  )
  return checked
    .filter((item): item is { id: string; skillPath: string } => item !== null)
    .sort((a, b) => a.id.localeCompare(b.id))
}

export async function inspect(settings: AppSettings, options?: InspectOptions) {
  const root = settings.centralRoot
  if (!path.isAbsolute(root)) throw new Error('Expected an absolute central root')
  const includeRepos = options?.includeRepos ?? true
  await ensureCentralRoot(root)
  const [
    state,
    harnesses,
    skills,
    agents,
    plugins,
    registry,
    repos,
    disabled,
    disabledAgents,
    disabledPlugins,
    compiled,
    centralSkills,
    centralAgents,
    centralPlugins
  ] = await Promise.all([
    openState(root),
    detectHarnesses(settings, { refreshVersions: options?.refreshVersions }),
    skillsAt(root),
    agentsAt(root),
    listCentralPlugins(root),
    readRegistry(root),
    includeRepos ? listRepositories(root) : Promise.resolve([]),
    disabledIds(root, 'skills'),
    disabledIds(root, 'agents'),
    disabledIds(root, 'plugins'),
    compileInstructions(root).catch(() => null),
    fs.realpath(path.join(root, 'skills')),
    fs.realpath(path.join(root, 'agents')),
    fs.realpath(path.join(root, 'plugins'))
  ])

  const disabledList = Array.from(disabled)
  const disabledAgentList = Array.from(disabledAgents)
  const disabledPluginList = Array.from(disabledPlugins)

  const [pluginRepos, bundledEntries] = await Promise.all([
    disabledPluginList.length > 0 ? listPluginRepos(root) : Promise.resolve([]),
    Promise.all(
      plugins.map(async (plugin) => [plugin.pluginPath, await bundledPluginSkillsAt(plugin.pluginPath)] as const)
    )
  ])

  const bundledSkillsByPlugin = new Map<string, Array<{ id: string; skillPath: string }>>(bundledEntries)
  const activeBundledSkillNames = new Set<string>()
  for (const [, bSkills] of bundledEntries) {
    for (const bSkill of bSkills) {
      activeBundledSkillNames.add(bSkill.id.toLowerCase())
    }
  }

  const disabledBundledCache = new Map<string, Promise<Array<{ id: string; skillPath: string }>>>()
  const getBundledPluginSkills = (dir: string): Promise<Array<{ id: string; skillPath: string }>> => {
    const cached = bundledSkillsByPlugin.get(dir)
    if (cached) return Promise.resolve(cached)
    let pending = disabledBundledCache.get(dir)
    if (!pending) {
      pending = bundledPluginSkillsAt(dir)
      disabledBundledCache.set(dir, pending)
    }
    return pending
  }

  // Pre-claim instruction destinations deterministically in harness order before parallelizing.
  const claimedDestinations = new Set<string>()
  const ownedInstructionPath = new Map<HarnessStatus, string>()
  for (const h of harnesses) {
    if (!h.enabled) continue
    if (h.instructionsPath && !claimedDestinations.has(h.instructionsPath)) {
      claimedDestinations.add(h.instructionsPath)
      ownedInstructionPath.set(h, h.instructionsPath)
    }
  }

  const centralSkillNameSet = new Set(skills.map((s) => s.id.toLowerCase()))
  const sourceFingerprintCache = new Map<string, Promise<string>>()

  const perHarnessEntries = await Promise.all(
    harnesses.map(async (h): Promise<Array<[string, Work]>> => {
      const config = h.mcpConfigPath && h.mcpFormat !== 'none'
        ? await readConfig(h).catch(() => null) : undefined
      if (config) h.existingMcpCount = Object.keys(config.servers).length
      if (!h.enabled) return []

      function prepare(
        kind: SyncPlanItem['kind'],
        assetId: string,
        targetPath: string,
        sourcePath?: string,
        entry?: CanonicalMcpEntry
      ) {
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
          ): [string, Work] {
            if (action === 'conflict' && owner?.ignored === fingerprint) {
              action = 'skip'
              reason = 'Keeping the local version.'
            }
            if (action === 'conflict') h.conflictCount++
            if (action === 'unchanged' && kind === 'skill') h.syncedSkillCount++
            const item = {
              id, harnessId: h.id, harnessName: h.name, kind, assetId, targetPath,
              sourcePath, action, reason
            }
            const signature = digest([
              root, id, action, fingerprint, entry, h.mcpFormat, h.pluginFormat, owner, block, bundledPluginRemoval
            ])
            return [id, { item, harness: h, entry, fingerprint, signature, block, bundledPluginRemoval }]
          }
        }
      }

      // A harness may already expose the whole central directory via a junction.
      const targetDir = await fs.realpath(h.skillsPath).catch(() => path.resolve(h.skillsPath))
      const isCentralSkills = !path.relative(centralSkills, targetDir)

      const planDisabledPluginBundledSkillRemovals = async (
        disabledPluginName: string
      ): Promise<Array<[string, Work]>> => {
        if (isCentralSkills) return []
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
        const candidateBundled = await Promise.all(
          Array.from(candidateDirs, (dir) => getBundledPluginSkills(dir))
        )
        const uniqueSkills: Array<{ id: string; skillPath: string }> = []
        const seenSkills = new Set<string>()
        for (const bSkills of candidateBundled) {
          for (const bSkill of bSkills) {
            const lower = bSkill.id.toLowerCase()
            if (seenSkills.has(lower) || centralSkillNameSet.has(lower) || activeBundledSkillNames.has(lower)) {
              continue
            }
            seenSkills.add(lower)
            uniqueSkills.push(bSkill)
          }
        }
        const results = await Promise.all(
          uniqueSkills.map(async (bSkill): Promise<[string, Work] | null> => {
            const skillTarget = path.join(h.skillsPath, bSkill.id)
            const skillRow = prepare('skill', bSkill.id, skillTarget)
            if (!skillRow.managed) return null
            try {
              const removal = await inspectRemoval(skillTarget, skillRow.managed, Boolean(h.copySkills))
              if (removal) {
                const reason =
                  removal.action === 'remove'
                    ? `Bundled skill from disabled plugin "${disabledPluginName}".`
                    : removal.reason
                return skillRow.record(removal.action, reason, removal.fingerprint, undefined, true)
              }
              return null
            } catch {
              return skillRow.record('skip', 'Cannot verify ownership of disabled plugin skill.')
            }
          })
        )
        return results.filter((r): r is [string, Work] => r !== null)
      }

      const [
        skillEntries,
        disabledSkillEntries,
        agentEntries,
        pluginEntries,
        instructionEntries
      ] = await Promise.all([
        // 1. Skills
        Promise.all(
          skills.map(async (skill): Promise<[string, Work]> => {
            const target = path.join(h.skillsPath, skill.id)
            const row = prepare('skill', skill.id, target, skill.skillPath)
            if (isCentralSkills) {
              return row.record('unchanged', 'Already in the central skills directory.')
            }
            try {
              const result = await inspectSkill(
                skill.skillPath,
                target,
                row.managed,
                Boolean(h.copySkills),
                sourceFingerprintCache
              )
              return row.record(result.action, result.reason, result.fingerprint)
            } catch {
              return row.record('skip', 'Cannot safely inspect the skill or its target.')
            }
          })
        ),

        // 2. Disabled skills
        isCentralSkills
          ? Promise.resolve<Array<[string, Work]>>([])
          : Promise.all(
              disabledList.map(async (name): Promise<[string, Work] | null> => {
                const target = path.join(h.skillsPath, name)
                const row = prepare('skill', name, target)
                if (!row.managed) return null
                try {
                  const removal = await inspectRemoval(target, row.managed, Boolean(h.copySkills))
                  return removal ? row.record(removal.action, removal.reason, removal.fingerprint) : null
                } catch {
                  return row.record('skip', 'Cannot verify ownership of disabled skill.')
                }
              })
            ).then((list) => list.filter((r): r is [string, Work] => r !== null)),

        // 3. Agents + disabled agents
        (async (): Promise<Array<[string, Work]>> => {
          if (!h.agentsPath) return []
          const targetAgentsDir = await fs.realpath(h.agentsPath).catch(() => path.resolve(h.agentsPath!))
          const isCentralAgents = !path.relative(centralAgents, targetAgentsDir)
          const [activeRes, disabledRes] = await Promise.all([
            Promise.all(
              agents.map(async (agent): Promise<[string, Work]> => {
                const target = path.join(h.agentsPath!, agent.id)
                const row = prepare('agent', agent.id, target, agent.filePath)
                if (isCentralAgents) {
                  return row.record('unchanged', 'Already in the central agents directory.')
                }
                try {
                  const result = await inspectSkill(
                    agent.filePath,
                    target,
                    row.managed,
                    false,
                    sourceFingerprintCache
                  )
                  return row.record(result.action, result.reason, result.fingerprint)
                } catch {
                  return row.record('skip', 'Cannot safely inspect the agent file or its target.')
                }
              })
            ),
            isCentralAgents
              ? Promise.resolve<Array<[string, Work]>>([])
              : Promise.all(
                  disabledAgentList.map(async (name): Promise<[string, Work] | null> => {
                    const target = path.join(h.agentsPath!, name)
                    const row = prepare('agent', name, target)
                    if (!row.managed) return null
                    try {
                      const removal = await inspectRemoval(target, row.managed)
                      return removal ? row.record(removal.action, removal.reason, removal.fingerprint) : null
                    } catch {
                      return row.record('skip', 'Cannot verify ownership of disabled agent.')
                    }
                  })
                ).then((list) => list.filter((r): r is [string, Work] => r !== null))
          ])
          return [...activeRes, ...disabledRes]
        })(),

        // 4. Plugins + disabled plugins / bundled plugin skills
        (async (): Promise<Array<[string, Work]>> => {
          if (h.pluginsPath && h.pluginFormat && h.pluginFormat !== 'none') {
            const targetPluginsDir = await fs.realpath(h.pluginsPath).catch(() => path.resolve(h.pluginsPath!))
            const isCentralPlugins = !path.relative(centralPlugins, targetPluginsDir)
            const [activePluginGroups, disabledPluginGroups] = await Promise.all([
              Promise.all(
                plugins.map(async (plugin): Promise<Array<[string, Work]>> => {
                  if (h.pluginFormat === 'opencode' && h.mcpConfigPath) {
                    const pkgName = await getOpenCodePackageName(plugin.pluginPath)
                    if (pkgName) {
                      const row = prepare('plugin', plugin.id, h.mcpConfigPath, plugin.pluginPath)
                      const pluginRecordPromise = inspectOpenCodeConfigPlugin(pkgName, h.mcpConfigPath, row.managed)
                        .then((result) => row.record(result.action, result.reason, result.fingerprint))
                        .catch(() => row.record('skip', 'Cannot safely inspect OpenCode plugin registration.'))

                      // OpenCode's npm plugin loader does not auto-load bundled skills/ as slash-command skills,
                      // so link/copy the plugin's bundled skills directly into OpenCode's skills directory.
                      const bundled = isCentralSkills
                        ? []
                        : (bundledSkillsByPlugin.get(plugin.pluginPath) ?? []).filter(
                            (bSkill) => !centralSkillNameSet.has(bSkill.id.toLowerCase())
                          )
                      const bundledRecordsPromise = Promise.all(
                        bundled.map(async (bSkill): Promise<[string, Work]> => {
                          const skillTarget = path.join(h.skillsPath, bSkill.id)
                          const skillRow = prepare('skill', bSkill.id, skillTarget, bSkill.skillPath)
                          try {
                            const res = await inspectSkill(
                              bSkill.skillPath,
                              skillTarget,
                              skillRow.managed,
                              Boolean(h.copySkills),
                              sourceFingerprintCache
                            )
                            return skillRow.record(res.action, res.reason, res.fingerprint)
                          } catch {
                            return skillRow.record('skip', 'Cannot safely inspect bundled plugin skill.')
                          }
                        })
                      )
                      const [pluginRecord, bundledRecords] = await Promise.all([
                        pluginRecordPromise,
                        bundledRecordsPromise
                      ])
                      return [pluginRecord, ...bundledRecords]
                    }
                  }

                  const target = path.join(h.pluginsPath!, plugin.id)
                  const row = prepare('plugin', plugin.id, target, plugin.pluginPath)
                  if (isCentralPlugins) {
                    return [row.record('unchanged', 'Already in the central plugins directory.')]
                  }
                  try {
                    const result = await inspectPlugin(
                      plugin.pluginPath,
                      plugin.id,
                      target,
                      h.pluginFormat!,
                      row.managed
                    )
                    return [row.record(result.action, result.reason, result.fingerprint)]
                  } catch {
                    return [row.record('skip', 'Cannot safely inspect the plugin or its target.')]
                  }
                })
              ),
              isCentralPlugins
                ? Promise.resolve<Array<Array<[string, Work]>>>([])
                : Promise.all(
                    disabledPluginList.map(async (name): Promise<Array<[string, Work]>> => {
                      if (h.pluginFormat === 'opencode' && h.mcpConfigPath) {
                        const cfgRow = prepare('plugin', name, h.mcpConfigPath)
                        if (cfgRow.managed?.startsWith('opencode-pkg:')) {
                          const [cfgRecord, bundledRemovals] = await Promise.all([
                            inspectOpenCodeConfigPluginRemoval(h.mcpConfigPath, cfgRow.managed)
                              .then((removal) =>
                                removal ? cfgRow.record(removal.action, removal.reason, removal.fingerprint) : null
                              )
                              .catch(() => cfgRow.record('skip', 'Cannot verify OpenCode plugin registration.')),
                            planDisabledPluginBundledSkillRemovals(name)
                          ])
                          return cfgRecord ? [cfgRecord, ...bundledRemovals] : bundledRemovals
                        }
                      }

                      const target = path.join(h.pluginsPath!, name)
                      const row = prepare('plugin', name, target)
                      if (!row.managed) return []
                      try {
                        const removal = await inspectRemoval(target, row.managed, true)
                        if (removal) {
                          const reason =
                            removal.action === 'remove'
                              ? 'Plugin is disabled centrally.'
                              : 'Keeping an unmanaged or locally modified plugin.'
                          return [row.record(removal.action, reason, removal.fingerprint)]
                        }
                        return []
                      } catch {
                        return [row.record('skip', 'Cannot verify ownership of disabled plugin.')]
                      }
                    })
                  )
            ])
            return [...activePluginGroups.flat(), ...disabledPluginGroups.flat()]
          }

          if (!isCentralSkills) {
            // Harnesses without a native plugin loader still receive any bundled skills from enabled plugins.
            const [bundledGroups, disabledGroups] = await Promise.all([
              Promise.all(
                plugins.map(async (plugin): Promise<Array<[string, Work]>> => {
                  const bundled = (bundledSkillsByPlugin.get(plugin.pluginPath) ?? []).filter(
                    (bSkill) => !centralSkillNameSet.has(bSkill.id.toLowerCase())
                  )
                  return Promise.all(
                    bundled.map(async (bSkill): Promise<[string, Work]> => {
                      const skillTarget = path.join(h.skillsPath, bSkill.id)
                      const skillRow = prepare('skill', bSkill.id, skillTarget, bSkill.skillPath)
                      try {
                        const res = await inspectSkill(
                          bSkill.skillPath,
                          skillTarget,
                          skillRow.managed,
                          Boolean(h.copySkills),
                          sourceFingerprintCache
                        )
                        return skillRow.record(res.action, res.reason, res.fingerprint)
                      } catch {
                        return skillRow.record('skip', 'Cannot safely inspect bundled plugin skill.')
                      }
                    })
                  )
                })
              ),
              Promise.all(disabledPluginList.map((name) => planDisabledPluginBundledSkillRemovals(name)))
            ])
            return [...bundledGroups.flat(), ...disabledGroups.flat()]
          }

          return []
        })(),

        // 5. Instructions
        (async (): Promise<Array<[string, Work]>> => {
          const file = ownedInstructionPath.get(h)
          if (!file) return []
          const modules = path.join(root, 'instructions')
          const row = prepare('instruction', path.basename(file), file, modules)
          if (!path.relative(modules, path.dirname(file)) || file === h.mcpConfigPath || file === registry.file) {
            return [row.record('skip', 'Instruction destination overlaps a source or configuration file.')]
          }
          if (compiled === null) {
            return [row.record('skip', 'Cannot safely read all instruction modules.')]
          }
          if (compiled || row.managed) {
            try {
              const block = await inspectBlock(file, compiled, row.managed)
              if (block) return [row.record(block.action, block.reason, block.fingerprint, block)]
            } catch {
              return [row.record('skip', 'Cannot safely read the global instructions file.')]
            }
          }
          return []
        })()
      ])

      // 6. MCP entries (CPU-only, fast synchronous loop)
      const mcpEntries: Array<[string, Work]> = []
      if (config !== undefined) {
        for (const entry of registry.entries) {
          const row = prepare('mcp', entry.id, h.mcpConfigPath!, registry.file, entry)
          if (!config) {
            mcpEntries.push(row.record('skip', 'Cannot safely parse or read the harness configuration.'))
            continue
          }
          const fp = current(config.servers, entry.id)
          if (!entry.enabled && (!row.managed || fp === 'missing')) continue
          try {
            const desired = entry.enabled ? digest([toNative(h.mcpFormat, entry)]) : 'missing'
            if (fp === 'missing') mcpEntries.push(row.record('create', 'Add server.', fp))
            else if (fp === desired) mcpEntries.push(row.record('unchanged', 'Server already matches.', fp))
            else if (fp !== row.managed) mcpEntries.push(row.record('conflict', 'Local or modified MCP server.', fp))
            else if (!entry.enabled) mcpEntries.push(row.record('remove', 'Remove disabled managed server.', fp))
            else mcpEntries.push(row.record('update', 'Update managed server.', fp))
          } catch (error) {
            mcpEntries.push(row.record('skip', error instanceof Error ? error.message : 'Unsupported server.'))
          }
        }
      }

      return [
        ...skillEntries,
        ...disabledSkillEntries,
        ...agentEntries,
        ...pluginEntries,
        ...instructionEntries,
        ...mcpEntries
      ]
    })
  )

  const work = new Map<string, Work>()
  for (const entries of perHarnessEntries) {
    for (const [id, entry] of entries) {
      work.set(id, entry)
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
