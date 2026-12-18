import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'
import { safeSyncConfigManifest } from './configManifest'
import { checkShallowRepoUpdates, gitEnv, pullShallowRepo } from './gitUpdate'

const execFileAsync = promisify(execFile)

export interface DiscoveredRepoSkill {
  /** Slug/folder name used inside <centralRoot>/skills/<skillName> */
  skillName: string
  /** Relative path inside the cloned repo ('.' if repo root itself is a skill) */
  relativePath: string
  /** Display name parsed from SKILL.md frontmatter if present */
  displayName: string
  /** Description parsed from SKILL.md frontmatter if present */
  description: string
  /** Whether this skill is currently linked into <centralRoot>/skills/ */
  enabled: boolean
}

export interface ClonedSourceRepo {
  slug: string
  repoPath: string
  remoteUrl: string
  branch: string
  commitSha: string
  commitShort: string
  lastCommitDate: string
  skills: DiscoveredRepoSkill[]
}

export interface RepoUpdateCheckResult {
  slug: string
  currentSha: string
  remoteSha: string
  hasUpdates: boolean
}

export interface RepoPullResult {
  slug: string
  previousSha: string
  currentSha: string
  updated: boolean
  summary: string
  skills: DiscoveredRepoSkill[]
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'out', '.next', '.vite', '__pycache__'])

async function runGit(args: string[], cwd?: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: gitEnv(),
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  })
  return stdout.trim()
}

export function deriveRepoSlug(repoUrl: string): string {
  const cleaned = repoUrl.trim().replace(/\/+$/, '').replace(/\.git$/i, '')
  const segments = cleaned.split(/[/:]/).filter(Boolean)
  const raw =
    segments.length >= 2
      ? `${segments[segments.length - 2]}-${segments[segments.length - 1]}`
      : segments[segments.length - 1] || 'repo'
  return raw.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'repo'
}

export function parseSkillFrontmatter(markdown: string, fallbackName: string): {
  displayName: string
  description: string
} {
  const match = markdown.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) {
    return { displayName: fallbackName, description: '' }
  }
  const block = match[1]
  const normalize = (val: unknown): string =>
    typeof val === 'string' ? val.replace(/\s+/g, ' ').trim() : ''

  try {
    const parsed = parseYaml(block) as Record<string, unknown> | null
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const displayName = normalize(parsed.name) || fallbackName
      const description = normalize(parsed.description)
      if (displayName || description) {
        return { displayName, description }
      }
    }
  } catch {
    // Fall back to tolerant multi-line extraction when frontmatter has unquoted colons or syntax quirks
  }

  const extractField = (key: string): string => {
    const lines = block.split(/\r?\n/)
    const keyRegex = new RegExp(`^${key}:(.*)$`)
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(keyRegex)
      if (!m) continue
      const inline = m[1].trim()
      const isBlockScalar = /^[>|][+-]?\d*$/.test(inline)
      const parts: string[] = []
      if (inline && !isBlockScalar) {
        parts.push(inline.replace(/^["']|["']$/g, '').trim())
      }
      let j = i + 1
      while (j < lines.length && (/^[ \t]+/.test(lines[j]) || lines[j].trim() === '')) {
        const trimmed = lines[j].trim()
        if (trimmed) parts.push(trimmed)
        j++
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim()
    }
    return ''
  }

  return {
    displayName: extractField('name') || fallbackName,
    description: extractField('description')
  }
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

async function createDirectoryLink(targetPath: string, linkPath: string): Promise<void> {
  await fs.mkdir(path.dirname(linkPath), { recursive: true })
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  await fs.symlink(targetPath, linkPath, linkType)
}

/**
 * Recursively scans a cloned repository for folders containing SKILL.md.
 */
export async function discoverSkillsInRepo(
  centralRoot: string,
  repoPath: string,
  repoSlug: string
): Promise<DiscoveredRepoSkill[]> {
  const skillsDir = path.join(centralRoot, 'skills')
  const discovered: DiscoveredRepoSkill[] = []

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 5) return
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    const hasSkillMd = entries.some(
      (entry) => entry.isFile() && entry.name.toLowerCase() === 'skill.md'
    )

    if (hasSkillMd) {
      const skillMdEntry = entries.find(
        (entry) => entry.isFile() && entry.name.toLowerCase() === 'skill.md'
      )!
      const content = await fs.readFile(path.join(dir, skillMdEntry.name), 'utf8').catch(() => '')
      const rel = path.relative(repoPath, dir) || '.'
      const rawName = rel === '.' ? repoSlug : path.basename(dir)
      const skillName = rawName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
      const { displayName, description } = parseSkillFrontmatter(content, rawName)

      const realSkillDir = await fs.realpath(dir).catch(() => path.resolve(dir))
      const normalizedRealDir = path.resolve(realSkillDir).toLowerCase()
      const activeTarget = await resolveLinkTarget(path.join(skillsDir, skillName))
      const disabledTarget = await resolveLinkTarget(
        path.join(centralRoot, '.disabled', 'skills', skillName)
      )
      const enabled =
        (activeTarget !== null && path.resolve(activeTarget).toLowerCase() === normalizedRealDir) ||
        (disabledTarget !== null &&
          path.resolve(disabledTarget).toLowerCase() === normalizedRealDir)

      discovered.push({
        skillName,
        relativePath: rel.replace(/\\/g, '/'),
        displayName,
        description,
        enabled
      })
      return
    }

    for (const entry of entries) {
      if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) {
        await walk(path.join(dir, entry.name), depth + 1)
      }
    }
  }

  await walk(repoPath, 0)
  return discovered.sort((a, b) => a.skillName.localeCompare(b.skillName))
}

export async function getRepoInfo(
  centralRoot: string,
  slug: string
): Promise<ClonedSourceRepo> {
  const repoPath = path.join(centralRoot, '.sources', slug)
  const [remoteUrl, branch, commitSha, lastCommitDate, skills] = await Promise.all([
    runGit(['config', '--get', 'remote.origin.url'], repoPath).catch(() => ''),
    runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoPath).catch(() => 'main'),
    runGit(['rev-parse', 'HEAD'], repoPath).catch(() => ''),
    runGit(['log', '-1', '--format=%cI'], repoPath).catch(() => ''),
    discoverSkillsInRepo(centralRoot, repoPath, slug)
  ])

  return {
    slug,
    repoPath,
    remoteUrl,
    branch,
    commitSha,
    commitShort: commitSha.slice(0, 7),
    lastCommitDate,
    skills
  }
}

export async function listRepositories(centralRoot: string, readOnly = false): Promise<ClonedSourceRepo[]> {
  const sourcesDir = path.join(centralRoot, '.sources')
  if (!readOnly) await fs.mkdir(sourcesDir, { recursive: true })
  const entries = await fs.readdir(sourcesDir, { withFileTypes: true }).catch(error => {
    if (readOnly && error.code !== 'ENOENT') throw error
    return []
  })
  const repos: ClonedSourceRepo[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const gitDir = path.join(sourcesDir, entry.name, '.git')
    if (!(await pathExists(gitDir))) continue
    repos.push(await getRepoInfo(centralRoot, entry.name))
  }

  return repos.sort((a, b) => a.slug.localeCompare(b.slug))
}

export async function cloneRepository(
  centralRoot: string,
  repoUrl: string,
  customSlug?: string
): Promise<ClonedSourceRepo> {
  const trimmedUrl = repoUrl.trim()
  if (!trimmedUrl) {
    throw new Error('Repository URL is required.')
  }

  const sourcesDir = path.join(centralRoot, '.sources')
  await fs.mkdir(sourcesDir, { recursive: true })

  const slug = customSlug?.trim()
    ? customSlug.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
    : deriveRepoSlug(trimmedUrl)
  const destPath = path.join(sourcesDir, slug)

  if (await pathExists(destPath)) {
    throw new Error(`Repository "${slug}" already exists in .sources/. Pull updates instead.`)
  }

  await runGit(['clone', '--depth', '1', trimmedUrl, destPath])
  const info = await getRepoInfo(centralRoot, slug)
  await safeSyncConfigManifest(centralRoot)
  return info
}

export async function checkRepositoryUpdates(
  centralRoot: string,
  slug: string
): Promise<RepoUpdateCheckResult> {
  const repoPath = path.join(centralRoot, '.sources', slug)
  if (!(await pathExists(repoPath))) {
    throw new Error(`Repository "${slug}" was not found.`)
  }

  const check = await checkShallowRepoUpdates(repoPath)
  return {
    slug,
    currentSha: check.currentSha,
    remoteSha: check.remoteSha,
    hasUpdates: check.hasUpdates
  }
}

export async function fetchAndPullRepository(
  centralRoot: string,
  slug: string
): Promise<RepoPullResult> {
  const repoPath = path.join(centralRoot, '.sources', slug)
  if (!(await pathExists(repoPath))) {
    throw new Error(`Repository "${slug}" was not found.`)
  }

  const result = await pullShallowRepo(repoPath)
  const skills = await discoverSkillsInRepo(centralRoot, repoPath, slug)
  await safeSyncConfigManifest(centralRoot)

  return {
    slug,
    previousSha: result.previousSha,
    currentSha: result.currentSha,
    updated: result.updated,
    summary: result.summary,
    skills
  }
}

export async function setRepoSkillEnabled(
  centralRoot: string,
  slug: string,
  relativeSkillPath: string,
  skillName: string,
  enabled: boolean,
  options?: { skipManifestSync?: boolean }
): Promise<DiscoveredRepoSkill[]> {
  const repoPath = path.join(centralRoot, '.sources', slug)
  const targetDir =
    relativeSkillPath === '.' ? repoPath : path.resolve(repoPath, relativeSkillPath)

  // Ensure target stays within the repo directory
  const normalizedRepo = path.resolve(repoPath)
  if (
    targetDir !== normalizedRepo &&
    !targetDir.startsWith(normalizedRepo + path.sep)
  ) {
    throw new Error('Invalid skill path outside repository root.')
  }

  const skillsDir = path.join(centralRoot, 'skills')
  const disabledSkillsDir = path.join(centralRoot, '.disabled', 'skills')
  await fs.mkdir(skillsDir, { recursive: true })
  const linkPath = path.join(skillsDir, skillName)
  const disabledLinkPath = path.join(disabledSkillsDir, skillName)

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
        return discoverSkillsInRepo(centralRoot, repoPath, slug)
      }
      throw new Error(
        `A skill named "${skillName}" already exists in central skills/. Rename or remove it first.`
      )
    }
    await createDirectoryLink(targetDir, linkPath)
    await updateRepoUnlinkIntent(centralRoot, skillName, false)
  } else {
    for (const p of [linkPath, disabledLinkPath]) {
      if (await pathExists(p)) {
        const stat = await fs.lstat(p)
        if (stat.isSymbolicLink()) {
          await fs.unlink(p)
          await updateRepoUnlinkIntent(centralRoot, skillName, true)
        }
      }
    }
  }

  const skills = await discoverSkillsInRepo(centralRoot, repoPath, slug)
  if (!options?.skipManifestSync) {
    await safeSyncConfigManifest(centralRoot)
  }
  return skills
}

async function updateRepoUnlinkIntent(
  centralRoot: string,
  skillName: string,
  unlinked: boolean
): Promise<void> {
  const filePath = path.join(centralRoot, '.disabled', 'repo-unlinks.json')
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  let data: { version: 1; skills: Record<string, string> } = { version: 1, skills: {} }
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as { version?: number; skills?: Record<string, string> }
    if (parsed && typeof parsed.skills === 'object' && parsed.skills) {
      data = { version: 1, skills: { ...parsed.skills } }
    }
  } catch {
    // fresh file
  }
  if (unlinked) data.skills[skillName] = new Date().toISOString()
  else delete data.skills[skillName]
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

export async function removeRepository(centralRoot: string, slug: string): Promise<void> {
  const repoPath = path.join(centralRoot, '.sources', slug)
  if (!(await pathExists(repoPath))) return

  const realRepoPath = await fs.realpath(repoPath).catch(() => path.resolve(repoPath))
  for (const dir of [
    path.join(centralRoot, 'skills'),
    path.join(centralRoot, '.disabled', 'skills')
  ]) {
    const skillEntries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of skillEntries) {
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
        await updateRepoUnlinkIntent(centralRoot, entry.name, true)
      }
    }
  }

  await fs.rm(repoPath, { recursive: true, force: true })
  await safeSyncConfigManifest(centralRoot)
}
