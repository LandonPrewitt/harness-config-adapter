import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { CustomHarnessDefinition } from '../../shared/ipc'
import { BUILT_IN_HARNESSES } from '../harnesses/registry'
import { digest, openState } from '../state/store'
import {
  entry,
  isPathInsideDir,
  normalizeComparablePath,
  realpathWithMissingTail,
  resolveSymlinkDestinations,
  stripWindowsExtendedPrefix
} from './index'
import { inspectRemoval, removeManagedEntry } from './disabled'

export interface HarnessSkillCleanupTarget {
  id: string
  skillsPath: string
  copySkills?: boolean
}

export function listAllHarnessSkillTargets(
  customHarnesses: readonly CustomHarnessDefinition[] = []
): HarnessSkillCleanupTarget[] {
  const home = os.homedir()
  const builtIns = BUILT_IN_HARNESSES.map((spec) => ({
    id: spec.id,
    skillsPath: spec.resolvePaths(home, process.platform).skillsPath,
    copySkills: spec.copySkills
  }))
  const customs = customHarnesses
    .filter((def) => Boolean(def.skillsPath) && path.isAbsolute(def.skillsPath))
    .map((def) => ({
      id: def.id,
      skillsPath: def.skillsPath,
      copySkills: false
    }))
  return [...builtIns, ...customs]
}

export async function collectCentralSkillTargetPaths(
  centralRoot: string,
  skillId: string
): Promise<Set<string>> {
  const targets = new Set<string>()
  const addPath = (p: string): void => {
    targets.add(normalizeComparablePath(p))
  }

  const centralSkillsDir = path.join(centralRoot, 'skills')
  const disabledSkillsDir = path.join(centralRoot, '.disabled', 'skills')
  const sourcesReal = await realpathWithMissingTail(path.join(centralRoot, '.sources'))

  for (const dir of [centralSkillsDir, disabledSkillsDir]) {
    const logicalPath = path.join(dir, skillId)
    addPath(logicalPath)
    const dirReal = await realpathWithMissingTail(dir)
    addPath(path.join(dirReal, skillId))

    const stat = await entry(logicalPath).catch(() => undefined)
    if (stat?.isSymbolicLink()) {
      const destinations = await resolveSymlinkDestinations(logicalPath)
      for (const dest of destinations) {
        if (isPathInsideDir(dest, sourcesReal)) {
          addPath(dest)
        }
      }
    }
  }

  return targets
}

async function managedLinkMatchesTargets(
  target: string,
  managed: string,
  expectedTargets: ReadonlySet<string>
): Promise<boolean> {
  if (!managed.startsWith('link:')) return false
  const cleaned = stripWindowsExtendedPrefix(managed.slice(5))
  const resolved = path.isAbsolute(cleaned)
    ? path.resolve(cleaned)
    : path.resolve(path.dirname(target), cleaned)
  if (expectedTargets.has(normalizeComparablePath(resolved))) return true
  const resolvedReal = await realpathWithMissingTail(resolved)
  return expectedTargets.has(normalizeComparablePath(resolvedReal))
}

export async function cleanupDeletedCentralSkill(
  centralRoot: string,
  skillId: string,
  expectedTargets: ReadonlySet<string>,
  customHarnesses: readonly CustomHarnessDefinition[] = []
): Promise<void> {
  const centralRootReal = await realpathWithMissingTail(centralRoot)
  const state = await openState(centralRoot).catch(() => undefined)
  let stateDirty = false

  const harnesses = listAllHarnessSkillTargets(customHarnesses)

  for (const harness of harnesses) {
    const target = path.join(harness.skillsPath, skillId)
    const stateId = digest([harness.id, 'skill', skillId, target])
    const owner = state?.entries[stateId]

    // Never touch entries when a harness's skills directory points inside centralRoot itself.
    const harnessSkillsReal = await realpathWithMissingTail(harness.skillsPath)
    if (
      isPathInsideDir(harness.skillsPath, centralRoot) ||
      isPathInsideDir(harnessSkillsReal, centralRootReal)
    ) {
      if (state && owner) {
        delete state.entries[stateId]
        stateDirty = true
      }
      continue
    }

    const info = await entry(target).catch(() => undefined)
    if (!info) {
      if (
        state &&
        owner &&
        (!owner.managed?.startsWith('link:') ||
          (await managedLinkMatchesTargets(target, owner.managed, expectedTargets)))
      ) {
        delete state.entries[stateId]
        stateDirty = true
      }
      continue
    }

    if (info.isSymbolicLink()) {
      const rawLink = await fs.readlink(target).catch(() => undefined)
      if (!rawLink) continue
      const destinations = await resolveSymlinkDestinations(target)
      const matchesCentral = destinations.some((dest) =>
        expectedTargets.has(normalizeComparablePath(dest))
      )
      if (!matchesCentral) continue

      try {
        await removeManagedEntry(target, 'link:' + rawLink, false)
        if (state && owner) {
          delete state.entries[stateId]
          stateDirty = true
        }
      } catch {
        // Keep going so one inaccessible harness never blocks cleaning up other harnesses.
      }
      continue
    }

    const managed = owner?.managed
    const allowManagedDir = Boolean(harness.copySkills)
    const isManagedCopy = Boolean(
      managed && (managed.startsWith('file:') || (allowManagedDir && managed.startsWith('dir:')))
    )

    if (isManagedCopy && managed) {
      const removal = await inspectRemoval(target, managed, allowManagedDir).catch(() => undefined)
      if (removal?.action === 'remove') {
        try {
          await removeManagedEntry(target, managed, allowManagedDir)
          if (state && owner) {
            delete state.entries[stateId]
            stateDirty = true
          }
        } catch {
          // Keep going so other harnesses are still cleaned up.
        }
      } else if (removal?.action === 'skip' && state && owner) {
        // User locally modified the copy; preserve their files and drop stale ownership.
        delete state.entries[stateId]
        stateDirty = true
      }
      continue
    }

    if (
      state &&
      owner &&
      (owner.ignored !== undefined ||
        (managed !== undefined && (await managedLinkMatchesTargets(target, managed, expectedTargets))))
    ) {
      delete state.entries[stateId]
      stateDirty = true
    }
  }

  if (state && stateDirty) {
    await state.save()
  }
}
