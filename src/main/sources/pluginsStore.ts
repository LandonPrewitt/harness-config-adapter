import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { safeSyncConfigManifest } from './configManifest'
import { deriveRepoSlug, parseSkillFrontmatter, type RepoUpdateCheckResult } from './gitSources'
import { checkShallowRepoUpdates, gitEnv, pullShallowRepo } from './gitUpdate'
import { ensureCentralRoot } from './localAssets'

const execFileAsync = promisify(execFile)

export type PluginFormat = 'claude-code' | 'antigravity' | 'gemini-cli' | 'codex' | 'opencode' | 'generic'

export interface PluginBundledItem {
  name: string
  detail?: string
}

export interface PluginBundledContents {
  skills: PluginBundledItem[]
  agents: PluginBundledItem[]
  rules: PluginBundledItem[]
  hooks: PluginBundledItem[]
  mcps: PluginBundledItem[]
  codeModules: PluginBundledItem[]
}

export interface PluginContentsInfo {
  format: PluginFormat
  displayName: string
  description: string
  version?: string
  hasSkills: boolean
  hasAgents: boolean
  hasRules: boolean
  hasHooks: boolean
  hasMcp: boolean
  hasCodePlugin: boolean
  skillCount: number
  agentCount: number
  contents?: PluginBundledContents
}

export interface DiscoveredRepoPlugin extends PluginContentsInfo {
  /** Slug/folder name used inside <centralRoot>/plugins/<pluginName> */
  pluginName: string
  /** Relative path inside the cloned repo ('.' if repo root itself is a plugin) */
  relativePath: string
  /** Whether this plugin is currently linked into <centralRoot>/plugins/ */
  enabled: boolean
}

export interface ClonedPluginRepo {
  slug: string
  repoPath: string
  remoteUrl: string
  branch: string
  commitSha: string
  commitShort: string
  lastCommitDate: string
  plugins: DiscoveredRepoPlugin[]
}

export interface PluginHarnessConfigState {
  harnessId: string
  harnessName: string
  status: 'configured' | 'needs-setup' | 'outdated' | 'conflict' | 'unsupported'
  reason: string
}

export interface CentralPluginSummary extends PluginContentsInfo {
  id: string
  harnessStates?: PluginHarnessConfigState[]
  pluginPath: string
  origin: 'local' | 'repo'
  repoSlug?: string
}

export interface PluginRepoPullResult {
  slug: string
  previousSha: string
  currentSha: string
  updated: boolean
  summary: string
  plugins: DiscoveredRepoPlugin[]
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'out', '.next', '.vite', '__pycache__'])
const CODE_PLUGIN_EXTS = new Set(['.ts', '.js', '.mjs', '.cjs'])
const CONFIG_FILE_PATTERN = /\.(?:config|test|spec)\.(?:ts|js|mjs|cjs)$/i

async function runGit(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: gitEnv(),
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  })
  return stdout.trim()
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p)
    return true
  } catch {
    return false
  }
}

async function isFile(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isFile()
  } catch {
    return false
  }
}

async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isDirectory()
  } catch {
    return false
  }
}

async function readJsonFile(p: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await fs.readFile(p, 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return null
  } catch {
    return null
  }
}

async function resolveLinkTarget(linkPath: string): Promise<string | null> {
  try {
    const stat = await fs.lstat(linkPath)
    if (!stat.isSymbolicLink()) return null
    return await fs.realpath(linkPath)
  } catch {
    return null
  }
}

async function createDirectoryLink(targetPath: string, linkPath: string): Promise<void> {
  await fs.mkdir(path.dirname(linkPath), { recursive: true })
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  await fs.symlink(targetPath, linkPath, linkType)
}

function validatePluginId(pluginId: string): string {
  const clean = pluginId.trim()
  if (!clean || clean.includes('/') || clean.includes('\\') || clean === '.' || clean === '..') {
    throw new Error('Invalid plugin ID.')
  }
  return clean
}

async function updatePluginRepoUnlinkIntent(
  centralRoot: string,
  pluginName: string,
  unlinked: boolean
): Promise<void> {
  const filePath = path.join(centralRoot, '.disabled', 'plugin-repo-unlinks.json')
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  let data: { version: 1; plugins: Record<string, string> } = { version: 1, plugins: {} }
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as { version?: number; plugins?: Record<string, string> }
    if (parsed && typeof parsed.plugins === 'object' && parsed.plugins && !Array.isArray(parsed.plugins)) {
      data = { version: 1, plugins: { ...parsed.plugins } }
    }
  } catch {
    // fresh file
  }
  if (unlinked) data.plugins[pluginName] = new Date().toISOString()
  else delete data.plugins[pluginName]
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

async function hasOpenCodePackageEntry(dirPath: string): Promise<boolean> {
  const pkg = await readJsonFile(path.join(dirPath, 'package.json'))
  if (!pkg) return false
  if ('opencode' in pkg) return true
  const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : []
  if (keywords.some((k) => typeof k === 'string' && k.toLowerCase().includes('opencode'))) {
    return true
  }
  for (const depField of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const deps = pkg[depField]
    if (deps && typeof deps === 'object' && !Array.isArray(deps)) {
      if (Object.keys(deps).some((k) => k.toLowerCase().includes('opencode'))) {
        return true
      }
    }
  }
  const main = typeof pkg.main === 'string' ? pkg.main : typeof pkg.module === 'string' ? pkg.module : ''
  if (main && CODE_PLUGIN_EXTS.has(path.extname(main).toLowerCase())) {
    return true
  }
  return false
}

async function hasRootCodeFiles(dirPath: string): Promise<boolean> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => [])
  return entries.some(
    (entry) =>
      entry.isFile() &&
      !entry.name.startsWith('.') &&
      CODE_PLUGIN_EXTS.has(path.extname(entry.name).toLowerCase()) &&
      !CONFIG_FILE_PATTERN.test(entry.name)
  )
}

async function detectExplicitManifest(dirPath: string): Promise<{
  format: PluginFormat
  manifestPath: string
} | null> {
  const claudeManifest = path.join(dirPath, '.claude-plugin', 'plugin.json')
  if (await isFile(claudeManifest)) {
    return { format: 'claude-code', manifestPath: claudeManifest }
  }
  const agyManifest = path.join(dirPath, '.antigravity-plugin', 'plugin.json')
  if (await isFile(agyManifest)) {
    return { format: 'antigravity', manifestPath: agyManifest }
  }
  const geminiPluginManifest = path.join(dirPath, '.gemini-plugin', 'plugin.json')
  if (await isFile(geminiPluginManifest)) {
    return { format: 'gemini-cli', manifestPath: geminiPluginManifest }
  }
  const geminiExtManifest = path.join(dirPath, 'gemini-extension.json')
  if (await isFile(geminiExtManifest)) {
    return { format: 'gemini-cli', manifestPath: geminiExtManifest }
  }
  const rootPluginManifest = path.join(dirPath, 'plugin.json')
  if (await isFile(rootPluginManifest)) {
    const hasAgyHint =
      (await isFile(path.join(dirPath, 'mcp_config.json'))) ||
      (await isDirectory(path.join(dirPath, 'rules'))) ||
      (await isFile(path.join(dirPath, 'hooks.json')))
    return { format: hasAgyHint ? 'antigravity' : 'generic', manifestPath: rootPluginManifest }
  }
  return null
}

async function listSkillsInPlugin(dirPath: string): Promise<PluginBundledItem[]> {
  const skillsDir = path.join(dirPath, 'skills')
  const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch(() => [])
  const items: PluginBundledItem[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(skillsDir, entry.name)
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      const mdPath = path.join(full, 'SKILL.md')
      if (await isFile(mdPath)) {
        const md = await fs.readFile(mdPath, 'utf8').catch(() => '')
        const parsed = parseSkillFrontmatter(md, entry.name)
        items.push({ name: parsed.displayName || entry.name, detail: parsed.description || undefined })
      }
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      const md = await fs.readFile(full, 'utf8').catch(() => '')
      const parsed = parseSkillFrontmatter(md, entry.name.replace(/\.md$/i, ''))
      items.push({ name: parsed.displayName || entry.name, detail: parsed.description || undefined })
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

async function listAgentsInPlugin(dirPath: string): Promise<PluginBundledItem[]> {
  const agentsDir = path.join(dirPath, 'agents')
  const entries = await fs.readdir(agentsDir, { withFileTypes: true }).catch(() => [])
  const items: PluginBundledItem[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      const md = await fs.readFile(path.join(agentsDir, entry.name), 'utf8').catch(() => '')
      const parsed = parseSkillFrontmatter(md, entry.name.replace(/\.md$/i, ''))
      items.push({ name: parsed.displayName || entry.name, detail: parsed.description || undefined })
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

async function listRulesInPlugin(dirPath: string): Promise<PluginBundledItem[]> {
  const items: PluginBundledItem[] = []
  for (const file of ['AGENTS.md', 'GEMINI.md', 'CLAUDE.md']) {
    if (await isFile(path.join(dirPath, file))) {
      items.push({ name: file, detail: 'Root instruction file' })
    }
  }
  const rulesDir = path.join(dirPath, 'rules')
  const entries = await fs.readdir(rulesDir, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (!e.name.startsWith('.')) {
      items.push({ name: `rules/${e.name}` })
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

async function listHooksInPlugin(dirPath: string): Promise<PluginBundledItem[]> {
  const items: PluginBundledItem[] = []
  const seen = new Set<string>()
  for (const rel of ['hooks.json', path.join('hooks', 'hooks.json')]) {
    const data = await readJsonFile(path.join(dirPath, rel))
    if (!data) continue
    const hooksObj =
      data.hooks && typeof data.hooks === 'object' && !Array.isArray(data.hooks)
        ? (data.hooks as Record<string, unknown>)
        : data
    for (const [eventName, val] of Object.entries(hooksObj)) {
      if (eventName === '$schema' || eventName === 'description' || seen.has(eventName)) continue
      seen.add(eventName)
      const count = Array.isArray(val) ? val.length : 1
      items.push({
        name: eventName,
        detail: `${count} handler${count === 1 ? '' : 's'} (${rel.replace(/\\/g, '/')})`
      })
    }
  }
  if (items.length === 0) {
    const hooksDir = path.join(dirPath, 'hooks')
    const entries = await fs.readdir(hooksDir, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      if (!e.name.startsWith('.')) items.push({ name: `hooks/${e.name}` })
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

async function listMcpsInPlugin(
  dirPath: string,
  manifestData: Record<string, unknown> | null
): Promise<PluginBundledItem[]> {
  const items: PluginBundledItem[] = []
  const seen = new Set<string>()
  const addServer = (id: string, cfg: unknown) => {
    if (seen.has(id)) return
    seen.add(id)
    let detail: string | undefined
    if (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) {
      const obj = cfg as Record<string, unknown>
      if (typeof obj.command === 'string') {
        const args = Array.isArray(obj.args) ? obj.args.map(String).join(' ') : ''
        detail = `${obj.command} ${args}`.trim()
      } else if (typeof obj.url === 'string') {
        detail = obj.url
      }
    }
    items.push({ name: id, detail })
  }

  for (const candidate of [
    path.join(dirPath, 'mcp_config.json'),
    path.join(dirPath, '.mcp.json'),
    path.join(dirPath, 'gemini-extension.json')
  ]) {
    const data = await readJsonFile(candidate)
    if (!data) continue
    if (data.mcpServers && typeof data.mcpServers === 'object' && !Array.isArray(data.mcpServers)) {
      for (const [id, cfg] of Object.entries(data.mcpServers as Record<string, unknown>)) {
        addServer(id, cfg)
      }
    } else if (path.basename(candidate) === '.mcp.json') {
      for (const [id, cfg] of Object.entries(data)) {
        if (cfg && typeof cfg === 'object' && !Array.isArray(cfg)) {
          addServer(id, cfg)
        }
      }
    }
  }
  if (
    manifestData &&
    typeof manifestData.mcpServers === 'object' &&
    manifestData.mcpServers &&
    !Array.isArray(manifestData.mcpServers)
  ) {
    for (const [id, cfg] of Object.entries(manifestData.mcpServers as Record<string, unknown>)) {
      addServer(id, cfg)
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

async function listCodeModulesInPlugin(dirPath: string): Promise<PluginBundledItem[]> {
  const items: PluginBundledItem[] = []
  const pkg = await readJsonFile(path.join(dirPath, 'package.json'))
  if (pkg && typeof pkg.name === 'string' && pkg.name.trim()) {
    items.push({
      name: pkg.name.trim(),
      detail: typeof pkg.version === 'string' ? `npm package v${pkg.version}` : 'npm package'
    })
  }
  const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (
      e.isFile() &&
      !e.name.startsWith('.') &&
      CODE_PLUGIN_EXTS.has(path.extname(e.name).toLowerCase()) &&
      !CONFIG_FILE_PATTERN.test(e.name)
    ) {
      items.push({ name: e.name, detail: 'Plugin script' })
    }
  }
  return items
}

export async function inspectPluginDirectory(
  dirPath: string,
  fallbackName: string
): Promise<PluginContentsInfo> {
  const realDir = await fs.realpath(dirPath).catch(() => path.resolve(dirPath))
  const explicit = await detectExplicitManifest(realDir)
  let format: PluginFormat = explicit?.format ?? 'generic'
  let manifestData: Record<string, unknown> | null = explicit
    ? await readJsonFile(explicit.manifestPath)
    : null

  const hasPkgOpenCode = await hasOpenCodePackageEntry(realDir)
  const hasCodeFiles = await hasRootCodeFiles(realDir)
  const hasPkgJson = await isFile(path.join(realDir, 'package.json'))
  const hasCodePlugin = hasPkgOpenCode || hasCodeFiles || (hasPkgJson && !explicit)

  if (!explicit) {
    if (hasPkgOpenCode || hasCodeFiles) {
      format = 'opencode'
      manifestData = await readJsonFile(path.join(realDir, 'package.json'))
    } else if (hasPkgJson) {
      manifestData = await readJsonFile(path.join(realDir, 'package.json'))
    }
  }

  const [skills, agents, rules, hooks, mcps, codeModules] = await Promise.all([
    listSkillsInPlugin(realDir),
    listAgentsInPlugin(realDir),
    listRulesInPlugin(realDir),
    listHooksInPlugin(realDir),
    listMcpsInPlugin(realDir, manifestData),
    listCodeModulesInPlugin(realDir)
  ])

  const displayName =
    (typeof manifestData?.name === 'string' && manifestData.name.trim()) || fallbackName
  const description =
    (typeof manifestData?.description === 'string' && manifestData.description.trim()) || ''
  const version =
    typeof manifestData?.version === 'string' && manifestData.version.trim()
      ? manifestData.version.trim()
      : undefined

  return {
    format,
    displayName,
    description,
    version,
    hasSkills: skills.length > 0,
    hasAgents: agents.length > 0,
    hasRules: rules.length > 0,
    hasHooks: hooks.length > 0,
    hasMcp: mcps.length > 0,
    hasCodePlugin,
    skillCount: skills.length,
    agentCount: agents.length,
    contents: {
      skills,
      agents,
      rules,
      hooks,
      mcps,
      codeModules
    }
  }
}

/**
 * Recursively scans a cloned plugin repository for plugin directories.
 */
export async function discoverPluginsInRepo(
  centralRoot: string,
  repoPath: string,
  repoSlug: string
): Promise<DiscoveredRepoPlugin[]> {
  const pluginsDir = path.join(centralRoot, 'plugins')
  const discovered: DiscoveredRepoPlugin[] = []
  const usedNames = new Set<string>()

  async function registerPlugin(dir: string): Promise<void> {
    const rel = path.relative(repoPath, dir) || '.'
    const rawName = rel === '.' ? repoSlug : path.basename(dir)
    let pluginName = rawName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || repoSlug
    if (usedNames.has(pluginName)) {
      const parentSlug = path.basename(path.dirname(dir)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
      pluginName = `${parentSlug}-${pluginName}`
    }
    usedNames.add(pluginName)

    const info = await inspectPluginDirectory(dir, rawName)
    const realPluginDir = await fs.realpath(dir).catch(() => path.resolve(dir))
    const normalizedRealDir = path.resolve(realPluginDir).toLowerCase()
    const activeTarget = await resolveLinkTarget(path.join(pluginsDir, pluginName))
    const disabledTarget = await resolveLinkTarget(
      path.join(centralRoot, '.disabled', 'plugins', pluginName)
    )
    const enabled =
      (activeTarget !== null && path.resolve(activeTarget).toLowerCase() === normalizedRealDir) ||
      (disabledTarget !== null && path.resolve(disabledTarget).toLowerCase() === normalizedRealDir)

    discovered.push({
      ...info,
      pluginName,
      relativePath: rel.replace(/\\/g, '/'),
      enabled
    })
  }

  async function walk(dir: string, depth: number): Promise<boolean> {
    if (depth > 5) return false

    // 1. Check for explicit plugin manifests first
    const explicit = await detectExplicitManifest(dir)
    if (explicit) {
      await registerPlugin(dir)
      return true
    }

    // 2. Recurse into subdirectories to discover nested plugins (monorepo support)
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    let foundNested = false
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name)) {
        const childFound = await walk(path.join(dir, entry.name), depth + 1)
        if (childFound) foundNested = true
      }
    }

    if (foundNested) return true

    // 3. If no nested plugins were found, check if this directory itself is an OpenCode JS/TS plugin
    if ((await hasOpenCodePackageEntry(dir)) || (depth <= 1 && (await hasRootCodeFiles(dir)))) {
      await registerPlugin(dir)
      return true
    }

    return false
  }

  await walk(repoPath, 0)
  return discovered.sort((a, b) => a.pluginName.localeCompare(b.pluginName))
}

export async function getPluginRepoInfo(
  centralRoot: string,
  slug: string
): Promise<ClonedPluginRepo> {
  const repoPath = path.join(centralRoot, '.plugin-sources', slug)
  const [remoteUrl, branch, commitSha, lastCommitDate, plugins] = await Promise.all([
    runGit(['config', '--get', 'remote.origin.url'], repoPath).catch(() => ''),
    runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoPath).catch(() => 'main'),
    runGit(['rev-parse', 'HEAD'], repoPath).catch(() => ''),
    runGit(['log', '-1', '--format=%cI'], repoPath).catch(() => ''),
    discoverPluginsInRepo(centralRoot, repoPath, slug)
  ])

  return {
    slug,
    repoPath,
    remoteUrl,
    branch,
    commitSha,
    commitShort: commitSha.slice(0, 7),
    lastCommitDate,
    plugins
  }
}

export async function listPluginRepos(centralRoot: string, readOnly = false): Promise<ClonedPluginRepo[]> {
  const sourcesDir = path.join(centralRoot, '.plugin-sources')
  if (!readOnly) await fs.mkdir(sourcesDir, { recursive: true })
  const entries = await fs.readdir(sourcesDir, { withFileTypes: true }).catch(error => {
    if (readOnly && error.code !== 'ENOENT') throw error
    return []
  })
  const repos: ClonedPluginRepo[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const gitDir = path.join(sourcesDir, entry.name, '.git')
    if (!(await pathExists(gitDir))) continue
    repos.push(await getPluginRepoInfo(centralRoot, entry.name))
  }

  return repos.sort((a, b) => a.slug.localeCompare(b.slug))
}

export async function clonePluginRepo(
  centralRoot: string,
  repoUrl: string,
  customSlug?: string
): Promise<ClonedPluginRepo> {
  const trimmedUrl = repoUrl.trim()
  if (!trimmedUrl) {
    throw new Error('Plugin repository URL is required.')
  }

  const sourcesDir = path.join(centralRoot, '.plugin-sources')
  await fs.mkdir(sourcesDir, { recursive: true })

  const slug = customSlug?.trim()
    ? customSlug.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
    : deriveRepoSlug(trimmedUrl)
  const destPath = path.join(sourcesDir, slug)

  if (await pathExists(destPath)) {
    throw new Error(`Plugin repository "${slug}" already exists in .plugin-sources/. Pull updates instead.`)
  }

  await runGit(['clone', '--depth', '1', trimmedUrl, destPath])
  const info = await getPluginRepoInfo(centralRoot, slug)
  await safeSyncConfigManifest(centralRoot)
  return info
}

export async function checkPluginRepoUpdates(
  centralRoot: string,
  slug: string
): Promise<RepoUpdateCheckResult> {
  const repoPath = path.join(centralRoot, '.plugin-sources', slug)
  if (!(await pathExists(repoPath))) {
    throw new Error(`Plugin repository "${slug}" was not found.`)
  }

  const check = await checkShallowRepoUpdates(repoPath)
  return {
    slug,
    currentSha: check.currentSha,
    remoteSha: check.remoteSha,
    hasUpdates: check.hasUpdates
  }
}

export async function pullPluginRepo(
  centralRoot: string,
  slug: string
): Promise<PluginRepoPullResult> {
  const repoPath = path.join(centralRoot, '.plugin-sources', slug)
  if (!(await pathExists(repoPath))) {
    throw new Error(`Plugin repository "${slug}" was not found.`)
  }

  const result = await pullShallowRepo(repoPath)
  const plugins = await discoverPluginsInRepo(centralRoot, repoPath, slug)
  await safeSyncConfigManifest(centralRoot)

  return {
    slug,
    previousSha: result.previousSha,
    currentSha: result.currentSha,
    updated: result.updated,
    summary: result.summary,
    plugins
  }
}

export async function setRepoPluginEnabled(
  centralRoot: string,
  slug: string,
  relativePath: string,
  pluginName: string,
  enabled: boolean,
  options?: { skipManifestSync?: boolean }
): Promise<DiscoveredRepoPlugin[]> {
  const cleanName = validatePluginId(pluginName)
  const repoPath = path.join(centralRoot, '.plugin-sources', slug)
  const targetDir = relativePath === '.' ? repoPath : path.resolve(repoPath, relativePath)

  const normalizedRepo = path.resolve(repoPath)
  if (targetDir !== normalizedRepo && !targetDir.startsWith(normalizedRepo + path.sep)) {
    throw new Error('Invalid plugin path outside repository root.')
  }

  const pluginsDir = path.join(centralRoot, 'plugins')
  const disabledPluginsDir = path.join(centralRoot, '.disabled', 'plugins')
  await fs.mkdir(pluginsDir, { recursive: true })
  const linkPath = path.join(pluginsDir, cleanName)
  const disabledLinkPath = path.join(disabledPluginsDir, cleanName)

  if (enabled) {
    if (await pathExists(disabledLinkPath)) {
      const disabledStat = await fs.lstat(disabledLinkPath)
      if (disabledStat.isSymbolicLink()) {
        await fs.unlink(disabledLinkPath)
      }
    }
    if (await pathExists(linkPath)) {
      const existingTarget = await resolveLinkTarget(linkPath)
      const realTarget = await fs.realpath(targetDir).catch(() => targetDir)
      if (
        existingTarget &&
        path.resolve(existingTarget).toLowerCase() === path.resolve(realTarget).toLowerCase()
      ) {
        if (!options?.skipManifestSync) {
          await safeSyncConfigManifest(centralRoot)
        }
        return discoverPluginsInRepo(centralRoot, repoPath, slug)
      }
      throw new Error(
        `A plugin named "${cleanName}" already exists in central plugins/. Rename or remove it first.`
      )
    }
    await createDirectoryLink(targetDir, linkPath)
    await updatePluginRepoUnlinkIntent(centralRoot, cleanName, false)
  } else {
    for (const p of [linkPath, disabledLinkPath]) {
      if (await pathExists(p)) {
        const stat = await fs.lstat(p)
        if (stat.isSymbolicLink()) {
          await fs.unlink(p)
          await updatePluginRepoUnlinkIntent(centralRoot, cleanName, true)
        }
      }
    }
  }

  const plugins = await discoverPluginsInRepo(centralRoot, repoPath, slug)
  if (!options?.skipManifestSync) {
    await safeSyncConfigManifest(centralRoot)
  }
  return plugins
}

export async function removePluginRepo(centralRoot: string, slug: string): Promise<void> {
  const repoPath = path.join(centralRoot, '.plugin-sources', slug)
  if (!(await pathExists(repoPath))) return

  const realRepoPath = await fs.realpath(repoPath).catch(() => path.resolve(repoPath))
  for (const dir of [
    path.join(centralRoot, 'plugins'),
    path.join(centralRoot, '.disabled', 'plugins')
  ]) {
    const pluginEntries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of pluginEntries) {
      const linkPath = path.join(dir, entry.name)
      const target = await resolveLinkTarget(linkPath)
      if (
        target &&
        (path.resolve(target).toLowerCase() === path.resolve(realRepoPath).toLowerCase() ||
          path.resolve(target)
            .toLowerCase()
            .startsWith(path.resolve(realRepoPath).toLowerCase() + path.sep))
      ) {
        await fs.unlink(linkPath).catch(() => undefined)
        await updatePluginRepoUnlinkIntent(centralRoot, entry.name, true)
      }
    }
  }

  await fs.rm(repoPath, { recursive: true, force: true })
  await safeSyncConfigManifest(centralRoot)
}

async function scanCentralPluginsDir(
  centralRoot: string,
  dir: string
): Promise<CentralPluginSummary[]> {
  await fs.mkdir(dir, { recursive: true })
  const rawSourcesDir = path.join(centralRoot, '.plugin-sources')
  const realSourcesDir = await fs.realpath(rawSourcesDir).catch(() => path.resolve(rawSourcesDir))
  const norm = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)
  const sourcesDir = norm(path.resolve(realSourcesDir))

  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const plugins: CentralPluginSummary[] = []

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const fullPath = path.join(dir, entry.name)
    const lstat = await fs.lstat(fullPath).catch(() => null)
    if (!lstat) continue

    let origin: 'local' | 'repo' = 'local'
    let repoSlug: string | undefined
    let resolvedDir = fullPath

    if (lstat.isSymbolicLink()) {
      const realTarget = await fs.realpath(fullPath).catch(() => null)
      if (!realTarget) continue
      const targetStat = await fs.stat(realTarget).catch(() => null)
      if (!targetStat?.isDirectory()) continue
      resolvedDir = realTarget
      const normalizedTarget = norm(path.resolve(realTarget))
      if (normalizedTarget.startsWith(sourcesDir + path.sep)) {
        origin = 'repo'
        const relFromSources = path.relative(realSourcesDir, realTarget)
        repoSlug = relFromSources.split(path.sep)[0]
      }
    } else if (!lstat.isDirectory()) {
      continue
    }

    const info = await inspectPluginDirectory(resolvedDir, entry.name)
    plugins.push({
      ...info,
      id: entry.name,
      pluginPath: fullPath,
      origin,
      repoSlug
    })
  }

  return plugins.sort((a, b) => a.id.localeCompare(b.id))
}

export async function listCentralPlugins(centralRoot: string): Promise<CentralPluginSummary[]> {
  return scanCentralPluginsDir(centralRoot, path.join(centralRoot, 'plugins'))
}

export async function listDisabledPlugins(centralRoot: string): Promise<CentralPluginSummary[]> {
  return scanCentralPluginsDir(centralRoot, path.join(centralRoot, '.disabled', 'plugins'))
}

async function movePluginEntry(fromPath: string, toPath: string): Promise<void> {
  const stat = await fs.lstat(fromPath)
  await fs.mkdir(path.dirname(toPath), { recursive: true })
  if (stat.isSymbolicLink()) {
    const target = await resolveLinkTarget(fromPath)
    if (!target) {
      await fs.unlink(fromPath)
      return
    }
    await createDirectoryLink(target, toPath)
    await fs.unlink(fromPath)
    return
  }
  await fs.rename(fromPath, toPath)
}

export async function setCentralPluginEnabled(
  centralRoot: string,
  pluginId: string,
  enabled: boolean,
  options?: { skipManifestSync?: boolean }
): Promise<void> {
  const cleanId = validatePluginId(pluginId)
  await ensureCentralRoot(centralRoot)

  const activePath = path.join(centralRoot, 'plugins', cleanId)
  const disabledPath = path.join(centralRoot, '.disabled', 'plugins', cleanId)

  if (!enabled) {
    const stat = await fs.lstat(activePath).catch(() => null)
    if (!stat) return
    const alreadyDisabled = await fs.lstat(disabledPath).then(() => true, () => false)
    if (alreadyDisabled) {
      throw new Error(`Disabled plugin "${cleanId}" already exists in .disabled/plugins/.`)
    }
    await movePluginEntry(activePath, disabledPath)
    if (stat.isSymbolicLink()) {
      await updatePluginRepoUnlinkIntent(centralRoot, cleanId, true)
      if (!options?.skipManifestSync) {
        await safeSyncConfigManifest(centralRoot)
      }
    }
  } else {
    const stat = await fs.lstat(disabledPath).catch(() => null)
    if (!stat) return
    const alreadyActive = await fs.lstat(activePath).then(() => true, () => false)
    if (alreadyActive) {
      throw new Error(`An active plugin named "${cleanId}" already exists.`)
    }
    await movePluginEntry(disabledPath, activePath)
    await updatePluginRepoUnlinkIntent(centralRoot, cleanId, false)
    if (stat.isSymbolicLink() && !options?.skipManifestSync) {
      await safeSyncConfigManifest(centralRoot)
    }
  }
}

export async function deleteCentralPlugin(centralRoot: string, pluginId: string): Promise<void> {
  const cleanId = validatePluginId(pluginId)
  let removedSymlink = false
  for (const targetPath of [
    path.join(centralRoot, 'plugins', cleanId),
    path.join(centralRoot, '.disabled', 'plugins', cleanId)
  ]) {
    const stat = await fs.lstat(targetPath).catch(() => null)
    if (!stat) continue
    if (stat.isSymbolicLink()) {
      await fs.unlink(targetPath)
      await updatePluginRepoUnlinkIntent(centralRoot, cleanId, true)
      removedSymlink = true
    } else {
      await fs.rm(targetPath, { recursive: true, force: true })
    }
  }
  if (removedSymlink) {
    await safeSyncConfigManifest(centralRoot)
  }
}
