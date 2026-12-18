import fs from 'node:fs/promises'
import path from 'node:path'
import { deletionPaths, isSafeHarnessAssetPath } from '../../main/sources/discoveredDeletion'
import type { HarnessStatus } from '../../shared/ipc'
import { entry } from '../linking'
import { inspectRemoval } from '../linking/disabled'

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
