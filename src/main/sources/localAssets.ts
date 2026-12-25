import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {
  cleanupDeletedCentralSkill,
  collectCentralSkillTargetPaths
} from '../../core/linking/cleanup'
import type { CustomHarnessDefinition } from '../../shared/ipc'
import { safeSyncConfigManifest } from './configManifest'
import { parseSkillFrontmatter } from './gitSources'

export interface SkillFileEntry {
  relativePath: string
  name: string
  sizeBytes: number
}

export interface CentralSkillSummary {
  id: string
  displayName: string
  description: string
  skillPath: string
  origin: 'local' | 'repo'
  repoSlug?: string
  files?: SkillFileEntry[]
}

const fileOrder = new Intl.Collator(undefined, { sensitivity: 'base' })
const IGNORED_SKILL_ENTRIES = new Set(['.git', 'node_modules', '__pycache__', '.DS_Store'])

async function listSkillFiles(skillDir: string): Promise<SkillFileEntry[]> {
  const files: SkillFileEntry[] = []
  const MAX_FILES = 200
  const MAX_DEPTH = 6

  async function walk(dir: string, relPrefix: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) return
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (files.length >= MAX_FILES) break
      if (IGNORED_SKILL_ENTRIES.has(entry.name)) continue
      const full = path.join(dir, entry.name)
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        await walk(full, rel, depth + 1)
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        const stat = await fs.stat(full).catch(() => null)
        if (!stat) continue
        if (stat.isDirectory()) {
          await walk(full, rel, depth + 1)
        } else if (stat.isFile()) {
          files.push({ relativePath: rel, name: entry.name, sizeBytes: stat.size })
        }
      }
    }
  }

  await walk(skillDir, '', 0)
  return files.sort((a, b) => {
    if (a.relativePath === 'SKILL.md') return -1
    if (b.relativePath === 'SKILL.md') return 1
    return fileOrder.compare(a.relativePath, b.relativePath)
  })
}

export interface CanonicalMcpEntry {
  id: string
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
  enabled: boolean
}

export interface CanonicalMcpFile {
  version: 1
  servers: Record<string, Omit<CanonicalMcpEntry, 'id'>>
}

export function getDefaultCentralRoot(): string {
  return path.join(os.homedir(), '.agents')
}

export async function ensureCentralRoot(centralRoot: string): Promise<void> {
  await fs.mkdir(path.join(centralRoot, 'skills'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, 'instructions'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, 'agents'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, 'plugins'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, '.disabled', 'skills'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, '.disabled', 'instructions'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, '.disabled', 'agents'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, '.disabled', 'plugins'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, '.sources'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, '.plugin-sources'), { recursive: true })
  await fs.mkdir(path.join(centralRoot, '.backups'), { recursive: true })

  const mcpsPath = path.join(centralRoot, 'mcps.json')
  try {
    await fs.access(mcpsPath)
  } catch {
    const initial: CanonicalMcpFile = { version: 1, servers: {} }
    await fs.writeFile(mcpsPath, JSON.stringify(initial, null, 2) + '\n', 'utf8')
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

async function moveSkillEntry(fromPath: string, toPath: string): Promise<void> {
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

async function scanCentralSkillsDir(
  centralRoot: string,
  dir: string,
  includeFiles = true
): Promise<CentralSkillSummary[]> {
  await fs.mkdir(dir, { recursive: true })
  const rawSourcesDir = path.join(centralRoot, '.sources')
  const realSourcesDir = await fs.realpath(rawSourcesDir).catch(() => path.resolve(rawSourcesDir))
  const norm = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)
  const sourcesDir = norm(path.resolve(realSourcesDir))

  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const skills: CentralSkillSummary[] = []

  async function readEntry(entry: typeof entries[number]): Promise<void> {
    if (entry.name.startsWith('.')) return
    const fullPath = path.join(dir, entry.name)

    let origin: 'local' | 'repo' = 'local'
    let repoSlug: string | undefined
    let resolvedDir = fullPath

    if (entry.isSymbolicLink()) {
      const realTarget = await fs.realpath(fullPath).catch(() => null)
      if (!realTarget) return
      const targetStat = await fs.stat(realTarget).catch(() => null)
      if (!targetStat?.isDirectory()) return
      resolvedDir = realTarget
      const normalizedTarget = norm(path.resolve(realTarget))
      if (normalizedTarget.startsWith(sourcesDir + path.sep)) {
        origin = 'repo'
        const relFromSources = path.relative(realSourcesDir, realTarget)
        repoSlug = relFromSources.split(path.sep)[0]
      }
    } else if (!entry.isDirectory()) {
      return
    }

    const skillMdPath = path.join(resolvedDir, 'SKILL.md')
    const content = await fs.readFile(skillMdPath, 'utf8').catch(() => null)
    if (content === null) return
    const { displayName, description } = parseSkillFrontmatter(content, entry.name)
    const files = includeFiles ? await listSkillFiles(resolvedDir) : undefined

    skills.push({
      id: entry.name,
      displayName,
      description,
      skillPath: fullPath,
      origin,
      repoSlug,
      files
    })
  }

  // Bound concurrent directory walks so a large library cannot exhaust file handles.
  let next = 0
  async function worker(): Promise<void> {
    while (next < entries.length) await readEntry(entries[next++])
  }
  await Promise.all(Array.from({ length: Math.min(8, entries.length) }, worker))
  return skills.sort((a, b) => a.id.localeCompare(b.id))
}

export async function listCentralSkills(centralRoot: string, includeFiles = true): Promise<CentralSkillSummary[]> {
  return scanCentralSkillsDir(centralRoot, path.join(centralRoot, 'skills'), includeFiles)
}

export async function createLocalSkill(
  centralRoot: string,
  input: { name: string; description: string; instructions: string }
): Promise<CentralSkillSummary> {
  const slug = input.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')

  if (!slug) {
    throw new Error('Skill name must contain letters or numbers.')
  }

  const skillDir = path.join(centralRoot, 'skills', slug)
  try {
    await fs.lstat(skillDir)
    throw new Error(`Skill "${slug}" already exists.`)
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('already exists')) throw err
  }

  await fs.mkdir(skillDir, { recursive: true })
  const markdown = [
    '---',
    `name: ${slug}`,
    `description: ${input.description.trim() || 'Custom agent skill'}`,
    '---',
    '',
    input.instructions.trim() || `# ${input.name.trim()}\n\nAdd instructions for the agent here.`,
    ''
  ].join('\n')

  await fs.writeFile(path.join(skillDir, 'SKILL.md'), markdown, 'utf8')

  return {
    id: slug,
    displayName: slug,
    description: input.description.trim() || 'Custom agent skill',
    skillPath: skillDir,
    origin: 'local'
  }
}

export async function listDisabledSkills(centralRoot: string): Promise<CentralSkillSummary[]> {
  return scanCentralSkillsDir(centralRoot, path.join(centralRoot, '.disabled', 'skills'))
}

async function recordRepoUnlinkIntent(
  centralRoot: string,
  skillId: string,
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
  if (unlinked) {
    data.skills[skillId] = new Date().toISOString()
  } else {
    delete data.skills[skillId]
  }
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

function validateSkillId(skillId: string): string {
  const clean = skillId.trim()
  if (!clean || clean.includes('/') || clean.includes('\\') || clean === '.' || clean === '..') {
    throw new Error('Invalid skill ID.')
  }
  return clean
}

export async function setSkillEnabled(
  centralRoot: string,
  skillId: string,
  enabled: boolean,
  options?: { skipManifestSync?: boolean }
): Promise<void> {
  const cleanId = validateSkillId(skillId)
  await ensureCentralRoot(centralRoot)

  const activePath = path.join(centralRoot, 'skills', cleanId)
  const disabledPath = path.join(centralRoot, '.disabled', 'skills', cleanId)

  if (!enabled) {
    const stat = await fs.lstat(activePath).catch(() => null)
    if (!stat) return
    const alreadyDisabled = await fs.lstat(disabledPath).then(() => true, () => false)
    if (alreadyDisabled) {
      throw new Error(`Disabled skill "${cleanId}" already exists in .disabled/skills/.`)
    }
    await moveSkillEntry(activePath, disabledPath)
    if (stat.isSymbolicLink()) {
      await recordRepoUnlinkIntent(centralRoot, cleanId, true)
      if (!options?.skipManifestSync) {
        await safeSyncConfigManifest(centralRoot)
      }
    }
  } else {
    const stat = await fs.lstat(disabledPath).catch(() => null)
    if (!stat) return
    const alreadyActive = await fs.lstat(activePath).then(() => true, () => false)
    if (alreadyActive) {
      throw new Error(`An active skill named "${cleanId}" already exists.`)
    }
    await moveSkillEntry(disabledPath, activePath)
    await recordRepoUnlinkIntent(centralRoot, cleanId, false)
    if (stat.isSymbolicLink() && !options?.skipManifestSync) {
      await safeSyncConfigManifest(centralRoot)
    }
  }
}

async function resolveSkillDir(centralRoot: string, skillId: string): Promise<string> {
  const cleanId = validateSkillId(skillId)
  const activeDir = path.join(centralRoot, 'skills', cleanId)
  const activeExists = await fs.lstat(activeDir).then(() => true, () => false)
  if (activeExists) return fs.realpath(activeDir).catch(() => path.resolve(activeDir))
  const disabledDir = path.join(centralRoot, '.disabled', 'skills', cleanId)
  const disabledExists = await fs.lstat(disabledDir).then(() => true, () => false)
  if (disabledExists) return fs.realpath(disabledDir).catch(() => path.resolve(disabledDir))
  throw new Error(`Skill "${cleanId}" was not found.`)
}

async function resolveSkillFilePath(
  centralRoot: string,
  skillId: string,
  relativePath: string
): Promise<string> {
  const skillDir = await resolveSkillDir(centralRoot, skillId)
  const cleanedRel = relativePath.trim().replace(/^[/\\]+/, '')
  if (!cleanedRel) {
    throw new Error('File path is required.')
  }
  const resolvedTarget = path.resolve(skillDir, cleanedRel)
  const normalizedRoot = path.resolve(skillDir)
  if (
    resolvedTarget !== normalizedRoot &&
    !resolvedTarget.toLowerCase().startsWith(normalizedRoot.toLowerCase() + path.sep)
  ) {
    throw new Error('Invalid file path outside skill directory.')
  }
  return resolvedTarget
}

export async function readSkillFile(
  centralRoot: string,
  skillId: string,
  relativePath: string
): Promise<string> {
  const targetPath = await resolveSkillFilePath(centralRoot, skillId, relativePath)
  return fs.readFile(targetPath, 'utf8')
}

export async function saveSkillFile(
  centralRoot: string,
  skillId: string,
  relativePath: string,
  content: string
): Promise<void> {
  const targetPath = await resolveSkillFilePath(centralRoot, skillId, relativePath)
  await fs.writeFile(targetPath, content, 'utf8')
}

export async function readSkillMarkdown(centralRoot: string, skillId: string): Promise<string> {
  const cleanId = validateSkillId(skillId)
  const activePath = path.join(centralRoot, 'skills', cleanId, 'SKILL.md')
  try {
    return await fs.readFile(activePath, 'utf8')
  } catch {
    return fs.readFile(path.join(centralRoot, '.disabled', 'skills', cleanId, 'SKILL.md'), 'utf8')
  }
}

export async function saveSkillMarkdown(
  centralRoot: string,
  skillId: string,
  content: string
): Promise<void> {
  const cleanId = validateSkillId(skillId)
  const activePath = path.join(centralRoot, 'skills', cleanId, 'SKILL.md')
  const activeExists = await fs.lstat(path.dirname(activePath)).then(() => true, () => false)
  const targetPath = activeExists
    ? activePath
    : path.join(centralRoot, '.disabled', 'skills', cleanId, 'SKILL.md')
  await fs.writeFile(targetPath, content, 'utf8')
}

export async function deleteCentralSkill(
  centralRoot: string,
  skillId: string,
  options?: { customHarnesses?: CustomHarnessDefinition[] }
): Promise<void> {
  const cleanId = validateSkillId(skillId)
  const expectedTargets = await collectCentralSkillTargetPaths(centralRoot, cleanId)
  let removedSymlink = false
  for (const targetPath of [
    path.join(centralRoot, 'skills', cleanId),
    path.join(centralRoot, '.disabled', 'skills', cleanId)
  ]) {
    const stat = await fs.lstat(targetPath).catch(() => null)
    if (!stat) continue
    if (stat.isSymbolicLink()) {
      await fs.unlink(targetPath)
      await recordRepoUnlinkIntent(centralRoot, cleanId, true)
      removedSymlink = true
    } else {
      await fs.rm(targetPath, { recursive: true, force: true })
    }
  }
  await cleanupDeletedCentralSkill(
    centralRoot,
    cleanId,
    expectedTargets,
    options?.customHarnesses
  )
  if (removedSymlink) {
    await safeSyncConfigManifest(centralRoot)
  }
}

export async function readCanonicalMcps(centralRoot: string): Promise<CanonicalMcpEntry[]> {
  const mcpsPath = path.join(centralRoot, 'mcps.json')
  try {
    const raw = await fs.readFile(mcpsPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<CanonicalMcpFile>
    const servers = parsed.servers ?? {}
    return Object.entries(servers)
      .map(([id, cfg]) => ({
        id,
        transport: cfg.transport ?? (cfg.url ? 'http' : 'stdio'),
        command: cfg.command,
        args: cfg.args ?? [],
        url: cfg.url,
        env: cfg.env ?? {},
        headers: cfg.headers ?? {},
        enabled: cfg.enabled ?? true
      }))
      .sort((a, b) => a.id.localeCompare(b.id))
  } catch {
    return []
  }
}

export async function saveCanonicalMcp(
  centralRoot: string,
  entry: CanonicalMcpEntry
): Promise<CanonicalMcpEntry[]> {
  await ensureCentralRoot(centralRoot)
  const existing = await readCanonicalMcps(centralRoot)
  const map: Record<string, Omit<CanonicalMcpEntry, 'id'>> = {}
  for (const item of existing) {
    const { id, ...rest } = item
    map[id] = rest
  }
  const cleanId = entry.id.trim().replace(/[^a-zA-Z0-9._-]+/g, '-')
  if (!cleanId) throw new Error('MCP server ID is required.')
  const { id: _unused, ...rest } = entry
  map[cleanId] = rest

  const fileData: CanonicalMcpFile = { version: 1, servers: map }
  await fs.writeFile(
    path.join(centralRoot, 'mcps.json'),
    JSON.stringify(fileData, null, 2) + '\n',
    'utf8'
  )
  return readCanonicalMcps(centralRoot)
}

export async function deleteCanonicalMcp(
  centralRoot: string,
  serverId: string
): Promise<CanonicalMcpEntry[]> {
  const existing = await readCanonicalMcps(centralRoot)
  const map: Record<string, Omit<CanonicalMcpEntry, 'id'>> = {}
  for (const item of existing) {
    if (item.id === serverId) continue
    const { id, ...rest } = item
    map[id] = rest
  }
  const fileData: CanonicalMcpFile = { version: 1, servers: map }
  await fs.writeFile(
    path.join(centralRoot, 'mcps.json'),
    JSON.stringify(fileData, null, 2) + '\n',
    'utf8'
  )
  return readCanonicalMcps(centralRoot)
}
