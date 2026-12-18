import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { listRepositories, setRepoSkillEnabled } from './gitSources'
import { runGitCommand } from './gitUpdate'
import { markPortableCheckout, portableCheckoutPath, portableRepository, publishPortableCheckout } from './portableCheckout'
import { cleanPortableCheckout } from './applyPortableCheckout'
import { repositoryInputError } from '../../shared/gitUrl'
import { listPluginRepos, setRepoPluginEnabled } from './pluginsStore'
import { preserveImportedEnableState } from './portableEnableState'

export interface ManifestSkillLink {
  skillName: string
  relativePath: string
  disabled?: boolean
}

export interface ManifestSkillRepoEntry {
  slug: string
  url: string
  commitSha?: string
  enabledSkills: ManifestSkillLink[]
}

export interface ManifestPluginLink {
  pluginName: string
  relativePath: string
  disabled?: boolean
}

export interface ManifestPluginRepoEntry {
  slug: string
  url: string
  commitSha?: string
  enabledPlugins: ManifestPluginLink[]
}

export interface ConfigSourcesManifest {
  version: 1
  skillRepos: ManifestSkillRepoEntry[]
  pluginRepos: ManifestPluginRepoEntry[]
}

export interface ConfigRepoStatus {
  isGitRepo: boolean
  remoteUrl: string | null
  branch: string | null
  checkout?: string
  hasManifest: boolean
  totalSkillRepos: number
  totalPluginRepos: number
  missingSkillRepos: ManifestSkillRepoEntry[]
  missingPluginRepos: ManifestPluginRepoEntry[]
  missingSkillLinks: Array<{
    slug: string
    skillName: string
    relativePath: string
    disabled?: boolean
  }>
  missingPluginLinks: Array<{
    slug: string
    pluginName: string
    relativePath: string
    disabled?: boolean
  }>
  needsRestore: boolean
}

export interface ConfigRestoreResult {
  clonedSkillRepos: string[]
  clonedPluginRepos: string[]
  restoredSkillLinks: string[]
  restoredPluginLinks: string[]
  errors: Array<{ target: string; message: string }>
}

export interface ConfigRepoSyncResult {
  ok: boolean
  message: string
  restore?: ConfigRestoreResult
}

export const MANIFEST_FILENAME = 'sources.json'
export const GITIGNORE_BEGIN_MARKER = '# BEGIN harness-config-adapter managed'
export const GITIGNORE_END_MARKER = '# END harness-config-adapter managed'

const ALWAYS_IGNORED_ENTRIES = [
  '.backups/',
  '.adapter-state.json',
  '.sources/',
  '.plugin-sources/'
]

const LOCAL_STATE_ENTRIES = new Set(['.backups', '.adapter-state.json'])
const SCAFFOLD_DIRS = new Set([
  'skills',
  'plugins',
  'agents',
  'instructions',
  '.sources',
  '.plugin-sources',
  '.disabled'
])

function normalizePathForCompare(p: string): string {
  const resolved = path.resolve(p)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

function validateSafeSegment(value: string, label: string): string {
  const clean = value.trim()
  if (!clean || clean.includes('/') || clean.includes('\\') || clean === '.' || clean === '..') {
    throw new Error(`Invalid ${label}: "${value}"`)
  }
  return clean
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p)
    return true
  } catch {
    return false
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

async function removeBrokenSymlinkIfPresent(linkPath: string): Promise<void> {
  const stat = await fs.lstat(linkPath).catch(() => null)
  if (!stat || !stat.isSymbolicLink()) return
  const target = await fs.realpath(linkPath).catch(() => null)
  if (!target) {
    await fs.unlink(linkPath).catch(() => undefined)
  }
}

async function createDirectoryLink(targetPath: string, linkPath: string): Promise<void> {
  await fs.mkdir(path.dirname(linkPath), { recursive: true })
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  await fs.symlink(targetPath, linkPath, linkType)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function parseSkillRepoEntry(raw: unknown): ManifestSkillRepoEntry | null {
  if (!isRecord(raw)) return null
  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : ''
  const url = typeof raw.url === 'string' ? raw.url.trim() : ''
  if (!slug || !url) return null
  const commitSha =
    typeof raw.commitSha === 'string' && raw.commitSha.trim() ? raw.commitSha.trim() : undefined

  const enabledSkills: ManifestSkillLink[] = []
  if (Array.isArray(raw.enabledSkills)) {
    for (const item of raw.enabledSkills) {
      if (!isRecord(item)) continue
      const skillName = typeof item.skillName === 'string' ? item.skillName.trim() : ''
      const relativePath = typeof item.relativePath === 'string' ? item.relativePath.trim() : ''
      if (skillName && relativePath) {
        const disabled = item.disabled === true ? true : undefined
        enabledSkills.push({
          skillName,
          relativePath,
          ...(disabled ? { disabled: true } : {})
        })
      }
    }
  }

  return {
    slug,
    url,
    ...(commitSha ? { commitSha } : {}),
    enabledSkills
  }
}

function parsePluginRepoEntry(raw: unknown): ManifestPluginRepoEntry | null {
  if (!isRecord(raw)) return null
  const slug = typeof raw.slug === 'string' ? raw.slug.trim() : ''
  const url = typeof raw.url === 'string' ? raw.url.trim() : ''
  if (!slug || !url) return null
  const commitSha =
    typeof raw.commitSha === 'string' && raw.commitSha.trim() ? raw.commitSha.trim() : undefined

  const enabledPlugins: ManifestPluginLink[] = []
  if (Array.isArray(raw.enabledPlugins)) {
    for (const item of raw.enabledPlugins) {
      if (!isRecord(item)) continue
      const pluginName = typeof item.pluginName === 'string' ? item.pluginName.trim() : ''
      const relativePath = typeof item.relativePath === 'string' ? item.relativePath.trim() : ''
      if (pluginName && relativePath) {
        const disabled = item.disabled === true ? true : undefined
        enabledPlugins.push({
          pluginName,
          relativePath,
          ...(disabled ? { disabled: true } : {})
        })
      }
    }
  }

  return {
    slug,
    url,
    ...(commitSha ? { commitSha } : {}),
    enabledPlugins
  }
}

export async function readConfigManifest(
  centralRoot: string
): Promise<ConfigSourcesManifest | null> {
  const manifestPath = path.join(centralRoot, MANIFEST_FILENAME)
  try {
    const raw = await fs.readFile(manifestPath, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.version !== 1) return null
    if (!Array.isArray(parsed.skillRepos) || !Array.isArray(parsed.pluginRepos)) return null

    const skillRepos = parsed.skillRepos
      .map(parseSkillRepoEntry)
      .filter((entry): entry is ManifestSkillRepoEntry => entry !== null)
    const pluginRepos = parsed.pluginRepos
      .map(parsePluginRepoEntry)
      .filter((entry): entry is ManifestPluginRepoEntry => entry !== null)

    return {
      version: 1,
      skillRepos,
      pluginRepos
    }
  } catch {
    return null
  }
}

function buildManagedGitignoreBlock(manifest: ConfigSourcesManifest | null): string[] {
  const dynamicLines = new Set<string>()
  if (manifest) {
    for (const repo of manifest.skillRepos) {
      for (const skill of repo.enabledSkills) {
        // Omit trailing slashes so Git ignores both POSIX symlinks and Windows directory junctions.
        dynamicLines.add(`skills/${skill.skillName}`)
        dynamicLines.add(`.disabled/skills/${skill.skillName}`)
      }
    }
    for (const repo of manifest.pluginRepos) {
      for (const plugin of repo.enabledPlugins) {
        dynamicLines.add(`plugins/${plugin.pluginName}`)
        dynamicLines.add(`.disabled/plugins/${plugin.pluginName}`)
      }
    }
  }

  const sortedDynamic = Array.from(dynamicLines).sort((a, b) => a.localeCompare(b))
  return [
    GITIGNORE_BEGIN_MARKER,
    ...ALWAYS_IGNORED_ENTRIES,
    ...sortedDynamic,
    GITIGNORE_END_MARKER
  ]
}

export async function updateManagedGitignore(
  centralRoot: string,
  manifest?: ConfigSourcesManifest | null
): Promise<void> {
  const resolvedManifest = manifest === undefined ? await readConfigManifest(centralRoot) : manifest
  const gitignorePath = path.join(centralRoot, '.gitignore')

  const existingRaw = await fs.readFile(gitignorePath, 'utf8').catch(() => null)
  const next = managedGitignore(existingRaw, resolvedManifest)
  if (existingRaw !== next) await fs.writeFile(gitignorePath, next, 'utf8')
}

export function managedGitignore(existingRaw: string | null, manifest: ConfigSourcesManifest | null) {
  const managedLines = buildManagedGitignoreBlock(manifest)
  if (existingRaw === null || existingRaw.trim().length === 0) {
    return managedLines.join('\n') + '\n'
  }

  const eol = existingRaw.includes('\r\n') ? '\r\n' : '\n'
  const lines = existingRaw.replace(/\r\n/g, '\n').split('\n')
  // Strip single trailing empty element created by a trailing newline
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop()
  }

  const beginIdx = lines.findIndex((line) => line.trim() === GITIGNORE_BEGIN_MARKER)
  const endIdx =
    beginIdx >= 0
      ? lines.findIndex((line, idx) => idx >= beginIdx && line.trim() === GITIGNORE_END_MARKER)
      : -1

  let nextLines: string[]
  if (beginIdx >= 0 && endIdx >= beginIdx) {
    nextLines = [...lines.slice(0, beginIdx), ...managedLines, ...lines.slice(endIdx + 1)]
  } else {
    nextLines = [...lines, '', ...managedLines]
  }

  return nextLines.join(eol) + eol
}

// Never copy embedded access tokens into the manifest or the Settings panel.
function portableRemote(raw: string): string {
  if (!/^(git\+)?https?:\/\//i.test(raw)) return raw
  const url = new URL(raw)
  if (!url.username && !url.password && !url.search && !url.hash) return raw
  url.username = url.password = url.search = url.hash = ''
  return url.toString()
}

export async function buildConfigManifest(centralRoot: string): Promise<ConfigSourcesManifest> {
  const [skillRepoList, pluginRepoList] = await Promise.all([
    listRepositories(centralRoot, true),
    listPluginRepos(centralRoot, true)
  ])

  const skillRepos: ManifestSkillRepoEntry[] = []
  for (const repo of skillRepoList) {
    const url = portableRemote(repo.remoteUrl.trim())
    if (!url) continue

    const enabledSkills: ManifestSkillLink[] = []
    for (const skill of repo.skills) {
      if (!skill.enabled) continue
      const targetDir =
        skill.relativePath === '.' ? repo.repoPath : path.resolve(repo.repoPath, skill.relativePath)
      const realTargetDir = await fs.realpath(targetDir).catch(() => path.resolve(targetDir))
      const normalizedTarget = normalizePathForCompare(realTargetDir)

      const activeTarget = await resolveLinkTarget(
        path.join(centralRoot, 'skills', skill.skillName)
      )
      const disabledTarget = await resolveLinkTarget(
        path.join(centralRoot, '.disabled', 'skills', skill.skillName)
      )

      const isActive =
        activeTarget !== null && normalizePathForCompare(activeTarget) === normalizedTarget
      const isDisabled =
        !isActive &&
        disabledTarget !== null &&
        normalizePathForCompare(disabledTarget) === normalizedTarget

      enabledSkills.push({
        skillName: skill.skillName,
        relativePath: skill.relativePath,
        ...(isDisabled ? { disabled: true } : {})
      })
    }
    enabledSkills.sort((a, b) => a.skillName.localeCompare(b.skillName))

    skillRepos.push({
      slug: repo.slug,
      url,
      ...(repo.commitSha ? { commitSha: repo.commitSha } : {}),
      enabledSkills
    })
  }
  skillRepos.sort((a, b) => a.slug.localeCompare(b.slug))

  const pluginRepos: ManifestPluginRepoEntry[] = []
  for (const repo of pluginRepoList) {
    const url = portableRemote(repo.remoteUrl.trim())
    if (!url) continue

    const enabledPlugins: ManifestPluginLink[] = []
    for (const plugin of repo.plugins) {
      if (!plugin.enabled) continue
      const targetDir =
        plugin.relativePath === '.'
          ? repo.repoPath
          : path.resolve(repo.repoPath, plugin.relativePath)
      const realTargetDir = await fs.realpath(targetDir).catch(() => path.resolve(targetDir))
      const normalizedTarget = normalizePathForCompare(realTargetDir)

      const activeTarget = await resolveLinkTarget(
        path.join(centralRoot, 'plugins', plugin.pluginName)
      )
      const disabledTarget = await resolveLinkTarget(
        path.join(centralRoot, '.disabled', 'plugins', plugin.pluginName)
      )

      const isActive =
        activeTarget !== null && normalizePathForCompare(activeTarget) === normalizedTarget
      const isDisabled =
        !isActive &&
        disabledTarget !== null &&
        normalizePathForCompare(disabledTarget) === normalizedTarget

      enabledPlugins.push({
        pluginName: plugin.pluginName,
        relativePath: plugin.relativePath,
        ...(isDisabled ? { disabled: true } : {})
      })
    }
    enabledPlugins.sort((a, b) => a.pluginName.localeCompare(b.pluginName))

    pluginRepos.push({
      slug: repo.slug,
      url,
      ...(repo.commitSha ? { commitSha: repo.commitSha } : {}),
      enabledPlugins
    })
  }
  pluginRepos.sort((a, b) => a.slug.localeCompare(b.slug))

  const manifest: ConfigSourcesManifest = {
    version: 1,
    skillRepos,
    pluginRepos
  }

  return manifest
}

export async function syncConfigManifest(centralRoot: string): Promise<ConfigSourcesManifest> {
  const manifest = await buildConfigManifest(centralRoot)
  await fs.mkdir(centralRoot, { recursive: true })
  await fs.writeFile(
    path.join(centralRoot, MANIFEST_FILENAME),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  )
  await updateManagedGitignore(centralRoot, manifest)

  return manifest
}

export async function safeSyncConfigManifest(centralRoot: string): Promise<void> {
  try {
    await syncConfigManifest(centralRoot)
  } catch {
    // Best-effort manifest sync must never break core repo operations
  }
}

async function manifestLinkDisabled(root: string, category: 'skills' | 'plugins', name: string,
  target: string, disabled: boolean | undefined, enableState: boolean) {
  if (enableState) return disabled
  const [active, inactive, realTarget] = await Promise.all([
    resolveLinkTarget(path.join(root, category, name)),
    resolveLinkTarget(path.join(root, '.disabled', category, name)),
    fs.realpath(target).catch(() => null)
  ])
  const matches = (link: string | null) => link && realTarget &&
    normalizePathForCompare(link) === normalizePathForCompare(realTarget)
  return !matches(active) && !!matches(inactive)
}

export async function getConfigRepoStatus(centralRoot: string, enableState = true): Promise<ConfigRepoStatus> {
  const { checkout, connected: isGitRepo, separated } = await portableRepository(centralRoot)
  let remoteUrl: string | null = null
  let branch: string | null = null

  if (isGitRepo) {
    const [rawRemote, rawBranch] = await Promise.all([
      runGitCommand(['remote', 'get-url', 'origin'], checkout).catch(() => ''),
      runGitCommand(['symbolic-ref', '--short', 'HEAD'], checkout).catch(() => '')
    ])
    remoteUrl = portableRemote(rawRemote) || null
    branch = rawBranch || null
  }
  const location = separated ? { checkout } : {}

  const manifest = await readConfigManifest(centralRoot)
  if (!manifest) {
    return {
      isGitRepo,
      ...location,
      remoteUrl,
      branch,
      hasManifest: false,
      totalSkillRepos: 0,
      totalPluginRepos: 0,
      missingSkillRepos: [],
      missingPluginRepos: [],
      missingSkillLinks: [],
      missingPluginLinks: [],
      needsRestore: false
    }
  }

  const missingSkillRepos: ManifestSkillRepoEntry[] = []
  const missingSkillLinks: ConfigRepoStatus['missingSkillLinks'] = []

  for (const repo of manifest.skillRepos) {
    const repoPath = path.join(centralRoot, '.sources', repo.slug)
    const repoExists = await pathExists(path.join(repoPath, '.git'))
    if (!repoExists) {
      missingSkillRepos.push(repo)
    }

    for (const skill of repo.enabledSkills) {
      const targetDir =
        skill.relativePath === '.' ? repoPath : path.resolve(repoPath, skill.relativePath)
      const disabled = await manifestLinkDisabled(centralRoot, 'skills', skill.skillName, targetDir, skill.disabled, enableState)
      const linkPath = disabled
        ? path.join(centralRoot, '.disabled', 'skills', skill.skillName)
        : path.join(centralRoot, 'skills', skill.skillName)
      const [realLinkTarget, realTargetDir] = await Promise.all([
        resolveLinkTarget(linkPath),
        fs.realpath(targetDir).catch(() => null)
      ])
      const linked =
        realLinkTarget !== null &&
        realTargetDir !== null &&
        normalizePathForCompare(realLinkTarget) === normalizePathForCompare(realTargetDir) &&
        !(disabled && await matchesSourceLink(path.join(centralRoot, 'skills', skill.skillName), realTargetDir))
      if (!linked) {
        missingSkillLinks.push({
          slug: repo.slug,
          skillName: skill.skillName,
          relativePath: skill.relativePath,
          ...(disabled ? { disabled: true } : {})
        })
      }
    }
  }

  const missingPluginRepos: ManifestPluginRepoEntry[] = []
  const missingPluginLinks: ConfigRepoStatus['missingPluginLinks'] = []

  for (const repo of manifest.pluginRepos) {
    const repoPath = path.join(centralRoot, '.plugin-sources', repo.slug)
    const repoExists = await pathExists(path.join(repoPath, '.git'))
    if (!repoExists) {
      missingPluginRepos.push(repo)
    }

    for (const plugin of repo.enabledPlugins) {
      const targetDir =
        plugin.relativePath === '.' ? repoPath : path.resolve(repoPath, plugin.relativePath)
      const disabled = await manifestLinkDisabled(centralRoot, 'plugins', plugin.pluginName, targetDir, plugin.disabled, enableState)
      const linkPath = disabled
        ? path.join(centralRoot, '.disabled', 'plugins', plugin.pluginName)
        : path.join(centralRoot, 'plugins', plugin.pluginName)
      const [realLinkTarget, realTargetDir] = await Promise.all([
        resolveLinkTarget(linkPath),
        fs.realpath(targetDir).catch(() => null)
      ])
      const linked =
        realLinkTarget !== null &&
        realTargetDir !== null &&
        normalizePathForCompare(realLinkTarget) === normalizePathForCompare(realTargetDir) &&
        !(disabled && await matchesSourceLink(path.join(centralRoot, 'plugins', plugin.pluginName), realTargetDir))
      if (!linked) {
        missingPluginLinks.push({
          slug: repo.slug,
          pluginName: plugin.pluginName,
          relativePath: plugin.relativePath,
          ...(disabled ? { disabled: true } : {})
        })
      }
    }
  }

  const needsRestore =
    missingSkillRepos.length > 0 ||
    missingPluginRepos.length > 0 ||
    missingSkillLinks.length > 0 ||
    missingPluginLinks.length > 0

  return {
    isGitRepo,
    ...location,
    remoteUrl,
    branch,
    hasManifest: true,
    totalSkillRepos: manifest.skillRepos.length,
    totalPluginRepos: manifest.pluginRepos.length,
    missingSkillRepos,
    missingPluginRepos,
    missingSkillLinks,
    missingPluginLinks,
    needsRestore
  }
}

async function cloneWithOptionalPin(
  url: string,
  destPath: string,
  commitSha?: string
): Promise<void> {
  await fs.mkdir(path.dirname(destPath), { recursive: true })
  await runGitCommand(['clone', '--depth', '1', url, destPath])

  if (!commitSha) return
  const currentSha = await runGitCommand(['rev-parse', 'HEAD'], destPath).catch(() => '')
  if (currentSha && currentSha.toLowerCase() === commitSha.toLowerCase()) return

  try {
    await runGitCommand(['fetch', '--depth', '1', 'origin', commitSha], destPath)
    await runGitCommand(['checkout', 'FETCH_HEAD'], destPath)
    return
  } catch {
    // Some remotes / local bare repos disallow fetching arbitrary SHAs directly in shallow mode.
  }

  try {
    await runGitCommand(['fetch', '--unshallow', 'origin'], destPath)
    await runGitCommand(['checkout', commitSha], destPath)
  } catch {
    // Fall back gracefully to the cloned HEAD when the pinned commit is unreachable.
  }
}

async function matchesSourceLink(link: string, target: string) {
  const resolved = await resolveLinkTarget(link)
  return resolved !== null && normalizePathForCompare(resolved) === normalizePathForCompare(target)
}

async function restoreDisabledLink(
  centralRoot: string,
  category: 'skills' | 'plugins',
  repoPath: string,
  relativePath: string,
  itemName: string
): Promise<boolean> {
  const label = category === 'skills' ? 'skill' : 'plugin'
  const cleanName = validateSafeSegment(itemName, `${label} name`)
  const targetDir = relativePath === '.' ? repoPath : path.resolve(repoPath, relativePath)
  const normalizedRepo = path.resolve(repoPath)
  if (targetDir !== normalizedRepo && !targetDir.startsWith(normalizedRepo + path.sep)) {
    throw new Error(`Invalid ${label} path outside repository root.`)
  }

  const disabledLinkPath = path.join(centralRoot, '.disabled', category, cleanName)
  await removeBrokenSymlinkIfPresent(disabledLinkPath)

  const exists = await pathExists(disabledLinkPath)
  const realTarget = await fs.realpath(targetDir).catch(() => targetDir)
  if (exists && !await matchesSourceLink(disabledLinkPath, realTarget)) {
    throw new Error(`Disabled ${label} "${cleanName}" already exists in .disabled/${category}/.`)
  }
  if (!exists) await createDirectoryLink(targetDir, disabledLinkPath)
  const active = path.join(centralRoot, category, cleanName)
  const removeActive = await matchesSourceLink(active, realTarget)
  if (removeActive) await fs.unlink(active)
  return !exists || removeActive
}

export async function restoreFromManifest(centralRoot: string, enableState = true): Promise<ConfigRestoreResult> {
  const result: ConfigRestoreResult = {
    clonedSkillRepos: [],
    clonedPluginRepos: [],
    restoredSkillLinks: [],
    restoredPluginLinks: [],
    errors: []
  }

  const manifest = await readConfigManifest(centralRoot)
  if (!manifest) return result

  for (const repo of manifest.skillRepos) {
    let cleanSlug: string
    try {
      cleanSlug = validateSafeSegment(repo.slug, 'skill repository slug')
    } catch (err) {
      result.errors.push({ target: repo.slug, message: errorMessage(err) })
      continue
    }

    const destPath = path.join(centralRoot, '.sources', cleanSlug)
    if (!(await pathExists(path.join(destPath, '.git')))) {
      try {
        await cloneWithOptionalPin(repo.url, destPath, repo.commitSha)
        result.clonedSkillRepos.push(cleanSlug)
      } catch (err) {
        result.errors.push({ target: cleanSlug, message: errorMessage(err) })
        continue
      }
    }

    for (const skill of repo.enabledSkills) {
      try {
        const cleanSkillName = validateSafeSegment(skill.skillName, 'skill name')
        const targetDir =
          skill.relativePath === '.' ? destPath : path.resolve(destPath, skill.relativePath)
        const disabled = await manifestLinkDisabled(centralRoot, 'skills', cleanSkillName, targetDir, skill.disabled, enableState)
        const expectedLinkPath = disabled
          ? path.join(centralRoot, '.disabled', 'skills', cleanSkillName)
          : path.join(centralRoot, 'skills', cleanSkillName)
        await removeBrokenSymlinkIfPresent(expectedLinkPath)

        const [realLinkTarget, realTargetDir] = await Promise.all([
          resolveLinkTarget(expectedLinkPath),
          fs.realpath(targetDir).catch(() => null)
        ])
        if (
          !disabled &&
          realLinkTarget &&
          realTargetDir &&
          normalizePathForCompare(realLinkTarget) === normalizePathForCompare(realTargetDir)
        ) {
          continue
        }

        if (disabled) {
          if (!await restoreDisabledLink(
            centralRoot,
            'skills',
            destPath,
            skill.relativePath,
            cleanSkillName
          )) continue
        } else {
          await setRepoSkillEnabled(
            centralRoot,
            cleanSlug,
            skill.relativePath,
            cleanSkillName,
            true,
            { skipManifestSync: true }
          )
        }
        result.restoredSkillLinks.push(cleanSkillName)
      } catch (err) {
        result.errors.push({
          target: `${cleanSlug}/${skill.skillName}`,
          message: errorMessage(err)
        })
      }
    }
  }

  for (const repo of manifest.pluginRepos) {
    let cleanSlug: string
    try {
      cleanSlug = validateSafeSegment(repo.slug, 'plugin repository slug')
    } catch (err) {
      result.errors.push({ target: repo.slug, message: errorMessage(err) })
      continue
    }

    const destPath = path.join(centralRoot, '.plugin-sources', cleanSlug)
    if (!(await pathExists(path.join(destPath, '.git')))) {
      try {
        await cloneWithOptionalPin(repo.url, destPath, repo.commitSha)
        result.clonedPluginRepos.push(cleanSlug)
      } catch (err) {
        result.errors.push({ target: cleanSlug, message: errorMessage(err) })
        continue
      }
    }

    for (const plugin of repo.enabledPlugins) {
      try {
        const cleanPluginName = validateSafeSegment(plugin.pluginName, 'plugin name')
        const targetDir =
          plugin.relativePath === '.' ? destPath : path.resolve(destPath, plugin.relativePath)
        const disabled = await manifestLinkDisabled(centralRoot, 'plugins', cleanPluginName, targetDir, plugin.disabled, enableState)
        const expectedLinkPath = disabled
          ? path.join(centralRoot, '.disabled', 'plugins', cleanPluginName)
          : path.join(centralRoot, 'plugins', cleanPluginName)
        await removeBrokenSymlinkIfPresent(expectedLinkPath)

        const [realLinkTarget, realTargetDir] = await Promise.all([
          resolveLinkTarget(expectedLinkPath),
          fs.realpath(targetDir).catch(() => null)
        ])
        if (
          !disabled &&
          realLinkTarget &&
          realTargetDir &&
          normalizePathForCompare(realLinkTarget) === normalizePathForCompare(realTargetDir)
        ) {
          continue
        }

        if (disabled) {
          if (!await restoreDisabledLink(
            centralRoot,
            'plugins',
            destPath,
            plugin.relativePath,
            cleanPluginName
          )) continue
        } else {
          await setRepoPluginEnabled(
            centralRoot,
            cleanSlug,
            plugin.relativePath,
            cleanPluginName,
            true,
            { skipManifestSync: true }
          )
        }
        result.restoredPluginLinks.push(cleanPluginName)
      } catch (err) {
        result.errors.push({
          target: `${cleanSlug}/${plugin.pluginName}`,
          message: errorMessage(err)
        })
      }
    }
  }

  await updateManagedGitignore(centralRoot, manifest)
  return result
}

async function isDirectoryEmptyOfUserFiles(dirPath: string, allowEmptySubdirs: boolean): Promise<boolean> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (entry.isDirectory() && allowEmptySubdirs) {
      const childEmpty = await isDirectoryEmptyOfUserFiles(path.join(dirPath, entry.name), true)
      if (!childEmpty) return false
    } else {
      return false
    }
  }
  return true
}

async function isEmptyMcpsFile(filePath: string): Promise<boolean> {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return false
    const servers = parsed.servers
    return isRecord(servers) && Object.keys(servers).length === 0
  } catch {
    return false
  }
}

async function hasExistingUserContent(centralRoot: string): Promise<boolean> {
  const entries = await fs.readdir(centralRoot, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (LOCAL_STATE_ENTRIES.has(entry.name)) continue
    const fullPath = path.join(centralRoot, entry.name)
    if (entry.isDirectory() && SCAFFOLD_DIRS.has(entry.name)) {
      const empty = await isDirectoryEmptyOfUserFiles(fullPath, entry.name === '.disabled')
      if (!empty) return true
      continue
    }
    if (entry.isFile() && entry.name === 'mcps.json') {
      if (!(await isEmptyMcpsFile(fullPath))) return true
      continue
    }
    return true
  }
  return false
}

async function moveEntry(src: string, dest: string): Promise<void> {
  await fs.mkdir(path.dirname(dest), { recursive: true })
  try {
    await fs.rename(src, dest)
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code
    if (code !== 'EXDEV' && code !== 'EPERM') throw err
    await fs.cp(src, dest, { recursive: true, verbatimSymlinks: true })
    await fs.rm(src, { recursive: true, force: true })
  }
}

function summarizeRestore(prefix: string, restore: ConfigRestoreResult): string {
  const repoCount = restore.clonedSkillRepos.length + restore.clonedPluginRepos.length
  const linkCount = restore.restoredSkillLinks.length + restore.restoredPluginLinks.length
  const parts: string[] = [prefix]
  if (repoCount > 0 || linkCount > 0) {
    parts.push(`Restored ${repoCount} repo(s) and ${linkCount} link(s).`)
  }
  if (restore.errors.length > 0) {
    parts.push(`${restore.errors.length} restore error(s) occurred.`)
  }
  return parts.join(' ')
}

// Clone first, then move the old configuration aside. A failed clone changes nothing, and a
// failed move puts every entry back so the previous configuration stays in place.
async function installClonedRepo(
  centralRoot: string,
  repoUrl: string,
  replace: boolean,
  enableState: boolean,
  separate = false
): Promise<ConfigRestoreResult> {
  const root = await fs.realpath(centralRoot)
  if (separate && root === path.dirname(root)) throw new Error('Choose a configuration directory inside the filesystem root first.')
  const checkout = portableCheckoutPath(root)
  const staging = await fs.mkdtemp(separate ? checkout + '-import-' : path.join(os.tmpdir(), 'hca-config-clone-'))
  const tempDir = path.join(staging, 'live')
  try {
    try {
      await runGitCommand(['clone', '--', repoUrl, tempDir])
    } catch (err: unknown) {
      const detail = /fatal:[^\r\n]*/.exec(errorMessage(err))?.[0]
      throw new Error(
        `Could not clone ${repoUrl}. Check the address and your access, then retry.` +
          (detail ? ` (${detail})` : '')
      )
    }

    const managed = path.join(staging, 'checkout')
    if (separate) {
      await fs.cp(tempDir, managed, { recursive: true, verbatimSymlinks: true })
      if (!await cleanPortableCheckout(managed)) throw new Error('The imported Git checkout is not clean.')
      await markPortableCheckout(managed, root)
    }
    if (!enableState) await preserveImportedEnableState(centralRoot, tempDir)
    const existing = (await fs.readdir(centralRoot)).filter((name) => !LOCAL_STATE_ENTRIES.has(name))
    const cloned = (await fs.readdir(tempDir)).filter((name) => !LOCAL_STATE_ENTRIES.has(name) && (!separate || name !== '.git'))
    const moved: Array<[string, string]> = []
    const move = async (from: string, to: string): Promise<void> => {
      await moveEntry(from, to)
      moved.push([from, to])
    }

    try {
      if (separate && replace) {
        const backups = path.join(root, '.backups')
        await fs.mkdir(backups, { recursive: true })
        const backup = await fs.mkdtemp(path.join(backups, 'pre-switch-checkout-'))
        await move(checkout, path.join(backup, 'checkout'))
      }
      if (replace || (await hasExistingUserContent(centralRoot))) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        const label = replace ? 'pre-switch' : 'pre-clone'
        const backupDir = path.join(centralRoot, '.backups', `${label}-${stamp}`)
        await fs.mkdir(backupDir, { recursive: true })
        for (const name of existing) {
          await move(path.join(centralRoot, name), path.join(backupDir, name))
        }
      } else {
        // Only empty scaffolding is here, so drop it wherever the clone provides its own.
        const clonedNames = new Set(cloned)
        for (const name of existing) {
          if (clonedNames.has(name)) {
            await fs.rm(path.join(centralRoot, name), { recursive: true, force: true })
          }
        }
      }
      for (const name of cloned) {
        await move(path.join(tempDir, name), path.join(centralRoot, name))
      }
      if (separate) await publishPortableCheckout(managed, checkout)
    } catch (err: unknown) {
      for (const [from, to] of moved.reverse()) {
        await moveEntry(to, from).catch(() => undefined)
      }
      throw err
    }
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }

  return restoreFromManifest(centralRoot)
}

export async function cloneConfigRepo(
  centralRoot: string,
  repoUrl: string,
  enableState = true,
  separate = false
): Promise<ConfigRepoSyncResult> {
  const trimmedUrl = repoUrl.trim()
  if (!trimmedUrl) {
    throw new Error('Configuration repository URL is required.')
  }

  await fs.mkdir(centralRoot, { recursive: true })
  if ((await portableRepository(centralRoot)).connected) {
    throw new Error(
      'Central config directory is already a Git repository. Pull updates instead or choose a different directory.'
    )
  }

  const restore = await installClonedRepo(centralRoot, trimmedUrl, false, enableState, separate)
  return {
    ok: restore.errors.length === 0,
    message: summarizeRestore('Cloned configuration repository.', restore),
    restore
  }
}

/**
 * Replaces the connected configuration repository with another one. The current
 * configuration, including its Git history, is kept under .backups/pre-switch-*.
 */
export async function switchConfigRepo(
  centralRoot: string,
  repoUrl: string,
  enableState = true
): Promise<ConfigRepoSyncResult> {
  const trimmedUrl = repoUrl.trim()
  const repository = await portableRepository(centralRoot)
  if (!repository.connected) {
    throw new Error('No configuration repository is connected. Import one instead.')
  }
  const currentUrl = await runGitCommand(
    ['config', '--get', 'remote.origin.url'],
    repository.checkout
  ).catch(() => '')
  const invalid = repositoryInputError(trimmedUrl, currentUrl)
  if (invalid) throw new Error(invalid)

  if (!repository.separated) {
    // The backup must keep its own Git metadata without breaking any other worktree.
    const metadata = await fs.lstat(path.join(repository.root, '.git'))
    const worktrees = await runGitCommand(['worktree', 'list', '--porcelain'], repository.root)
    if (!metadata.isDirectory() || worktrees.split('\n').filter(line => line.startsWith('worktree ')).length !== 1) {
      throw new Error('This Git worktree cannot be backed up safely. Choose a different configuration directory to import the repository.')
    }
  }
  const restore = await installClonedRepo(centralRoot, trimmedUrl, true, enableState, repository.separated)
  return {
    ok: restore.errors.length === 0,
    message: summarizeRestore('Switched configuration repository.', restore),
    restore
  }
}

export async function pullConfigRepo(centralRoot: string): Promise<ConfigRepoSyncResult> {
  if (!(await pathExists(path.join(centralRoot, '.git')))) {
    throw new Error('Central config directory is not a Git repository.')
  }

  const remoteUrl = await runGitCommand(
    ['config', '--get', 'remote.origin.url'],
    centralRoot
  ).catch(() => '')
  if (!remoteUrl) {
    throw new Error('Central config repository has no "origin" remote configured.')
  }

  const pullSummary = await runGitCommand(['pull', '--ff-only'], centralRoot)
  const restore = await restoreFromManifest(centralRoot)
  const prefix = pullSummary || 'Pulled configuration repository updates.'

  return {
    ok: restore.errors.length === 0,
    message: summarizeRestore(prefix, restore),
    restore
  }
}
