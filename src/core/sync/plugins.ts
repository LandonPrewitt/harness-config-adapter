import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { PluginFormatKind } from '../../shared/ipc'
import { contextModeBundle } from '../harnesses/contextModeBundle'
import { declarativePluginManifests } from '../harnesses/pluginManifests'
import { inspectOpenCodeSource } from '../harnesses/opencodePlugin'
import { entry, fingerprint, inspectSkill, linkSkill, move, resolveSkill } from '../linking'
import { digest } from '../state/store'

export interface PluginInspection {
  action: 'create' | 'update' | 'unchanged' | 'conflict' | 'unsupported'
  reason: string
  fingerprint: string
}

export interface PluginCommitResult {
  fingerprint: string
  warning?: string
}

export const unsupportedOpenCodePlugin = 'No supported OpenCode V2 server plugin entrypoint was found.'

export async function inspectOpenCodePluginLink(source: string, target: string, managed: string | undefined, sourceFingerprint: string) {
  const check = await inspectSkill(source, target, managed)
  const reason = {
    create: 'Link the native OpenCode plugin to its central source.',
    update: 'Refresh the managed OpenCode plugin link.',
    unchanged: 'Already linked to this OpenCode plugin.',
    conflict: 'The harness has an unmanaged or locally modified plugin.'
  }[check.action]
  return { ...check, reason, fingerprint: digest([check.fingerprint, sourceFingerprint]) }
}

export async function commitOpenCodePluginLink(source: string, target: string, managed?: string,
  resolution?: { backup: string; action: 'adopt' | 'backup-and-replace' }
): Promise<PluginCommitResult> {
  if (!await inspectOpenCodeSource(source)) throw new Error(unsupportedOpenCodePlugin)
  if (resolution?.action === 'adopt') throw new Error('Use Backup & Replace or Keep Local for plugin conflicts.')
  return resolution ? resolveSkill(source, target, resolution.backup, resolution.action) : linkSkill(source, target, managed)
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

async function writeDeterministicJson(filePath: string, data: Record<string, unknown>): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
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
): Promise<{ incompatible?: string }> {
  if (targetFormat === 'none') {
    return { incompatible: 'Harness does not support plugins.' }
  }

  const realSource = await fs.realpath(sourceDir)
  const info = await fs.stat(realSource)
  if (!info.isDirectory()) {
    throw new Error(`Plugin source must be a directory: ${sourceDir}`)
  }

  if (targetFormat === 'opencode') {
    throw new Error('OpenCode plugin registration requires an OpenCode config path.')
  }

  // The repository's top-level manifests refer to build-time files. Its release
  // directory contains the complete runtime with host-specific hooks and servers.
  const bundle = await contextModeBundle(realSource)
  if (bundle && (targetFormat === 'antigravity' || targetFormat === 'cursor')) {
    return { incompatible: 'Context Mode does not support this harness.' }
  }
  if (bundle && ['claude-code', 'codex', 'gemini-cli'].includes(targetFormat)) {
    const native = (await declarativePluginManifests(bundle)).find(m => m.format === targetFormat)
    if (!native || !await isFile(path.join(bundle, 'server.mjs')) || !await isFile(path.join(bundle, 'hook.mjs'))) {
      return { incompatible: 'The Context Mode release is incomplete for this harness.' }
    }
    await fs.cp(bundle, outDir, { recursive: true, filter: async file =>
      path.basename(file) !== '.git' && !(await fs.lstat(file)).isSymbolicLink() })
    if (targetFormat === 'gemini-cli' && bundle !== realSource) {
      // Gemini's checkout-level hooks refer to the nested release. We install it at the extension root.
      const hooks = path.join(realSource, 'hooks', 'hooks.json')
      if (await isFile(hooks) && await fs.realpath(hooks) === hooks) {
        const content = await fs.readFile(hooks, 'utf8')
        await fs.mkdir(path.join(outDir, 'hooks'), { recursive: true })
        await fs.writeFile(path.join(outDir, 'hooks', 'hooks.json'),
          content.replaceAll('plugins/claude-code/hook.mjs', 'hook.mjs'))
      }
    }
    return {}
  }

  let manifestError: unknown
  const manifests = await declarativePluginManifests(realSource, error => { manifestError = error })
  const native = manifests.find(manifest => manifest.format === targetFormat ||
    (targetFormat === 'generic' && manifest.relative === 'plugin.json'))
  if (targetFormat === 'generic' || targetFormat === 'cursor' || (targetFormat === 'codex' && native)) {
    if (!native) {
      if (manifestError) throw manifestError
      return { incompatible: 'No native plugin manifest for this harness was found.' }
    }
    await copyDirFiltered(realSource, outDir, targetFormat === 'generic')
    return {}
  }

  const mcpServers = await extractMcpServers(realSource)
  const hooksFile = await extractHooksFile(realSource)
  const declaresPortableContent = mcpServers || hooksFile || await isDirectory(path.join(realSource, 'skills')) ||
    (targetFormat !== 'antigravity' && await isDirectory(path.join(realSource, 'agents'))) ||
    ((targetFormat === 'antigravity' || targetFormat === 'gemini-cli') &&
      (await extractRulesText(realSource) !== null ||
        (targetFormat === 'antigravity' && await isDirectory(path.join(realSource, 'rules')))))
  if (!native && (!manifests.length || !declaresPortableContent)) {
    if (manifestError) throw manifestError
    return { incompatible: 'No native manifest or supported declarative plugin content for this harness was found.' }
  }
  await fs.mkdir(outDir, { recursive: true })
  const manifest = (native ?? manifests[0])?.manifest
  const meta = {
    name: (typeof manifest?.name === 'string' && manifest.name.trim()) || pluginId,
    description: (typeof manifest?.description === 'string' && manifest.description.trim()) || '',
    version: typeof manifest?.version === 'string' ? manifest.version.trim() : undefined
  }

  if (targetFormat === 'codex') {
    const manifest: Record<string, unknown> = { name: meta.name, description: meta.description }
    if (meta.version) manifest.version = meta.version
    await writeDeterministicJson(path.join(outDir, '.codex-plugin', 'plugin.json'), manifest)
    if (mcpServers) {
      await writeDeterministicJson(path.join(outDir, '.codex-plugin', 'mcp.json'), { mcpServers })
    }
    if (hooksFile) {
      const hooksContent = await fs.readFile(hooksFile, 'utf8')
      await fs.writeFile(path.join(outDir, '.codex-plugin', 'hooks.json'), hooksContent, 'utf8')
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
    if (built.incompatible) {
      return { action: 'unsupported', reason: built.incompatible, fingerprint: current }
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
  if (built.incompatible) {
    await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined)
    throw new Error(built.incompatible)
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
