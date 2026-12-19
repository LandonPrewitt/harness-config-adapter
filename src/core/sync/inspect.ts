import { contextIntegration, integrationTarget } from './contextIntegration'
import { contextModeBundle } from '../harnesses/contextModeBundle'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  AppSettings, CanonicalMcpEntry, HarnessCompatibilityNote, HarnessStatus, PluginHarnessConfigState,
  ScanResult, SyncItemAction, SyncPlanItem
} from '../../shared/ipc'
import { ensureCentralRoot, listCentralSkills } from '../../main/sources/localAssets'
import { listRepositories } from '../../main/sources/gitSources'
import { listCentralPlugins, listPluginRepos } from '../../main/sources/pluginsStore'
import { deletionPaths } from '../../main/sources/discoveredDeletion'
import { detectHarnesses } from '../harnesses/detect'
import { McpCompatibilityError, toNative } from '../harnesses/mcp'
import { inspectOpenCodeSource } from '../harnesses/opencodePlugin'
import { parseSemver } from '../harnesses/versions'
import { fingerprint, inspectSkill } from '../linking'
import { disabledIds, inspectRemoval } from '../linking/disabled'
import { compileInstructions, inspectBlock, type BlockEdit } from './instructions'
import { digest, openState } from '../state/store'
import { current, readConfig, readRegistry } from './mcp'
import { hasContextModeRegistration, inspectLegacyOpenCodeRegistration } from './opencodeConfig'
import { inspectOpenCodePluginLink, inspectPlugin, unsupportedOpenCodePlugin, unusedPluginsPath } from './plugins'
import { inspectCentralAgentLink, inspectCompiledAgent, inspectDisabledAgentRemoval } from './agents'
import {
  compileAgentForHarness,
  parseAgentDocument,
  type AgentCompileContext,
  type AgentDefinition
} from '../../shared/agentBuilder'

export interface Work {
  applyIntegration?: () => Promise<{ fingerprint: string }>
  item: SyncPlanItem
  harness: HarnessStatus
  entry?: CanonicalMcpEntry
  block?: BlockEdit
  compiledAgentContent?: string
  bundledPluginRemoval?: string
  requiresPlugin?: string
  fingerprint: string
  signature: string
}

const pluginWorkStatus = {
  create: 'needs-setup', update: 'outdated', unchanged: 'configured', conflict: 'conflict',
  remove: 'cleanup', skip: 'skipped'
} as const satisfies Record<SyncItemAction, Exclude<PluginHarnessConfigState['status'], 'unsupported'>>

async function skillsAt(root: string, includeFiles: boolean) {
  const skills = await listCentralSkills(root, includeFiles)
  const dir = path.join(root, 'skills')
  for (const file of await fs.readdir(dir, { withFileTypes: true })) {
    if (file.isFile() && !file.name.startsWith('.')) {
      skills.push({ id: file.name, displayName: file.name, description: '',
        skillPath: path.join(dir, file.name), origin: 'local' })
    }
  }
  return skills
}

async function agentsAt(root: string): Promise<Array<{ id: string; filePath: string; definition?: AgentDefinition }>> {
  const dir = path.join(root, 'agents')
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const files = entries
    .filter(file => file.isFile() && !file.name.startsWith('.') && /\.md$/i.test(file.name))
    .sort((a, b) => a.name.localeCompare(b.name))
  return Promise.all(
    files.map(async (file) => {
      const filePath = path.join(dir, file.name)
      const raw = await fs.readFile(filePath, 'utf8').catch(() => '')
      const parsed = parseAgentDocument(raw, file.name)
      return { id: file.name, filePath, ...(parsed.builder ? { definition: parsed } : {}) }
    })
  )
}

async function readCentralInstructionsMap(
  root: string
): Promise<Map<string, { content: string; enabled: boolean }>> {
  const map = new Map<string, { content: string; enabled: boolean }>()
  for (const [dir, enabled] of [
    [path.join(root, '.disabled', 'instructions'), false] as const,
    [path.join(root, 'instructions'), true] as const
  ]) {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    await Promise.all(
      entries
        .filter(e => e.isFile() && !e.name.startsWith('.') && /\.md$/i.test(e.name))
        .map(async (e) => {
          const content = await fs.readFile(path.join(dir, e.name), 'utf8').catch(() => '')
          map.set(e.name, { content, enabled })
        })
    )
  }
  return map
}

export interface InspectOptions {
  includeDisplayDetails?: boolean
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
  const includeDisplayDetails = options?.includeDisplayDetails ?? true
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
    detectHarnesses(settings, { countExistingSkills: includeDisplayDetails, refreshVersions: options?.refreshVersions }),
    skillsAt(root, includeDisplayDetails),
    agentsAt(root),
    listCentralPlugins(root),
    readRegistry(root),
    includeDisplayDetails ? listRepositories(root) : Promise.resolve([]),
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

  const [pluginRepos, bundledEntries, centralInstructionContents] = await Promise.all([
    disabledPluginList.length > 0 ? listPluginRepos(root) : Promise.resolve([]),
    Promise.all(
      plugins.map(async (plugin) => [plugin.pluginPath, await bundledPluginSkillsAt(plugin.pluginPath)] as const)
    ),
    agents.some(a => Boolean(a.definition?.builder))
      ? readCentralInstructionsMap(root)
      : Promise.resolve(new Map<string, { content: string; enabled: boolean }>())
  ])

  const agentCompileContext: AgentCompileContext = {
    mcps: registry.entries,
    enabledSkillIds: new Set(skills.map(s => s.id)),
    disabledSkillIds: disabled,
    enabledPluginIds: new Set(plugins.map(p => p.id)),
    disabledPluginIds: disabledPlugins,
    instructions: centralInstructionContents
  }

  const bundledSkillsByPlugin = new Map<string, Array<{ id: string; skillPath: string }>>(bundledEntries)
  const activeBundledSkillPaths = new Map<string, Set<string>>()
  for (const [, bSkills] of bundledEntries) {
    for (const bSkill of bSkills) {
      const name = bSkill.id.toLowerCase()
      const paths = activeBundledSkillPaths.get(name) ?? new Set<string>()
      paths.add(bSkill.skillPath)
      activeBundledSkillPaths.set(name, paths)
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
  const disabledBundledEntries = await Promise.all(disabledPluginList.map(async name => {
    const disabledDir = path.join(root, '.disabled', 'plugins', name)
    const candidateDirs = new Set([disabledDir])
    for (const repo of pluginRepos) {
      for (const plugin of repo.plugins) {
        if (plugin.pluginName === name) candidateDirs.add(path.join(repo.repoPath, plugin.relativePath))
      }
    }
    const [bundles, storedDir] = await Promise.all([
      Promise.all(Array.from(candidateDirs, getBundledPluginSkills)),
      fs.realpath(disabledDir).catch(() => undefined)
    ])
    const uniqueSkills = new Map(bundles.flat().map(skill => [skill.skillPath, skill]))
    return { name, skills: Array.from(uniqueSkills.values(), skill => ({
      ...skill,
      previousSource: storedDir && path.join(storedDir, 'skills', skill.id) === skill.skillPath
        ? path.join(centralPlugins, name, 'skills', skill.id) : undefined
    })) }
  }))
  const bundledSkillPaths = new Map<string, Set<string>>()
  const bundledSourceDirectories = new Set<string>()
  for (const { id, skillPath } of [...bundledEntries.flatMap(([, skills]) => skills),
    ...disabledBundledEntries.flatMap(entry => entry.skills)]) {
    const name = id.toLowerCase()
    const paths = bundledSkillPaths.get(name) ?? new Set<string>()
    paths.add(skillPath)
    bundledSkillPaths.set(name, paths)
    bundledSourceDirectories.add(path.dirname(skillPath))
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
  const centralRoot = await fs.realpath(root)
  const isUnshared = deletionPaths({ centralRoot: root, harnesses })
  const sourceFingerprintCache = new Map<string, Promise<string>>()
  const skillTargetDirectories = await Promise.all(harnesses.map(h =>
    fs.realpath(h.skillsPath).catch((error: NodeJS.ErrnoException) =>
      error.code === 'ENOENT' ? path.resolve(h.skillsPath) : undefined)
  ))

  const compatibilityNotes = harnesses.map(() => ({
    plugin: new Map<string, HarnessCompatibilityNote>(),
    mcp: new Map<string, HarnessCompatibilityNote>()
  }))
  const perHarnessEntries = await Promise.all(
    harnesses.map(async (h, harnessIndex): Promise<Array<[string, Work]>> => {
      const config = h.mcpConfigPath && h.mcpFormat !== 'none'
        ? await readConfig(h).catch(() => null) : undefined
      if (config) h.existingMcpCount = Object.keys(config.servers).length
      if (!h.enabled) return []

      // An incompatibility can still leave managed files that need cleanup.
      function noteIncompatibility(kind: 'plugin' | 'mcp', assetId: string, reason: string) {
        compatibilityNotes[harnessIndex][kind].set(assetId, {
          harnessId: h.id, harnessName: h.name, status: 'unsupported', reason
        })
      }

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
            bundledPluginRemoval?: string,
            requiresPlugin?: string,
            compiledAgentContent?: string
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
              root, id, action, fingerprint, entry, h.mcpFormat, h.pluginFormat, owner, block, bundledPluginRemoval,
              bundledPluginRemoval || requiresPlugin ? sourcePath : undefined, requiresPlugin, compiledAgentContent
            ])
            return [id, { item, harness: h, entry, fingerprint, signature, block, compiledAgentContent, bundledPluginRemoval, requiresPlugin }]
          }
        }
      }

      // A harness may already expose the whole central directory via a junction.
      const targetDir = skillTargetDirectories[harnessIndex]
      const isCentralSkills = targetDir !== undefined && !path.relative(centralSkills, targetDir)
      const relativeSkillTarget = targetDir === undefined ? '' : path.relative(centralRoot, targetDir)
      const canRemoveBundledSkills = targetDir && !isCentralSkills && !bundledSourceDirectories.has(targetDir) &&
        (path.isAbsolute(relativeSkillTarget) || relativeSkillTarget.split(path.sep)[0] === '..') &&
        !skillTargetDirectories.some((dir, index) => index !== harnessIndex && dir === targetDir)

      async function planBundledSkills(pluginPath: string, requiresPlugin: string): Promise<Array<[string, Work]>> {
        if (isCentralSkills) return []
        const bundled = (bundledSkillsByPlugin.get(pluginPath) ?? [])
          .filter(skill => !centralSkillNameSet.has(skill.id.toLowerCase()))
        return Promise.all(bundled.map(async (skill) => {
          const target = path.join(h.skillsPath, skill.id)
          const row = prepare('skill', skill.id, target, skill.skillPath)
          try {
            const result = await inspectSkill(skill.skillPath, target, row.managed, Boolean(h.copySkills), sourceFingerprintCache)
            return row.record(result.action, result.reason, result.fingerprint, undefined, undefined, requiresPlugin)
          } catch {
            return row.record('skip', 'Cannot safely inspect bundled plugin skill.')
          }
        }))
      }

      async function planBundledSkillRemoval(
        skill: { id: string; skillPath: string; previousSource?: string }, reason: string
      ): Promise<[string, Work] | null> {
        if (!canRemoveBundledSkills || centralSkillNameSet.has(skill.id.toLowerCase())) return null
        const target = path.join(h.skillsPath, skill.id)
        const row = prepare('skill', skill.id, target, skill.skillPath)
        const managed = row.managed
        if (!managed) return null
        try {
          // Old ownership records store the result, so only a link to this source or a matching copy proves its origin.
          const linkSource = path.resolve(path.dirname(target), managed.slice(5))
          const matchesSource = managed.startsWith('link:')
            ? !path.relative(skill.skillPath, linkSource) || skill.previousSource && !path.relative(skill.previousSource, linkSource)
            : managed.startsWith('dir:') && bundledSkillPaths.get(skill.id.toLowerCase())?.size === 1 &&
              managed === await fingerprint(skill.skillPath)
          if (!matchesSource) return null
          const removal = await inspectRemoval(target, managed, true)
          return removal ? row.record(removal.action, removal.action === 'remove' ? reason : removal.reason,
            removal.fingerprint, undefined, targetDir) : null
        } catch {
          return row.record('skip', 'Cannot verify ownership of bundled plugin skill.')
        }
      }

      async function planLegacyOpenCodeRemoval(id: string, reason: string): Promise<[string, Work] | undefined> {
        if (h.pluginFormat !== 'opencode' || !h.mcpConfigPath) return undefined
        const row = prepare('plugin', id, h.mcpConfigPath)
        try {
          const change = await inspectLegacyOpenCodeRegistration(h.mcpConfigPath, row.managed)
          if (change) return row.record('remove', `${reason} Remove the adapter’s old "${change.packageName}" registration.`, change.fingerprint)
        } catch (error) {
          return row.record('skip', error instanceof Error ? error.message : 'Cannot safely inspect the legacy OpenCode registration.')
        }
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
                const bundledPaths = bundledSkillPaths.get(name.toLowerCase())
                if (bundledPaths && (row.managed.startsWith('dir:') ||
                    row.managed.startsWith('link:') && bundledPaths.has(path.resolve(h.skillsPath, row.managed.slice(5))))) {
                  return null
                }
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
                  if (agent.definition?.builder) {
                    const compiledAgent = compileAgentForHarness(agent.definition, h.id, agentCompileContext)
                    const result = await inspectCompiledAgent(root, target, compiledAgent.content, row.managed)
                    return row.record(
                      result.action,
                      result.reason,
                      result.fingerprint,
                      undefined,
                      undefined,
                      undefined,
                      compiledAgent.content
                    )
                  }
                  const link = await inspectCentralAgentLink(root, target)
                  if (link) {
                    return link.pointsToActive
                      ? row.record('unchanged', 'Already linked to the central agent.', link.fingerprint)
                      : row.record('skip', 'Linked to the disabled central agent.', link.fingerprint)
                  }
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
                    try {
                      const removal = await inspectDisabledAgentRemoval(root, h, target, row.managed, isUnshared)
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
          const unsupported = new Set<string>()
          const planBundledSkillCleanup = async (pluginRows: Array<[string, Work]>, cleanDisabled: boolean) => {
            const plannedSkills = new Set(pluginRows.filter(([, row]) => row.item.kind === 'skill')
              .map(([, row]) => row.item.assetId.toLowerCase()))
            const removals = await Promise.all([
              ...plugins.filter(plugin => unsupported.has(plugin.pluginPath)).flatMap(plugin =>
                (bundledSkillsByPlugin.get(plugin.pluginPath) ?? [])
                  .filter(skill => !plannedSkills.has(skill.id.toLowerCase()))
                  .map(skill => planBundledSkillRemoval(skill, `Bundled skill from unsupported plugin "${plugin.id}".`))
              ),
              ...(cleanDisabled ? disabledBundledEntries.flatMap(({ name, skills }) => skills
                .filter(skill => !plannedSkills.has(skill.id.toLowerCase()) &&
                  !activeBundledSkillPaths.get(skill.id.toLowerCase())?.has(skill.skillPath))
                .map(skill => planBundledSkillRemoval(skill, `Bundled skill from disabled plugin "${name}".`))) : [])
            ])
            return [...pluginRows, ...removals.filter((r): r is [string, Work] => r !== null)]
          }
          if (h.pluginsPath && h.pluginFormat && h.pluginFormat !== 'none') {
            const targetPluginsDir = await fs.realpath(h.pluginsPath).catch(() => path.resolve(h.pluginsPath!))
            const isCentralPlugins = !path.relative(centralPlugins, targetPluginsDir)
            const sharesSkillsFolder = h.pluginsPath === h.skillsPath
            const unusedPath = unusedPluginsPath(h)
            const unusedCopies = !unusedPath ? [] : (await Promise.all(
              (await fs.readdir(unusedPath).catch(() => [] as string[])).map(async (name): Promise<[string, Work] | null> => {
                const row = prepare('plugin', name, path.join(unusedPath, name))
                if (!row.managed) return null
                const removal = await inspectRemoval(path.join(unusedPath, name), row.managed, true).catch(() => undefined)
                // An edited copy belongs to the user now. It still appears under discovered plugins.
                return removal?.action === 'remove'
                  ? row.record('remove', `Remove the old copy that ${h.name} did not load.`, removal.fingerprint) : null
              })
            )).filter((r): r is [string, Work] => r !== null)
            const [activePluginGroups, disabledPluginGroups] = await Promise.all([
              Promise.all(
                plugins.map(async (plugin): Promise<Array<[string, Work]>> => {
                  const target = path.join(h.pluginsPath!, plugin.id)
                  const row = prepare('plugin', plugin.id, target, plugin.pluginPath)
                  if (h.pluginFormat === 'opencode') {
                    const version = parseSemver(h.versionInfo?.installedVersion ?? '')
                    if (version && version.major !== 2) {
                      unsupported.add(plugin.pluginPath)
                      noteIncompatibility('plugin', plugin.id, 'Automatic plugin linking requires OpenCode V2.')
                      return []
                    }
                    try {
                      const bundle = await contextModeBundle(plugin.pluginPath)
                      const directory = bundle ?? plugin.pluginPath
                      const source = await inspectOpenCodeSource(directory)
                      if (bundle && source && h.mcpConfigPath && await hasContextModeRegistration(h.mcpConfigPath, bundle)) {
                        const registered = prepare('plugin', plugin.id, h.mcpConfigPath, directory)
                          .record('unchanged', 'Context Mode is already registered in OpenCode.', source)
                        return [registered, ...await planBundledSkills(plugin.pluginPath, registered[0])]
                      }
                      if (!source) {
                        unsupported.add(plugin.pluginPath)
                        noteIncompatibility('plugin', plugin.id, unsupportedOpenCodePlugin)
                      }
                      const legacy = await planLegacyOpenCodeRemoval(plugin.id, source
                        ? 'Sync again after removing the old registration to link the native plugin.'
                        : unsupportedOpenCodePlugin)
                      if (legacy) return [legacy]
                      if (!source) {
                        const oldCopy = !isCentralPlugins && row.managed
                          ? await inspectRemoval(target, row.managed, true) : undefined
                        if (oldCopy?.action === 'remove') {
                          return [row.record('remove', `${unsupportedOpenCodePlugin} Remove the adapter’s old plugin files.`, oldCopy.fingerprint)]
                        }
                        if (oldCopy) return [row.record('skip', oldCopy.reason, oldCopy.fingerprint)]
                        return []
                      }
                      const native = prepare('plugin', plugin.id, target, directory)
                      const link = isCentralPlugins
                        ? native.record('unchanged', 'Already in the central plugins directory.', source)
                        : await inspectOpenCodePluginLink(directory, target, native.managed, source)
                          .then(result => native.record(result.action, result.reason, result.fingerprint))
                      if (link[1].item.action === 'conflict' || link[1].item.action === 'skip') return [link]
                      return [link, ...await planBundledSkills(plugin.pluginPath, link[0])]
                    } catch {
                      return [row.record('skip', 'Cannot safely inspect the OpenCode plugin or its target.')]
                    }
                  }
                  if (isCentralPlugins) {
                    return [row.record('unchanged', 'Already in the central plugins directory.')]
                  }
                  if (sharesSkillsFolder && isCentralSkills) {
                    return [row.record('skip', `${h.name} uses the central skills folder directly, so plugins cannot be added to it.`)]
                  }
                  if (sharesSkillsFolder && centralSkillNameSet.has(plugin.id.toLowerCase())) {
                    return [row.record('skip', `A skill named "${plugin.id}" already uses this plugin's folder in ${h.name}.`)]
                  }
                  try {
                    const result = await inspectPlugin(
                      plugin.pluginPath,
                      plugin.id,
                      target,
                      h.pluginFormat!,
                      row.managed
                    )
                    if (result.action === 'unsupported') {
                      unsupported.add(plugin.pluginPath)
                      noteIncompatibility('plugin', plugin.id, result.reason)
                      return []
                    }
                    return [row.record(result.action, result.reason, result.fingerprint)]
                  } catch {
                    return [row.record('skip', 'Cannot safely inspect the plugin or its target.')]
                  }
                })
              ),
              isCentralPlugins && h.pluginFormat !== 'opencode'
                ? Promise.resolve<Array<Array<[string, Work]>>>([])
                : Promise.all(
                    disabledPluginList.map(async (name): Promise<Array<[string, Work]>> => {
                      const records: Array<[string, Work]> = []
                      const legacy = await planLegacyOpenCodeRemoval(name, 'Plugin is disabled centrally.')
                      if (legacy) records.push(legacy)
                      if (isCentralPlugins) return records

                      const target = path.join(h.pluginsPath!, name)
                      const row = prepare('plugin', name, target)
                      if (!row.managed) return records
                      try {
                        const removal = await inspectRemoval(target, row.managed, true)
                        if (removal) {
                          const reason =
                            removal.action === 'remove'
                              ? 'Plugin is disabled centrally.'
                              : 'Keeping an unmanaged or locally modified plugin.'
                          records.push(row.record(removal.action, reason, removal.fingerprint))
                        }
                      } catch {
                        records.push(row.record('skip', 'Cannot verify ownership of disabled plugin.'))
                      }
                      return records
                    })
                  )
            ])
            return planBundledSkillCleanup([...activePluginGroups.flat(), ...disabledPluginGroups.flat(), ...unusedCopies], h.pluginFormat === 'opencode')
          }

          const target = integrationTarget(h)
          const rows: Array<[string, Work]> = []
          const planIntegration = async (id: string, source?: string) => {
            if (!target) return false
            const row = prepare('plugin', id, target, source)
            try {
              const bundle = source && await contextModeBundle(source)
              if (source && !bundle) return false
              const ownServer = h.id !== 'pi' && registry.entries.find(entry => entry.id === 'context-mode')
              if (ownServer) {
                // Already provided by the MCP list, so there is nothing to do or warn about.
                if (source) rows.push(ownServer.enabled
                  ? row.record('unchanged', 'Context Mode is already set up through MCP Servers.')
                  : row.record('skip', 'Context Mode is turned off in MCP Servers. Delete that entry to use the plugin here.'))
                return true
              }
              const plan = await contextIntegration(h, target, bundle, row.managed)
              if (!plan) return false
              const registration = row.record(plan.action, plan.reason, plan.fingerprint)
              registration[1].applyIntegration = plan.apply
              rows.push(registration)
              if (source && h.id !== 'pi' && plan.action !== 'skip') {
                rows.push(...await planBundledSkills(source, registration[0]))
              }
            } catch {
              rows.push(row.record('skip', 'Cannot safely configure Context Mode. Check the release and host settings.'))
            }
            return true
          }
          for (const plugin of plugins) {
            if (await planIntegration(plugin.id, plugin.pluginPath)) continue
            unsupported.add(plugin.pluginPath)
            noteIncompatibility('plugin', plugin.id, 'Harness does not support plugins.')
          }
          if (target) for (const name of disabledPluginList) await planIntegration(name)
          return planBundledSkillCleanup(rows, true)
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
            if (error instanceof McpCompatibilityError) {
              noteIncompatibility('mcp', entry.id, error.message)
            } else {
              mcpEntries.push(row.record('skip', error instanceof Error ? error.message : 'Cannot safely adapt the MCP server.'))
            }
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
    const harnessStates: PluginHarnessConfigState[] = items
      .filter((i) => i.kind === 'plugin' && i.assetId === plugin.id)
      // Clearing out an old copy does not describe the state of the current one.
      .filter((i, _, all) => i.action !== 'remove' || !all.some(o => o.harnessId === i.harnessId && o.action !== 'remove'))
      .map((i) => ({
        harnessId: i.harnessId,
        harnessName: i.harnessName,
        status: pluginWorkStatus[i.action],
        reason: i.reason
      }))
    for (const { plugin: notes } of compatibilityNotes) {
      const note = notes.get(plugin.id)
      if (note) harnessStates.push(note)
    }
    return { ...plugin, harnessStates }
  })
  const mcpCompatibility = compatibilityNotes.flatMap(({ mcp }) =>
    Array.from(mcp, ([assetId, note]) => ({ assetId, ...note }))
  )
  const scan: ScanResult = {
    centralRoot: root, platform: process.platform, harnesses, skills, plugins: pluginsWithState, mcps: registry.entries, repos,
    mcpCompatibility, conflicts: items.filter(i => i.action === 'conflict'), scannedAt: new Date().toISOString()
  }
  return { state, work, scan, items }
}
