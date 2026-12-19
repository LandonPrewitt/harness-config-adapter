import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { deletionPaths, isSafeHarnessAssetPath } from '../../main/sources/discoveredDeletion'
import type { HarnessStatus } from '../../shared/ipc'
import { entry, fingerprint, move, temporaryPath } from '../linking'
import { inspectRemoval } from '../linking/disabled'

function fileDigest(content: string): string {
  return 'file:' + createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex')
}

export async function inspectCompiledAgent(
  root: string,
  target: string,
  compiledContent: string,
  managed?: string
): Promise<{
  action: 'create' | 'update' | 'unchanged' | 'conflict' | 'skip'
  reason: string
  fingerprint: string
}> {
  const expected = fileDigest(compiledContent)
  const current = await fingerprint(target)
  if (current === 'missing') {
    return { action: 'create', reason: 'Agent is missing from the harness.', fingerprint: current }
  }
  if (current === expected) {
    return { action: 'unchanged', reason: 'Translated agent is current.', fingerprint: current }
  }
  const link = await inspectCentralAgentLink(root, target)
  if (link) {
    return link.pointsToActive
      ? { action: 'update', reason: 'Replace symlink with harness-translated agent.', fingerprint: current }
      : { action: 'skip', reason: 'Linked to the disabled central agent.', fingerprint: current }
  }
  if (current === managed) {
    return { action: 'update', reason: 'Refresh translated agent.', fingerprint: current }
  }
  return {
    action: 'conflict',
    reason: 'The harness has an unmanaged or locally modified agent file.',
    fingerprint: current
  }
}

async function writeExclusiveUtf8(target: string, content: string): Promise<string> {
  const data = Buffer.from(content, 'utf8')
  await fs.mkdir(path.dirname(target), { recursive: true })
  const file = await fs.open(target, 'wx')
  try {
    await file.writeFile(data)
  } catch (failure) {
    await fs.unlink(target).catch(() => {})
    throw failure
  } finally {
    await file.close()
  }
  return 'file:' + createHash('sha256').update(data).digest('hex')
}

export async function commitCompiledAgent(
  root: string,
  target: string,
  compiledContent: string,
  managed?: string,
  resolution?: { backup: string; action: 'adopt' | 'backup-and-replace' }
): Promise<{ fingerprint: string; warning?: string }> {
  if (resolution?.action === 'adopt') {
    throw new Error('Edit this agent in Agent Builder or raw Markdown to adopt local changes.')
  }
  const check = await inspectCompiledAgent(root, target, compiledContent, managed)
  if (!resolution) {
    if (check.action === 'conflict' || check.action === 'skip') throw new Error(check.reason)
    if (check.action === 'unchanged') return { fingerprint: check.fingerprint }
    if (check.action === 'create') {
      return { fingerprint: await writeExclusiveUtf8(target, compiledContent) }
    }
  }

  const saved = resolution?.backup ?? temporaryPath(target)
  const hadOriginal = !!(await entry(target))
  if (hadOriginal) await move(target, saved)
  try {
    if (!resolution && (!hadOriginal || (await fingerprint(saved)) !== check.fingerprint)) {
      throw new Error(`Agent changed during sync: ${target}`)
    }
    const nextFingerprint = await writeExclusiveUtf8(target, compiledContent)
    if (!resolution && hadOriginal) {
      await fs.rm(saved, { recursive: true, force: true }).catch(() => undefined)
    }
    return { fingerprint: nextFingerprint }
  } catch (failure) {
    if (hadOriginal) {
      try {
        await move(saved, target)
      } catch (rollback) {
        throw new AggregateError([failure, rollback], `Could not restore agent. Check ${saved}.`)
      }
    }
    throw failure
  }
}

export async function inspectCentralAgentLink(root: string, target: string) {
  if (!(await entry(target))?.isSymbolicLink()) return
  const link = await fs.readlink(target)
  // Resolve the containing directory, not the file: the former active file may be missing.
  const destination = path.isAbsolute(link) ? link : `${path.dirname(target)}${path.sep}${link}`
  const realDir = (dir: string) => fs.realpath(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  const destinationDir = await realDir(path.dirname(destination))
  const matches = async (file: string) => {
    if (!destinationDir) {
      return path.normalize(link) === link && !path.relative(file, destination)
    }
    const dir = await realDir(path.dirname(file))
    return dir !== undefined && !path.relative(path.join(dir, path.basename(file)),
      path.join(destinationDir, path.basename(destination)))
  }

  const name = path.basename(target)
  const active = path.join(root, 'agents', name)
  const disabled = path.join(root, '.disabled', 'agents', name)
  const activeEntry = await entry(active)
  const pointsToActive = await matches(active)
  if (activeEntry?.isFile() && pointsToActive) {
    return { fingerprint: 'link:' + link, disabled: false, pointsToActive }
  }
  if ((await entry(disabled))?.isFile() && (await matches(disabled) || (!activeEntry && pointsToActive))) {
    return { fingerprint: 'link:' + link, disabled: !activeEntry, pointsToActive }
  }
}

export async function inspectDisabledAgentRemoval(
  root: string,
  harness: HarnessStatus,
  target: string,
  managed: string | undefined,
  isUnshared: ReturnType<typeof deletionPaths>
) {
  const name = path.basename(target)
  if (!harness.enabled || !harness.agentsPath || target !== path.join(harness.agentsPath, name) ||
      name.startsWith('.') || !/\.md$/i.test(name)) return
  const link = await inspectCentralAgentLink(root, target)
  if (!link?.disabled && !managed?.startsWith('file:')) return
  if (!(await isSafeHarnessAssetPath(harness, 'agent', target, isUnshared))) return
  if (link?.disabled) {
    return { action: 'remove' as const, fingerprint: link.fingerprint, reason: 'Remove the link to the disabled central agent.' }
  }
  if (managed) return inspectRemoval(target, managed)
}
