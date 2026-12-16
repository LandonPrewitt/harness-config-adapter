import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { applyEdits, modify, parse as parseJsonc } from 'jsonc-parser'
import type { PluginFormatKind } from '../../shared/ipc'
import { entry, fingerprint, move } from '../linking'

export interface PluginInspection {
  action: 'create' | 'update' | 'unchanged' | 'conflict' | 'skip'
  reason: string
  fingerprint: string
}

export interface PluginCommitResult {
  fingerprint: string
  warning?: string
}

const CODE_EXTS = new Set(['.ts', '.js', '.mjs', '.cjs'])
const CONFIG_FILE_PATTERN = /\.(?:config|test|spec)\.(?:ts|js|mjs|cjs)$/i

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

async function readJsonObject(p: string): Promise<Record<string, unknown> | null> {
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

const SKIP_DEV_DIRS = new Set([
  '.git',
  'node_modules',
  'tests',
  'test',
  'e2e',
  'bench',
  'docs',
  '.github',
  'coverage'
])

async function copyDirFiltered(src: string, dest: string, skipDevDirs = false): Promise<void> {
  await fs.mkdir(path.dirname(dest), { recursive: true })
  await fs.cp(src, dest, {
    recursive: true,
    dereference: true,
    filter: (p) => {
      const base = path.basename(p)
      if (base === '.git') return false
      if (skipDevDirs && SKIP_DEV_DIRS.has(base)) return false
      return true
    }
  })
}

export async function getOpenCodePackageName(sourceDir: string): Promise<string | null> {
  try {
    const realSource = await fs.realpath(sourceDir)
    const pkg = await readJsonObject(path.join(realSource, 'package.json'))
    if (pkg && typeof pkg.name === 'string' && pkg.name.trim() && pkg.private !== true) {
      return pkg.name.trim()
    }
  } catch {
    // Ignore
  }
  return null
}

async function readOpenCodePluginsList(configPath: string): Promise<string[]> {
  const raw = await fs.readFile(configPath, 'utf8').catch(() => '')
  if (!raw.trim()) return []
  const parsed = parseJsonc(raw) as Record<string, unknown> | null
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
  const list = parsed.plugin
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
}

async function writeOpenCodePluginsList(configPath: string, nextList: string[]): Promise<void> {
  await fs.mkdir(path.dirname(configPath), { recursive: true })
  const raw = await fs.readFile(configPath, 'utf8').catch(() => '{}\n')
  const baseText = raw.trim() ? raw : '{}\n'
  const edits = modify(baseText, ['plugin'], nextList.length > 0 ? nextList : undefined, {
    formattingOptions: { tabSize: 2, insertSpaces: true }
  })
  const updated = applyEdits(baseText, edits)
  await fs.writeFile(configPath, updated.endsWith('\n') ? updated : updated + '\n', 'utf8')
}

export async function inspectOpenCodeConfigPlugin(
  pkgName: string,
  configPath: string,
  managed?: string
): Promise<PluginInspection> {
  const desiredFp = `opencode-pkg:${pkgName}`
  const list = await readOpenCodePluginsList(configPath)
  const present = list.includes(pkgName)
  if (present) {
    if (managed === desiredFp) {
      return { action: 'unchanged', reason: `Registered "${pkgName}" in OpenCode config.`, fingerprint: desiredFp }
    }
    return { action: 'unchanged', reason: `"${pkgName}" is already registered in OpenCode config.`, fingerprint: desiredFp }
  }
  return {
    action: 'create',
    reason: `Register npm plugin "${pkgName}" in ${path.basename(configPath)}.`,
    fingerprint: 'missing'
  }
}

export async function commitOpenCodeConfigPlugin(
  pkgName: string,
  configPath: string
): Promise<PluginCommitResult> {
  const list = await readOpenCodePluginsList(configPath)
  if (!list.includes(pkgName)) {
    await writeOpenCodePluginsList(configPath, [...list, pkgName])
  }
  return { fingerprint: `opencode-pkg:${pkgName}` }
}

export async function inspectOpenCodeConfigPluginRemoval(
  configPath: string,
  managed: string
): Promise<{ action: 'remove' | 'skip'; reason: string; fingerprint: string } | undefined> {
  if (!managed.startsWith('opencode-pkg:')) return undefined
  const pkgName = managed.slice('opencode-pkg:'.length)
  const list = await readOpenCodePluginsList(configPath)
  if (!list.includes(pkgName)) return undefined
  return {
    action: 'remove',
    reason: `Plugin is disabled centrally — remove "${pkgName}" from ${path.basename(configPath)}.`,
    fingerprint: managed
  }
}

export async function removeOpenCodeConfigPlugin(configPath: string, managed: string): Promise<void> {
  if (!managed.startsWith('opencode-pkg:')) return
  const pkgName = managed.slice('opencode-pkg:'.length)
  const list = await readOpenCodePluginsList(configPath)
  const filtered = list.filter((p) => p !== pkgName)
  if (filtered.length !== list.length) {
    await writeOpenCodePluginsList(configPath, filtered)
  }
}

async function writeDeterministicJson(filePath: string, data: Record<string, unknown>): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

async function isCodePluginDir(realSource: string): Promise<boolean> {
  if (await isFile(path.join(realSource, 'package.json'))) return true
  const entries = await fs.readdir(realSource, { withFileTypes: true }).catch(() => [])
  return entries.some(
    (e) =>
      e.isFile() &&
      !e.name.startsWith('.') &&
      CODE_EXTS.has(path.extname(e.name).toLowerCase()) &&
      !CONFIG_FILE_PATTERN.test(e.name)
  )
}

interface ExtractedMetadata {
  name: string
  description: string
  version?: string
  raw: Record<string, unknown> | null
}

async function extractMetadata(realSource: string, pluginId: string): Promise<ExtractedMetadata> {
  const candidates = [
    path.join(realSource, '.claude-plugin', 'plugin.json'),
    path.join(realSource, '.antigravity-plugin', 'plugin.json'),
    path.join(realSource, '.gemini-plugin', 'plugin.json'),
    path.join(realSource, 'plugin.json'),
    path.join(realSource, 'gemini-extension.json'),
    path.join(realSource, 'package.json')
  ]
  for (const candidate of candidates) {
    const data = await readJsonObject(candidate)
    if (data) {
      return {
        name: (typeof data.name === 'string' && data.name.trim()) || pluginId,
        description: (typeof data.description === 'string' && data.description.trim()) || '',
        version:
          typeof data.version === 'string' && data.version.trim() ? data.version.trim() : undefined,
        raw: data
      }
    }
  }
  return { name: pluginId, description: '', raw: null }
}

async function extractMcpServers(realSource: string): Promise<Record<string, unknown> | null> {
  for (const candidate of [
    path.join(realSource, 'mcp_config.json'),
    path.join(realSource, '.mcp.json'),
    path.join(realSource, 'gemini-extension.json')
  ]) {
    const data = await readJsonObject(candidate)
    if (!data) continue
    if (data.mcpServers && typeof data.mcpServers === 'object' && !Array.isArray(data.mcpServers)) {
      const servers = data.mcpServers as Record<string, unknown>
      if (Object.keys(servers).length > 0) return servers
    } else if (path.basename(candidate) === '.mcp.json' && Object.keys(data).length > 0) {
      // Some Claude plugins put server entries directly at the top level of .mcp.json
      const firstVal = Object.values(data)[0]
      if (firstVal && typeof firstVal === 'object' && !Array.isArray(firstVal)) {
        return data
      }
    }
  }
  return null
}

async function extractHooksFile(realSource: string): Promise<string | null> {
  const nested = path.join(realSource, 'hooks', 'hooks.json')
  if (await isFile(nested)) return nested
  const root = path.join(realSource, 'hooks.json')
  if (await isFile(root)) return root
  return null
}

async function extractRulesText(realSource: string): Promise<string | null> {
  const candidates = [
    path.join(realSource, 'rules', 'AGENTS.md'),
    path.join(realSource, 'AGENTS.md'),
    path.join(realSource, 'GEMINI.md'),
    path.join(realSource, 'CLAUDE.md')
  ]
  for (const candidate of candidates) {
    if (await isFile(candidate)) {
      return fs.readFile(candidate, 'utf8')
    }
  }
  return null
}

export async function buildAdaptedPlugin(
  sourceDir: string,
  pluginId: string,
  targetFormat: PluginFormatKind,
  outDir: string
): Promise<{ skipped?: string }> {
  if (targetFormat === 'none') {
    return { skipped: 'Harness does not support plugins.' }
  }

  const realSource = await fs.realpath(sourceDir)
  const info = await fs.stat(realSource)
  if (!info.isDirectory()) {
    throw new Error(`Plugin source must be a directory: ${sourceDir}`)
  }

  if (targetFormat === 'opencode') {
    const isCode = await isCodePluginDir(realSource)
    if (!isCode) {
      return {
        skipped: 'OpenCode uses JS/TS code plugins; declarative bundles cannot be adapted automatically.'
      }
    }
    // Copy only top-level JS/TS plugin files (npm packages are registered in opencode.json instead)
    const entries = await fs.readdir(realSource, { withFileTypes: true }).catch(() => [])
    const codeFiles = entries.filter(
      (e) =>
        e.isFile() &&
        !e.name.startsWith('.') &&
        CODE_EXTS.has(path.extname(e.name).toLowerCase()) &&
        !CONFIG_FILE_PATTERN.test(e.name)
    )
    if (codeFiles.length === 0) {
      await copyDirFiltered(realSource, outDir, true)
      return {}
    }
    await fs.mkdir(outDir, { recursive: true })
    for (const file of codeFiles) {
      await fs.copyFile(path.join(realSource, file.name), path.join(outDir, file.name))
    }
    return {}
  }

  if (targetFormat === 'generic') {
    await copyDirFiltered(realSource, outDir, true)
    return {}
  }

  await fs.mkdir(outDir, { recursive: true })
  const meta = await extractMetadata(realSource, pluginId)
  const mcpServers = await extractMcpServers(realSource)
  const hooksFile = await extractHooksFile(realSource)

  if (targetFormat === 'codex') {
    // Prefer native .codex-plugin/ if the repo already ships one
    if (await isDirectory(path.join(realSource, '.codex-plugin'))) {
      await copyDirFiltered(path.join(realSource, '.codex-plugin'), path.join(outDir, '.codex-plugin'))
    } else {
      const manifest: Record<string, unknown> = {
        name: meta.name,
        description: meta.description
      }
      if (meta.version) manifest.version = meta.version
      await writeDeterministicJson(path.join(outDir, '.codex-plugin', 'plugin.json'), manifest)
      if (mcpServers) {
        await writeDeterministicJson(path.join(outDir, '.codex-plugin', 'mcp.json'), { mcpServers })
      }
      if (hooksFile) {
        const hooksContent = await fs.readFile(hooksFile, 'utf8')
        await fs.mkdir(path.join(outDir, '.codex-plugin'), { recursive: true })
        await fs.writeFile(path.join(outDir, '.codex-plugin', 'hooks.json'), hooksContent, 'utf8')
      }
    }
    if (await isDirectory(path.join(realSource, 'skills'))) {
      await copyDirFiltered(path.join(realSource, 'skills'), path.join(outDir, 'skills'))
    }
    if (await isDirectory(path.join(realSource, 'agents'))) {
      await copyDirFiltered(path.join(realSource, 'agents'), path.join(outDir, 'agents'))
    }
    return {}
  }

  if (targetFormat === 'antigravity') {
    // skills/
    if (await isDirectory(path.join(realSource, 'skills'))) {
      await copyDirFiltered(path.join(realSource, 'skills'), path.join(outDir, 'skills'))
    }
    // rules/ or root AGENTS.md / GEMINI.md -> rules/AGENTS.md
    if (await isDirectory(path.join(realSource, 'rules'))) {
      await copyDirFiltered(path.join(realSource, 'rules'), path.join(outDir, 'rules'))
    }
    if (!(await isFile(path.join(outDir, 'rules', 'AGENTS.md')))) {
      const rulesText = await extractRulesText(realSource)
      if (rulesText !== null) {
        await fs.mkdir(path.join(outDir, 'rules'), { recursive: true })
        await fs.writeFile(path.join(outDir, 'rules', 'AGENTS.md'), rulesText, 'utf8')
      }
    }
    // hooks/hooks.json or hooks.json -> root hooks.json
    if (hooksFile) {
      const hooksContent = await fs.readFile(hooksFile, 'utf8')
      await fs.writeFile(path.join(outDir, 'hooks.json'), hooksContent, 'utf8')
    }
    // .mcp.json or gemini-extension.json mcpServers -> root mcp_config.json
    if (mcpServers) {
      await writeDeterministicJson(path.join(outDir, 'mcp_config.json'), { mcpServers })
    }
    // root plugin.json
    const manifest: Record<string, unknown> = {
      name: meta.name,
      description: meta.description
    }
    if (meta.version) manifest.version = meta.version
    await writeDeterministicJson(path.join(outDir, 'plugin.json'), manifest)
    return {}
  }

  if (targetFormat === 'claude-code') {
    // skills/ and agents/
    if (await isDirectory(path.join(realSource, 'skills'))) {
      await copyDirFiltered(path.join(realSource, 'skills'), path.join(outDir, 'skills'))
    }
    if (await isDirectory(path.join(realSource, 'agents'))) {
      await copyDirFiltered(path.join(realSource, 'agents'), path.join(outDir, 'agents'))
    }
    // hooks/ and hooks/hooks.json
    if (await isDirectory(path.join(realSource, 'hooks'))) {
      await copyDirFiltered(path.join(realSource, 'hooks'), path.join(outDir, 'hooks'))
    }
    if (hooksFile && !(await isFile(path.join(outDir, 'hooks', 'hooks.json')))) {
      await fs.mkdir(path.join(outDir, 'hooks'), { recursive: true })
      const hooksContent = await fs.readFile(hooksFile, 'utf8')
      await fs.writeFile(path.join(outDir, 'hooks', 'hooks.json'), hooksContent, 'utf8')
    }
    // .mcp.json
    if (mcpServers) {
      await writeDeterministicJson(path.join(outDir, '.mcp.json'), { mcpServers })
    }
    // .claude-plugin/plugin.json
    const manifest: Record<string, unknown> = {
      name: meta.name,
      description: meta.description
    }
    if (meta.version) manifest.version = meta.version
    await writeDeterministicJson(path.join(outDir, '.claude-plugin', 'plugin.json'), manifest)
    return {}
  }

  if (targetFormat === 'gemini-cli') {
    // skills/, agents/, hooks/
    if (await isDirectory(path.join(realSource, 'skills'))) {
      await copyDirFiltered(path.join(realSource, 'skills'), path.join(outDir, 'skills'))
    }
    if (await isDirectory(path.join(realSource, 'agents'))) {
      await copyDirFiltered(path.join(realSource, 'agents'), path.join(outDir, 'agents'))
    }
    if (await isDirectory(path.join(realSource, 'hooks'))) {
      await copyDirFiltered(path.join(realSource, 'hooks'), path.join(outDir, 'hooks'))
    } else if (hooksFile) {
      await fs.mkdir(path.join(outDir, 'hooks'), { recursive: true })
      const hooksContent = await fs.readFile(hooksFile, 'utf8')
      await fs.writeFile(path.join(outDir, 'hooks', 'hooks.json'), hooksContent, 'utf8')
    }
    // rules/AGENTS.md or AGENTS.md or GEMINI.md -> GEMINI.md
    const geminiMd = await extractRulesText(realSource)
    if (geminiMd !== null) {
      await fs.writeFile(path.join(outDir, 'GEMINI.md'), geminiMd, 'utf8')
    }
    // gemini-extension.json
    const manifest: Record<string, unknown> = {
      name: meta.name,
      version: meta.version || '0.1.0',
      description: meta.description
    }
    if (mcpServers) manifest.mcpServers = mcpServers
    await writeDeterministicJson(path.join(outDir, 'gemini-extension.json'), manifest)
    return {}
  }

  return {}
}

function requireSeparatePaths(...paths: string[]): void {
  paths.forEach((p, index) => {
    paths.forEach((other, otherIndex) => {
      if (index === otherIndex) return
      const distance = path.relative(p, other)
      if (!path.isAbsolute(distance) && distance.split(path.sep)[0] !== '..') {
        throw new Error('Plugin source, target, and backup paths must not overlap.')
      }
    })
  })
}

export async function inspectPlugin(
  sourceDir: string,
  pluginId: string,
  targetPath: string,
  targetFormat: PluginFormatKind,
  managed?: string
): Promise<PluginInspection> {
  requireSeparatePaths(sourceDir, targetPath)
  const current = await fingerprint(targetPath)

  const tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-plugin-inspect-'))
  try {
    const stagedDir = path.join(tempBase, pluginId)
    const built = await buildAdaptedPlugin(sourceDir, pluginId, targetFormat, stagedDir)
    if (built.skipped) {
      return { action: 'skip', reason: built.skipped, fingerprint: current }
    }
    const desired = await fingerprint(stagedDir)
    if (current === 'missing') {
      return { action: 'create', reason: 'Plugin is missing from the harness.', fingerprint: current }
    }
    if (current !== managed) {
      return {
        action: 'conflict',
        reason: 'The harness has an unmanaged or locally modified plugin.',
        fingerprint: current
      }
    }
    if (current === desired) {
      return { action: 'unchanged', reason: 'Managed plugin copy is current.', fingerprint: current }
    }
    return { action: 'update', reason: 'Refresh the managed plugin copy.', fingerprint: current }
  } finally {
    await fs.rm(tempBase, { recursive: true, force: true }).catch(() => undefined)
  }
}

export async function commitPlugin(
  sourceDir: string,
  pluginId: string,
  targetPath: string,
  targetFormat: PluginFormatKind,
  managed?: string,
  resolution?: { backup: string; action: 'adopt' | 'backup-and-replace' }
): Promise<PluginCommitResult> {
  if (resolution?.action === 'adopt') {
    throw new Error('Plugins cannot be adopted from adapted harness copies. Use Backup & Replace or Keep Local.')
  }
  if (resolution) {
    requireSeparatePaths(sourceDir, targetPath, resolution.backup)
  } else {
    requireSeparatePaths(sourceDir, targetPath)
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  const stagedDir = path.join(path.dirname(targetPath), '.plugin-stage-' + randomUUID())
  const built = await buildAdaptedPlugin(sourceDir, pluginId, targetFormat, stagedDir)
  if (built.skipped) {
    await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined)
    throw new Error(built.skipped)
  }

  const existing = await entry(targetPath)
  if (!existing) {
    try {
      await fs.rename(stagedDir, targetPath)
      return { fingerprint: await fingerprint(targetPath) }
    } catch (failure) {
      await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined)
      throw failure
    }
  }

  // Target exists: either managed update or conflict backup-and-replace
  if (!resolution) {
    const liveFp = await fingerprint(targetPath)
    if (liveFp !== managed) {
      await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined)
      throw new Error('The harness has an unmanaged or locally modified plugin.')
    }
  }

  const saved = resolution
    ? resolution.backup
    : path.join(path.dirname(targetPath), '.plugin-prev-' + randomUUID())

  await move(targetPath, saved)
  try {
    await fs.rename(stagedDir, targetPath)
  } catch (failure) {
    await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined)
    try {
      await move(saved, targetPath)
    } catch (rollback) {
      throw new AggregateError(
        [failure, rollback],
        `Could not restore plugin. Check ${saved} and ${targetPath}.`
      )
    }
    throw failure
  }

  let warning: string | undefined
  if (!resolution) {
    try {
      await fs.rm(saved, { recursive: true, force: true })
    } catch {
      warning = `Previous plugin copy retained at ${saved}.`
    }
  }

  return { fingerprint: await fingerprint(targetPath), warning }
}
