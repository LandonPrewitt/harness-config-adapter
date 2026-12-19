import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  AppSettings, ConflictResolutionAction, ScanOptions, ScanResult, SyncApplyResult, SyncPlanPreview
} from '../../shared/ipc'
import { linkSkill, resolveSkill } from '../linking'
import { inspectOpenCodeSource } from '../harnesses/opencodePlugin'
import { removeDisabled, removeManagedEntry } from '../linking/disabled'
import { digest } from '../state/store'
import { inspect, type Work } from './inspect'
import { commitBlock } from './instructions'
import { commitMcp } from './mcp'
import { removeLegacyOpenCodeRegistration } from './opencodeConfig'
import { commitOpenCodePluginLink, commitPlugin, unusedPluginsPath } from './plugins'
import { deletionPaths } from '../../main/sources/discoveredDeletion'
import { commitCompiledAgent, inspectDisabledAgentRemoval } from './agents'

// The desktop app has one active preview. Never accept a path or plan body from IPC.
let preview: { id: string; settings: string; signatures: Map<string, string> } | undefined
let conflicts = new Map<string, string>()
let pending = Promise.resolve()
function serialized<T>(operation: () => Promise<T>) {
  const result = pending.then(operation)
  pending = result.then(() => {}, () => {})
  return result
}

/**
 * Runs a change to the central folder once any scan or sync in progress has finished, and holds the
 * next one until the change is done. A scan that overlaps a change sees half of it: for example, it
 * lists a skill as enabled, then reports every harness link to its old location as a duplicate.
 */
export const changeBetweenScans = serialized

async function snapshot(
  settings: AppSettings,
  options?: { includeDisplayDetails?: boolean; refreshVersions?: boolean }
) {
  const result = await inspect(settings, options)
  conflicts = new Map(result.scan.conflicts.map(c => [c.id, result.work.get(c.id)!.signature]))
  return result
}

export function runScan(settings: AppSettings, options?: ScanOptions) {
  return runScanAnd(settings, options, async scan => scan)
}

export function runScanAnd<T>(settings: AppSettings, options: ScanOptions | undefined, operation: (scan: ScanResult) => Promise<T>) {
  return serialized(async () => {
    const { scan } = await snapshot(settings, { includeDisplayDetails: true, refreshVersions: options?.refreshVersions })
    return operation(scan)
  })
}

export function withFreshScan<T>(loadSettings: () => Promise<AppSettings>, operation: (scan: ScanResult) => Promise<T>) {
  return serialized(async () => operation((await inspect(await loadSettings(), { includeDisplayDetails: false })).scan))
}

export function runPlanSync(settings: AppSettings): Promise<SyncPlanPreview> {
  return serialized(async () => {
    const { work, items, scan } = await snapshot(settings, { includeDisplayDetails: false })
    const planId = randomUUID()
    preview = { id: planId, settings: digest(settings),
      signatures: new Map(Array.from(work, ([id, row]) => [id, row.signature])) }
    return {
      planId, createdAt: new Date().toISOString(), items, conflicts: scan.conflicts,
      summary: {
        toCreate: items.filter(i => i.action === 'create').length,
        toUpdate: items.filter(i => i.action === 'update' || i.action === 'remove').length,
        unchanged: items.filter(i => i.action === 'unchanged').length,
        conflicts: scan.conflicts.length
      }
    }
  })
}

async function commit(scan: ScanResult, row: Work, managed?: string,
  resolution?: { backup: string; action: 'adopt' | 'backup-and-replace' }
): Promise<{ fingerprint: string; warning?: string }> {
  const { item, block, entry, harness, fingerprint } = row
  const root = scan.centralRoot
  if (row.applyIntegration) return row.applyIntegration()
  if (block) {
    if (resolution?.action === 'adopt') throw new Error('Edit individual instruction modules to adopt local text.')
    return commitBlock(root, item.targetPath, block, resolution?.backup)
  }
  if (entry) {
    return { fingerprint: await commitMcp(root, harness, entry, fingerprint,
      resolution && { backup: resolution.backup, adopt: resolution.action === 'adopt' }) }
  }
  if (item.kind === 'plugin') {
    if (item.action === 'remove' && managed) {
      if (harness.pluginFormat === 'opencode' && item.targetPath === harness.mcpConfigPath &&
          managed.startsWith('opencode-pkg:')) {
        await removeLegacyOpenCodeRegistration(item.targetPath, managed)
        return { fingerprint: 'missing' }
      }
      if (harness.pluginFormat === 'opencode' && item.sourcePath) {
        if (await inspectOpenCodeSource(item.sourcePath)) throw new Error('Plugin source changed. Preview again.')
        await removeManagedEntry(item.targetPath, managed, true)
        return { fingerprint: 'missing' }
      }
      if (path.dirname(item.targetPath) === unusedPluginsPath(harness)) {
        await removeManagedEntry(item.targetPath, managed, true)
        return { fingerprint: 'missing' }
      }
      await removeDisabled(root, item.assetId, item.targetPath, managed, 'plugins', true)
      return { fingerprint: 'missing' }
    }
    if (harness.pluginFormat === 'opencode') {
      return commitOpenCodePluginLink(item.sourcePath!, item.targetPath, managed, resolution)
    }
    return commitPlugin(
      item.sourcePath!,
      item.assetId,
      item.targetPath,
      harness.pluginFormat ?? 'generic',
      managed,
      resolution
    )
  }
  if (item.kind !== 'skill' && item.kind !== 'agent') throw new Error('Unsupported sync operation')
  const copyMode = item.kind === 'skill' && Boolean(harness.copySkills)
  if (item.kind === 'agent' && item.action === 'remove') {
    const removal = await inspectDisabledAgentRemoval(root, harness, item.targetPath, managed, deletionPaths(scan))
    if (removal?.action !== 'remove' || removal.fingerprint !== fingerprint) {
      throw new Error('Agent or its directory changed. Preview again.')
    }
    await removeDisabled(root, item.assetId, item.targetPath, fingerprint, 'agents')
    return { fingerprint: 'missing' }
  }
  if (item.action === 'remove' && managed) {
    if (row.bundledPluginRemoval) {
      const directory = await fs.realpath(path.dirname(item.targetPath))
      if (directory !== row.bundledPluginRemoval) throw new Error('Skills directory changed. Preview again.')
      await removeManagedEntry(path.join(directory, path.basename(item.targetPath)), managed, true)
      return { fingerprint: 'missing' }
    }
    await removeDisabled(
      root,
      item.assetId,
      item.targetPath,
      managed,
      'skills',
      copyMode
    )
    return { fingerprint: 'missing' }
  }
  if (item.kind === 'agent' && row.compiledAgentContent !== undefined && item.action !== 'remove') {
    return commitCompiledAgent(root, item.targetPath, row.compiledAgentContent, managed, resolution)
  }
  if (resolution) return resolveSkill(item.sourcePath!, item.targetPath, resolution.backup, resolution.action, copyMode)
  return linkSkill(item.sourcePath!, item.targetPath, managed, copyMode)
}

export function runApplySync(settings: AppSettings, planId: string): Promise<SyncApplyResult> {
  return serialized(async () => {
    const plan = preview
    if (!plan || plan.id !== planId || plan.settings !== digest(settings)) {
      throw new Error('Sync preview expired or settings changed. Preview again.')
    }
    preview = undefined
    const { work, state, scan } = await snapshot(settings, { includeDisplayDetails: false })
    const result: SyncApplyResult = {
      planId, applied: 0, unchanged: 0, conflicts: scan.conflicts, errors: [], warnings: []
    }
    const installedPlugins = new Set<string>()
    for (const [id, signature] of plan.signatures) {
      const row = work.get(id)
      if (row?.item.action === 'conflict') continue
      if (!row || signature !== row.signature) {
        result.errors.push({ itemId: id, message: 'Item changed since preview. Preview again.' })
        continue
      }
      const { item, harness } = row
      if (item.action === 'unchanged') {
        if (item.kind === 'plugin') installedPlugins.add(id)
        result.unchanged++
        continue
      }
      if (item.action === 'skip') {
        result.warnings.push([harness.name, item.assetId, item.reason].join(' — '))
        continue
      }
      if (row.requiresPlugin && !installedPlugins.has(row.requiresPlugin)) {
        result.warnings.push([harness.name, item.assetId, 'Bundled skill was skipped because its plugin could not be linked.'].join(' — '))
        continue
      }
      try {
        const saved = await commit(scan, row, state.entries[id]?.managed)
        if (saved.warning) result.warnings.push(saved.warning)
        if (item.action === 'remove') delete state.entries[id]
        else state.entries[id] = { managed: saved.fingerprint }
        if (item.kind === 'plugin' && item.action !== 'remove') installedPlugins.add(id)
        result.applied++
      } catch (error) {
        result.errors.push({ itemId: id, message: error instanceof Error ? error.message : String(error) })
      }
    }
    if (result.applied) await state.save()
    return result
  })
}

export function runResolveConflict(
  settings: AppSettings, conflictId: string, action: ConflictResolutionAction
): Promise<{ ok: boolean; message: string; backupPath?: string }> {
  return serialized(async () => {
    const expected = conflicts.get(conflictId)
    const { state, work, scan } = await inspect(settings, { includeDisplayDetails: false })
    const row = work.get(conflictId)
    if (!row || row.item.action !== 'conflict' || row.signature !== expected) {
      throw new Error('Conflict changed or expired. Scan again.')
    }
    const { item, harness, entry, fingerprint } = row
    let backupPath: string | undefined
    let message = 'Kept the local version.'
    if (action === 'ignore') {
      state.entries[conflictId] = { ignored: fingerprint }
    } else if (action === 'adopt' || action === 'backup-and-replace') {
      if (row.requiresPlugin && work.get(row.requiresPlugin)?.item.action !== 'unchanged') {
        throw new Error('Sync the plugin before replacing its bundled skill.')
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID()
      const folder = harness.id.replace(/[^a-zA-Z0-9_-]/g, '_')
      backupPath = path.join(settings.centralRoot, '.backups', stamp, folder,
        entry ? path.basename(action === 'adopt' ? item.sourcePath! : item.targetPath) : item.assetId)
      const saved = await commit(scan, row, undefined, { backup: backupPath, action })
      if (saved.fingerprint === 'missing') delete state.entries[conflictId]
      else state.entries[conflictId] = { managed: saved.fingerprint }
      message = action === 'adopt' ? 'Adopted the local version.' : 'Backed up and replaced the local version.'
      if (saved.warning) message += ' ' + saved.warning
    } else throw new Error('Unknown conflict action')
    await state.save()
    conflicts.delete(conflictId)
    preview = undefined
    return { ok: true, message, backupPath }
  })
}
