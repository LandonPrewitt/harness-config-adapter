import fs from 'node:fs/promises'
import path from 'node:path'
import { ensureCentralRoot } from './localAssets'
import { parseSkillFrontmatter } from './gitSources'
import {
  normalizeBuilderConfig,
  parseAgentDocument,
  serializeAgentDocument
} from '../../shared/agentBuilder'
import type { AgentBuilderConfig, AgentFileSummary } from '../../shared/ipc'

function normalizeAgentFilename(name: string): string {
  const stripped = name.trim().replace(/\.md$/i, '')
  const slug = stripped
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!slug) throw new Error('Agent name must contain letters or numbers.')
  return `${slug}.md`
}

function validateAgentId(id: string): string {
  const clean = id.trim()
  if (
    !clean ||
    clean.includes('/') ||
    clean.includes('\\') ||
    clean === '.' ||
    clean === '..' ||
    !clean.toLowerCase().endsWith('.md')
  ) {
    throw new Error('Invalid agent file ID.')
  }
  return clean
}

async function scanAgentsDir(dir: string, enabled: boolean): Promise<AgentFileSummary[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const items: AgentFileSummary[] = []

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.toLowerCase().endsWith('.md')) {
      continue
    }
    const filePath = path.join(dir, entry.name)
    const content = await fs.readFile(filePath, 'utf8').catch(() => '')
    const fallback = entry.name.replace(/\.md$/i, '')
    const { displayName, description } = parseSkillFrontmatter(content, fallback)
    const parsed = parseAgentDocument(content, fallback)
    items.push({
      id: entry.name,
      filename: entry.name,
      name: parsed.name || displayName,
      description: parsed.description || description,
      enabled,
      filePath,
      ...(parsed.builder ? { builder: parsed.builder } : {})
    })
  }

  return items
}

export async function listAgents(centralRoot: string): Promise<AgentFileSummary[]> {
  await ensureCentralRoot(centralRoot)
  const [enabled, disabled] = await Promise.all([
    scanAgentsDir(path.join(centralRoot, 'agents'), true),
    scanAgentsDir(path.join(centralRoot, '.disabled', 'agents'), false)
  ])
  return [...enabled, ...disabled].sort((a, b) => a.filename.localeCompare(b.filename))
}

export async function createAgent(
  centralRoot: string,
  input: { name: string; description: string; content: string; builder?: AgentBuilderConfig }
): Promise<AgentFileSummary> {
  await ensureCentralRoot(centralRoot)
  const filename = normalizeAgentFilename(input.name)
  const activePath = path.join(centralRoot, 'agents', filename)
  const disabledPath = path.join(centralRoot, '.disabled', 'agents', filename)

  const existsActive = await fs.lstat(activePath).then(() => true, () => false)
  const existsDisabled = await fs.lstat(disabledPath).then(() => true, () => false)
  if (existsActive || existsDisabled) {
    throw new Error(`Agent "${filename}" already exists.`)
  }

  const slug = filename.replace(/\.md$/i, '')
  const description = input.description.trim() || 'Custom subagent configuration'
  const body =
    input.content.trim() || `# ${input.name.trim()}\n\nDefine this agent's role, tools, and instructions.`
  const normalizedBuilder = input.builder ? normalizeBuilderConfig(input.builder) : undefined
  const markdown = normalizedBuilder
    ? serializeAgentDocument({ name: slug, description, body, builder: normalizedBuilder })
    : ['---', `name: ${slug}`, `description: ${description}`, '---', '', body, ''].join('\n')

  await fs.writeFile(activePath, markdown, 'utf8')
  return {
    id: filename,
    filename,
    name: slug,
    description,
    enabled: true,
    filePath: activePath,
    ...(normalizedBuilder ? { builder: normalizedBuilder } : {})
  }
}

export async function readAgent(centralRoot: string, agentId: string): Promise<string> {
  const filename = validateAgentId(agentId)
  const activePath = path.join(centralRoot, 'agents', filename)
  try {
    return await fs.readFile(activePath, 'utf8')
  } catch {
    return fs.readFile(path.join(centralRoot, '.disabled', 'agents', filename), 'utf8')
  }
}

export async function saveAgent(
  centralRoot: string,
  agentId: string,
  content: string
): Promise<void> {
  const filename = validateAgentId(agentId)
  const activePath = path.join(centralRoot, 'agents', filename)
  const activeExists = await fs.lstat(activePath).then(() => true, () => false)
  const targetPath = activeExists
    ? activePath
    : path.join(centralRoot, '.disabled', 'agents', filename)
  await fs.writeFile(targetPath, content, 'utf8')
}

export async function setAgentEnabled(
  centralRoot: string,
  agentId: string,
  enabled: boolean
): Promise<void> {
  const filename = validateAgentId(agentId)
  await ensureCentralRoot(centralRoot)

  const activePath = path.join(centralRoot, 'agents', filename)
  const disabledPath = path.join(centralRoot, '.disabled', 'agents', filename)

  if (!enabled) {
    const exists = await fs.lstat(activePath).then(() => true, () => false)
    if (!exists) return
    const targetExists = await fs.lstat(disabledPath).then(() => true, () => false)
    if (targetExists) throw new Error(`Disabled agent "${filename}" already exists.`)
    await fs.rename(activePath, disabledPath)
  } else {
    const exists = await fs.lstat(disabledPath).then(() => true, () => false)
    if (!exists) return
    const targetExists = await fs.lstat(activePath).then(() => true, () => false)
    if (targetExists) throw new Error(`Active agent "${filename}" already exists.`)
    await fs.rename(disabledPath, activePath)
  }
}

export async function deleteAgent(centralRoot: string, agentId: string): Promise<void> {
  const filename = validateAgentId(agentId)
  for (const targetPath of [
    path.join(centralRoot, 'agents', filename),
    path.join(centralRoot, '.disabled', 'agents', filename)
  ]) {
    await fs.rm(targetPath, { force: true }).catch(() => undefined)
  }
}
