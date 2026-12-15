import fs from 'node:fs/promises'
import path from 'node:path'
import { ensureCentralRoot } from './localAssets'
import type { InstructionFileSummary } from '../../shared/ipc'

function normalizeInstructionFilename(name: string): string {
  const stripped = name.trim().replace(/\.md$/i, '')
  const slug = stripped
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!slug) throw new Error('Instruction file name must contain letters or numbers.')
  return `${slug}.md`
}

function validateInstructionId(id: string): string {
  const clean = id.trim()
  if (
    !clean ||
    clean.includes('/') ||
    clean.includes('\\') ||
    clean === '.' ||
    clean === '..' ||
    !clean.toLowerCase().endsWith('.md')
  ) {
    throw new Error('Invalid instruction file ID.')
  }
  return clean
}

function extractTitle(markdown: string, filename: string): string {
  const heading = markdown.match(/^#\s+(.+)$/m)
  if (heading?.[1]?.trim()) return heading[1].trim()
  return filename.replace(/\.md$/i, '')
}

async function scanInstructionDir(
  dir: string,
  enabled: boolean
): Promise<InstructionFileSummary[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
  const items: InstructionFileSummary[] = []

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.toLowerCase().endsWith('.md')) {
      continue
    }
    const filePath = path.join(dir, entry.name)
    const content = await fs.readFile(filePath, 'utf8').catch(() => '')
    items.push({
      id: entry.name,
      filename: entry.name,
      title: extractTitle(content, entry.name),
      enabled,
      filePath
    })
  }

  return items
}

export async function listInstructions(centralRoot: string): Promise<InstructionFileSummary[]> {
  await ensureCentralRoot(centralRoot)
  const [enabled, disabled] = await Promise.all([
    scanInstructionDir(path.join(centralRoot, 'instructions'), true),
    scanInstructionDir(path.join(centralRoot, '.disabled', 'instructions'), false)
  ])
  return [...enabled, ...disabled].sort((a, b) => a.filename.localeCompare(b.filename))
}

export async function createInstruction(
  centralRoot: string,
  input: { name: string; content: string }
): Promise<InstructionFileSummary> {
  await ensureCentralRoot(centralRoot)
  const filename = normalizeInstructionFilename(input.name)
  const activePath = path.join(centralRoot, 'instructions', filename)
  const disabledPath = path.join(centralRoot, '.disabled', 'instructions', filename)

  const existsActive = await fs.lstat(activePath).then(() => true, () => false)
  const existsDisabled = await fs.lstat(disabledPath).then(() => true, () => false)
  if (existsActive || existsDisabled) {
    throw new Error(`Instruction file "${filename}" already exists.`)
  }

  const body =
    input.content.trim() ||
    `# ${input.name.trim().replace(/\.md$/i, '')}\n\nAdd global instructions for all enabled harnesses here.`
  await fs.writeFile(activePath, body + '\n', 'utf8')

  return {
    id: filename,
    filename,
    title: extractTitle(body, filename),
    enabled: true,
    filePath: activePath
  }
}

export async function readInstruction(centralRoot: string, instructionId: string): Promise<string> {
  const filename = validateInstructionId(instructionId)
  const activePath = path.join(centralRoot, 'instructions', filename)
  try {
    return await fs.readFile(activePath, 'utf8')
  } catch {
    return fs.readFile(path.join(centralRoot, '.disabled', 'instructions', filename), 'utf8')
  }
}

export async function saveInstruction(
  centralRoot: string,
  instructionId: string,
  content: string
): Promise<void> {
  const filename = validateInstructionId(instructionId)
  const activePath = path.join(centralRoot, 'instructions', filename)
  const activeExists = await fs.lstat(activePath).then(() => true, () => false)
  const targetPath = activeExists
    ? activePath
    : path.join(centralRoot, '.disabled', 'instructions', filename)
  await fs.writeFile(targetPath, content, 'utf8')
}

export async function setInstructionEnabled(
  centralRoot: string,
  instructionId: string,
  enabled: boolean
): Promise<void> {
  const filename = validateInstructionId(instructionId)
  await ensureCentralRoot(centralRoot)

  const activePath = path.join(centralRoot, 'instructions', filename)
  const disabledPath = path.join(centralRoot, '.disabled', 'instructions', filename)

  if (!enabled) {
    const exists = await fs.lstat(activePath).then(() => true, () => false)
    if (!exists) return
    const targetExists = await fs.lstat(disabledPath).then(() => true, () => false)
    if (targetExists) {
      throw new Error(`Disabled instruction "${filename}" already exists.`)
    }
    await fs.rename(activePath, disabledPath)
  } else {
    const exists = await fs.lstat(disabledPath).then(() => true, () => false)
    if (!exists) return
    const targetExists = await fs.lstat(activePath).then(() => true, () => false)
    if (targetExists) {
      throw new Error(`Active instruction "${filename}" already exists.`)
    }
    await fs.rename(disabledPath, activePath)
  }
}

export async function deleteInstruction(
  centralRoot: string,
  instructionId: string
): Promise<void> {
  const filename = validateInstructionId(instructionId)
  for (const targetPath of [
    path.join(centralRoot, 'instructions', filename),
    path.join(centralRoot, '.disabled', 'instructions', filename)
  ]) {
    await fs.rm(targetPath, { force: true }).catch(() => undefined)
  }
}
