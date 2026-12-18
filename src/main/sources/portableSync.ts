import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { AppSettings, CanonicalMcpEntry, PortableFileChange, PortableSyncRequest, PortableSyncState } from '../../shared/ipc'
import { ASSET_GROUPS_FILENAME, serializeAssetGroups } from '../assetGroupsStore'
import { buildConfigManifest, getConfigRepoStatus, managedGitignore, MANIFEST_FILENAME,
  readConfigManifest, restoreFromManifest } from './configManifest'
import { runGitCommand } from './gitUpdate'
import { eligiblePaths, hasCredentials } from './publishConfig'
import { mergeAssetGroups, parseAssetGroups } from './mergeAssetGroups'
import { portableTree, withEnableState, workingTreePatch } from './portableEnableState'
import { pendingGitOperation, portableRepository } from './portableCheckout'
import { applyPortableCheckout, cleanPortableCheckout, recoverPortableCheckout } from './applyPortableCheckout'

type Git = (...args: string[]) => Promise<string>
const files = (raw: string) => raw.split('\0').filter(Boolean)
const digest = (...values: unknown[]) => createHash('sha256').update(JSON.stringify(values)).digest('hex')
const groups = ASSET_GROUPS_FILENAME
const manifest = MANIFEST_FILENAME
const stale = 'Configuration changed. Check again before continuing.'
const privatePath = /(^|\/)(\.env[^/]*|[^/]*\.(key|pem)|\.backups|\.adapter-state\.json|\.sources|\.plugin-sources)(\/|$)/i

async function treeChanges(git: Git, from: string, to: string): Promise<PortableFileChange[]> {
  if (!from) return files(await git('ls-tree', '-r', '--name-only', '-z', to))
    .map(path => ({ path, status: 'added' }))

  const fields = files(await git('diff', '--no-renames', '--name-status', '-z', from, to))
  const changes: PortableFileChange[] = []
  for (let i = 0; i < fields.length; i += 2) {
    const code = fields[i]
    changes.push({ path: fields[i + 1], status: code === 'A' ? 'added' : code === 'D' ? 'removed' : 'modified' })
  }
  return changes
}

class SyncError extends Error {}
function ensure(value: unknown, message = stale): asserts value {
  if (!value) throw new SyncError(message)
}

async function read(root: string, name: string) {
  const file = path.join(root, name)
  try {
    ensure((await fs.lstat(file)).isFile(), 'Check the portable files for unexpected links.')
    return await fs.readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

function validate(name: string, content: string) {
  if (name === 'mcps.json') {
    const { servers } = JSON.parse(content)
    ensure(!Object.values<CanonicalMcpEntry>(servers ?? {}).some(hasCredentials),
      'Remove embedded credentials from mcps.json before syncing.')
  }
  if (name === manifest) {
    const data = JSON.parse(content)
    ensure(data.version === 1 && Array.isArray(data.skillRepos) && Array.isArray(data.pluginRepos),
      'Check the format of sources.json.')
    for (const repo of [...data.skillRepos, ...data.pluginRepos]) {
      ensure(typeof repo.url === 'string' && !/^\s*-|::|https?:\/\/[^/\s]+@|[?#]/i.test(repo.url) &&
        (!repo.commitSha || /^[a-f0-9]{7,64}$/i.test(repo.commitSha)), 'Check repository addresses in sources.json.')
    }
  }
  if (name === groups) {
    ensure(parseAssetGroups(content), 'Check the format of asset-groups.json.')
  }
}

// Stage the proposed export in a private index. No working files or staged edits change during review.
async function snapshot(settings: AppSettings, git: Git, index: string, head: string, checkout: string, separated: boolean) {
  const root = settings.centralRoot
  const liveArgs = separated ? ['--git-dir=' + path.join(checkout, '.git'), '--work-tree=' + root] : []
  const liveGit = (...args: string[]) => runGitCommand([...liveArgs, ...args], root)
  const enableState = settings.portableEnableState !== false
  const staged = await git('diff', '--cached', '--name-only', '--no-renames', '-z')
  const layout = serializeAssetGroups(settings)
  const original = await read(root, groups)
  ensure(!staged || (staged === groups + '\0' && original === layout &&
    !await git('diff', '--name-only', '--', groups)), 'Commit or unstage existing changes before syncing.')
  const old = await read(root, manifest)
  if (old !== null) validate(manifest, old)
  const status = await getConfigRepoStatus(root, enableState)
  const sources = status.needsRestore ? await readConfigManifest(root) : await buildConfigManifest(root)
  ensure(sources, 'Check sources.json before syncing.')
  const paths = await eligiblePaths(root, sources, liveGit)
  if (paths.includes('mcps.json')) {
    const mcp = await read(root, 'mcps.json')
    if (mcp !== null) validate('mcps.json', mcp)
  }
  const ignore = await read(root, '.gitignore')
  const originals = new Map([[groups, original], [manifest, old], ['.gitignore', ignore]])
  const generated = new Map<string, string>()
  if (layout && original === null && !await git('ls-files', '--', groups)) generated.set(groups, layout)
  if (!status.needsRestore) {
    const next = JSON.stringify(sources, null, 2) + '\n'
    // Preserve hand edits to the manifest until the user has reconciled the sources.
    if (old === null || JSON.stringify(JSON.parse(old)) !== JSON.stringify(sources)) {
      ensure(!old || (!await liveGit('diff', '--name-only', '--', manifest) &&
        await git('ls-files', '--', manifest)), 'Review local changes to sources.json before syncing.')
      generated.set(manifest, next)
    }
    const nextIgnore = managedGitignore(ignore, sources)
    if (ignore !== nextIgnore) generated.set('.gitignore', nextIgnore)
  }
  const stage = (args: string[], input?: string) => runGitCommand([...liveArgs, ...args], root, input, index)
  await stage(head ? ['read-tree', head] : ['read-tree', '--empty'])
  if (paths.length) await stage(['--literal-pathspecs', 'add', '-A', '--pathspec-from-file=-',
    '--pathspec-file-nul'], paths.join('\0') + '\0')
  const workingTree = enableState && !separated ? '' : await stage(['write-tree'])
  for (const [name, content] of generated) {
    validate(name, content)
    const blob = await runGitCommand([...liveArgs, 'hash-object', '-w', '--path=' + name, '--stdin'], root, content)
    await stage(['update-index', '--add', '--cacheinfo', '100644', blob, name])
  }
  const tree = await stage(['write-tree'])
  const dirty = files(await stage(['diff', '--cached', '--name-only', '--no-renames', '-z']))
  return { tree, workingTree, dirty, paths: new Set(paths), generated, originals, staged, restore: status.needsRestore,
    fingerprint: digest(enableState, tree, workingTree, staged, old, original, ignore, status.needsRestore) }
}

async function inspectTree(git: Git, tree: string, changes: string[]) {
  ensure(!changes.some(name => privatePath.test(name)), 'Remove private files from the commits before syncing.')
  const entries = files(await git('ls-tree', '-r', '-z', tree))
  const changed = new Set(changes)
  for (const entry of entries) {
    const name = entry.slice(entry.indexOf('\t') + 1)
    if (!changed.has(name)) continue
    ensure(entry.startsWith('100'), 'Review links or nested repositories before syncing.')
    if ([groups, manifest, 'mcps.json'].includes(name)) validate(name, await git('show', tree + ':' + name))
  }
}

type Side = { mode: string; blob: string }
async function reconcile(root: string, git: Git, index: string, base: string, local: string, remote: string,
  request: PortableSyncRequest, state: PortableSyncState) {
  // merge-tree writes objects only. Exit 1 supplies the unmerged stages, including deletions.
  const output = await git('merge-tree', '--write-tree', '-z', local, remote).catch(error => {
    if (error.code !== 1 || !error.stdout) throw error
    return String(error.stdout)
  })
  const [tree, ...records] = output.split('\0')
  const sides = new Map<string, { local?: Side; remote?: Side }>()
  for (const record of records) {
    if (!record) break
    const match = /^(\d+) ([a-f0-9]+) ([123])\t([\s\S]+)$/.exec(record)
    ensure(match)
    const [, mode, blob, stage, name] = match
    if (!sides.has(name)) sides.set(name, {})
    if (stage !== '1') sides.get(name)![stage === '2' ? 'local' : 'remote'] = { mode, blob }
  }
  const entries: string[] = []
  // Line-based merges can silently combine a folder deletion with a new assignment.
  // Compare the actual folder IDs even when Git reported a clean text merge.
  if (state.local.includes(groups) && state.remote.includes(groups)) {
    const layoutSide = async (commit: string): Promise<Side | undefined> => {
      const entry = await git('ls-tree', commit, '--', groups)
      if (!entry) return
      const [mode, , blob] = entry.split(/[\t ]/)
      return { mode, blob }
    }
    const left = await layoutSide(local)
    const right = await layoutSide(remote)
    if (left && right) {
      const original = await layoutSide(base)
      const merged = mergeAssetGroups(
        original ? await git('cat-file', 'blob', original.blob) : null,
        await git('cat-file', 'blob', left.blob),
        await git('cat-file', 'blob', right.blob)
      )
      if (merged) {
        const blob = await runGitCommand(['hash-object', '-w', '--stdin'], root, merged)
        entries.push('100644 ' + blob + '\t' + groups)
        sides.delete(groups)
      } else {
        sides.set(groups, { local: left, remote: right })
      }
    }
  }
  for (const [name, pair] of sides) {
    ensure(state.local.includes(name) && state.remote.includes(name),
      'Resolve renamed or moved files in Git before syncing.')
    const preview = async (side?: Side) => {
      if (!side || name === 'mcps.json' || Number(await git('cat-file', '-s', side.blob)) > 100000) return null
      const content = await runGitCommand(['cat-file', 'blob', side.blob], root, undefined, undefined, true)
      return /[\0\uFFFD]|(?:token|password|secret|api[_-]?key)\s*["']?\s*[:=]/i.test(content) ? null : content
    }
    const a = await preview(pair.local)
    const b = await preview(pair.remote)
    const editable = a !== null && b !== null
    // Reserve null for actual deletions so a hidden preview never looks deleted.
    state.conflicts.push({
      path: name, local: pair.local ? a ?? '' : null, remote: pair.remote ? b ?? '' : null, editable
    })
    if (request.action !== 'resolve') continue
    const pick = request.resolutions?.[name]
    ensure(pick && ['manual', 'local', 'remote'].includes(pick.choice), 'Choose a version for every conflict.')
    let side: Side | undefined
    if (pick.choice === 'manual') {
      ensure(editable && typeof pick.content === 'string', 'Choose a valid resolution.')
      validate(name, pick.content)
      side = { mode: pair.local!.mode, blob: await runGitCommand(['hash-object', '-w', '--stdin'], root, pick.content) }
    } else side = pair[pick.choice]
    entries.push((side ? side.mode + ' ' + side.blob : '0 ' + '0'.repeat(tree.length)) + '\t' + name)
  }
  if (state.conflicts.length && request.action !== 'resolve') return null
  if (!entries.length) return tree
  await runGitCommand(['read-tree', tree], root, undefined, index)
  await runGitCommand(['update-index', '-z', '--index-info'], root, entries.join('\0') + '\0', index)
  return runGitCommand(['write-tree'], root, undefined, index)
}

export const syncRunning = 'Synchronization is already running.'
let busy = false
// Keeps sync and repository replacement from touching the configuration directory at the same time.
export async function exclusive<T>(task: () => Promise<T>, whenBusy: T): Promise<T> {
  if (busy) return whenBusy
  busy = true
  try {
    return await task()
  } finally {
    busy = false
  }
}

export async function portableSync(load: () => Promise<AppSettings>, request: PortableSyncRequest): Promise<PortableSyncState> {
  const state: PortableSyncState = { status: 'error', message: syncRunning,
    lastSync: null, local: [], remote: [], localChanges: [], remoteChanges: [], conflicts: [], token: '' }
  return exclusive(() => runSync(load, request, state), state)
}

async function runSync(load: () => Promise<AppSettings>, request: PortableSyncRequest, state: PortableSyncState): Promise<PortableSyncState> {
  let index = ''
  let message = 'Could not read the local configuration.'
  try {
    const settings = await load()
    const { root, checkout, separated, connected } = await portableRepository(settings.centralRoot)
    const enableState = settings.portableEnableState !== false
    const git: Git = (...args) => runGitCommand(args, checkout)
    const liveGit: Git = (...args) => runGitCommand(['--git-dir=' + path.join(checkout, '.git'), '--work-tree=' + root, ...args], root)
    const branch = await git('symbolic-ref', 'HEAD').catch(() => '')
    const origin = await git('remote', 'get-url', 'origin').catch(() => '')
    if (!connected || !origin || !branch.startsWith('refs/heads/') || await git('rev-parse', '--show-prefix')) {
      return { ...state, status: 'disconnected', message: 'Connect a configuration repository and select a branch.' }
    }
    ensure(await git('remote', 'get-url', '--push', '--all', 'origin') === origin,
      'Use the same repository for sending and receiving configuration.')
    const dir = await git('rev-parse', '--absolute-git-dir')
    index = path.join(dir, 'portable-' + randomUUID())
    const stamp = path.join(dir, 'portable-sync-' + digest(branch, origin))
    state.lastSync = Number(await fs.readFile(stamp, 'utf8').catch(() => '')) || null
    const contents = await fs.readdir(dir)
    ensure(!contents.some(name => pendingGitOperation.test(name)),
      'Finish the pending Git operation before syncing.')
    const getHead = () => git('rev-parse', '--verify', 'HEAD').catch(() => '')
    if (separated) {
      message = 'Could not recover the last sync. Check the managed checkout and live files before retrying.'
      ensure(path.normalize(dir) === path.join(checkout, '.git') &&
        path.normalize(await git('rev-parse', '--show-toplevel')) === checkout,
        'Use the managed directory as a standalone Git checkout.')
      await recoverPortableCheckout(checkout, dir, liveGit, branch, await getHead())
      ensure(await cleanPortableCheckout(checkout), 'Commit or move edits out of the managed checkout before syncing.')
    }
    const head = await getHead()
    const latest = async () => (await git('ls-remote', '--heads', 'origin', branch)).split(/\s/)[0]
    message = 'Could not reach the configuration repository. Check your connection and access, then retry.'
    const remote = await latest()
    if (remote) {
      await git('fetch', '--no-tags', '--no-recurse-submodules', 'origin', branch)
      ensure(await git('rev-parse', 'FETCH_HEAD') === remote)
    }
    message = 'Could not compare configurations. Check the files and Git history.'
    const base = remote && head ? await git('merge-base', head, remote) : ''
    const changed = (from: string, to: string) => treeChanges(git, from, to)
    const inspectLive = (options: AppSettings) => snapshot({ ...options, centralRoot: root }, git, index, head, checkout, separated)
    const plan = await inspectLive(settings)
    const project = (tree: string) => portableTree(checkout, index + '-merge', tree)
    const projectedBase = enableState ? undefined : await project(base)
    const projected = projectedBase && {
      base: projectedBase,
      local: head === base && !plan.dirty.length ? projectedBase : await project(plan.tree),
      remote: remote === base ? projectedBase : await project(remote)
    }
    const ahead = projected ? projected.local.tree !== projected.base.tree : head !== base || plan.dirty.length > 0
    const behind = projected ? projected.remote.tree !== projected.base.tree : remote !== base
    const compareFrom = projected?.base.tree ?? base
    if (ahead) {
      state.localChanges = await changed(compareFrom, projected?.local.tree ?? plan.tree)
      for (const change of state.localChanges) {
        const name = withEnableState(change.path, projected?.local.state)
        if (change.status !== 'removed' && plan.paths.has(name) && plan.originals.get(name) !== null) {
          change.localPath = name
        }
      }
      // Validate staged edits even when they cancel an earlier commit and have no net change to display.
      state.local = [...new Set([...state.localChanges.map(change => change.path), ...(projected ? [] : plan.dirty)])]
    }
    if (behind) {
      state.remoteChanges = await changed(compareFrom, projected?.remote.tree ?? remote)
      state.remote = state.remoteChanges.map(change => change.path)
    }
    state.token = digest(root, checkout, branch, origin, head, remote, plan.fingerprint)
    ensure(head || !remote, 'Clone the existing configuration before syncing this empty branch.')
    const status = plan.restore ? 'restore' : ahead ? behind ? 'review' : 'push' : behind ? 'pull' : 'current'
    const messages = {
      restore: 'Restore missing sources and links on this machine.',
      review: 'Review changes from both machines before combining them.',
      push: '', pull: 'Apply changes from another machine.',
      current: 'Configuration is synchronized.'
    }
    const checkedAt = Date.now()
    const checked: PortableSyncState = { ...state, status, checkedAt }
    if (status === 'current') {
      checked.hasLocalGitChanges = await git('--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal')
        .then(Boolean).catch(() => undefined)
    }
    if (request.action === 'check') return { ...checked, message: messages[status] }
    if (request.token !== state.token || (request.action !== status &&
      !(status === 'review' && request.action === 'resolve'))) {
      return { ...checked, approvalExpired: true,
        message: 'Configuration changed. Review the latest status before continuing.' }
    }
    const verify = async (expected: string) => {
      ensure(await git('symbolic-ref', 'HEAD') === branch && await getHead() === expected &&
        await git('remote', 'get-url', 'origin') === origin &&
        await git('remote', 'get-url', '--push', '--all', 'origin') === origin && await latest() === remote)
    }
    const verifyPlan = async () => {
      const current = await load()
      ensure(current.centralRoot === settings.centralRoot && (await inspectLive(current)).fingerprint === plan.fingerprint)
      await verify(head)
    }
    const backup = async (commit: string) => {
      if (commit) await git('update-ref', 'refs/portable-backups/' + randomUUID(), commit)
    }
    const refresh = () => runSync(load, { action: 'check' }, {
      ...state, local: [], remote: [], localChanges: [], remoteChanges: [], conflicts: [], token: ''
    })
    const restore = async (useManifestState = enableState) => {
      message = 'Could not restore all sources. Check access and retry.'
      const result = await restoreFromManifest(root, useManifestState)
      if (result.errors.length || (await getConfigRepoStatus(root, enableState)).needsRestore) {
        return { ...await refresh(), message }
      }
    }
    const finish = async (final: PortableSyncState) => {
      if (final.status !== 'current') return final
      const now = Date.now()
      await fs.writeFile(stamp, String(now))
      return { ...final, lastSync: now }
    }
    const applySeparated = async (target: string, appliedTree: string, backUp: string) => {
      const patchFile = index + '.patch'
      const hasPatch = await workingTreePatch(checkout, plan.workingTree, appliedTree, patchFile)
      await verifyPlan()
      if (backUp) await backup(backUp)
      message = 'Could not apply configuration safely. Check local files and retry.'
      ensure(await cleanPortableCheckout(checkout), 'Commit or move edits out of the managed checkout before syncing.')
      if (hasPatch) await liveGit('apply', '--check', '--whitespace=nowarn', '--', patchFile)
      await applyPortableCheckout(checkout, dir, liveGit, {
        branch, head, target, patchBase64: hasPatch ? await fs.readFile(patchFile, 'base64') : ''
      })
      if (behind) {
        state.applied = true
        const pending = await restore(true)
        if (pending) return pending
      }
      if (ahead) {
        message = 'Could not send changes. Local commits are saved. Check again and retry.'
        await verify(target)
        if (remote) await git('merge-base', '--is-ancestor', remote, target)
        await git('push', '--porcelain', '--no-follow-tags', '--force-with-lease=' + branch + ':' + remote,
          'origin', target + ':' + branch)
      }
      ensure(await latest() === target && await getHead() === target)
      return finish(await refresh())
    }
    if (status === 'restore') {
      await verify(head)
      await backup(head)
      state.applied = true
      return await restore() ?? await finish(await refresh())
    }
    if (projected) {
      // Merge the asset contents without their device-specific state, then apply each side's state separately.
      message = 'Could not prepare configuration without enable states.'
      let merged = behind ? projected.remote.tree : projected.local.tree
      if (status === 'review') {
        const commit = (tree: string, parent?: string) => git('commit-tree', tree,
          ...(parent ? ['-p', parent] : []), '-m', 'chore: project portable configuration')
        const common = await commit(projected.base.tree)
        const local = await commit(projected.local.tree, common)
        const incoming = await commit(projected.remote.tree, common)
        const tree = await reconcile(checkout, git, index + '-merge', common, local, incoming, request, state)
        if (!tree) return { ...state, status: 'conflict', checkedAt, message: 'Choose how to resolve each conflicting file.' }
        merged = tree
        state.conflicts = []
      }
      const published = await portableTree(checkout, index + '-merge', merged, projected.remote.state)
      const applied = await portableTree(checkout, index + '-merge', merged, projected.local.state)
      if (behind) await inspectTree(git, remote, (await changed(base, remote)).map(change => change.path))
      if (ahead) await inspectTree(git, published.tree, (await changed(remote, published.tree)).map(change => change.path))
      // Parent the upload on the remote only: unpublished local history can contain enable states.
      const target = ahead ? await git('commit-tree', published.tree, ...(remote ? ['-p', remote] : []),
        '-m', 'chore: update portable configuration') : remote
      ensure(target)
      if (separated) return await applySeparated(target, applied.tree, head !== remote ? head : '')
      const patch = index + '.patch'
      const hasPatch = await workingTreePatch(root, plan.workingTree, applied.tree, patch)
      await verifyPlan()
      if (head !== remote) await backup(head)
      message = 'Could not apply configuration safely. Check local files and retry.'
      await runGitCommand(['read-tree', target], root, undefined, index)
      const lock = path.join(dir, 'index.lock')
      await fs.copyFile(index, lock, fs.constants.COPYFILE_EXCL)
      try {
        ensure(await git('diff', '--cached', '--name-only', '--no-renames', '-z') === plan.staged)
        if (plan.staged) ensure(!await git('diff', '--name-only', '--', groups) &&
          await read(root, groups) === plan.originals.get(groups))
        if (hasPatch) await git('apply', '--whitespace=nowarn', '--', patch)
        try {
          await git('update-ref', branch, target, head || '0'.repeat(target.length))
        } catch (error) {
          if (hasPatch) await git('apply', '--reverse', '--whitespace=nowarn', '--', patch)
          throw error
        }
        await fs.rename(lock, path.join(dir, 'index'))
      } finally {
        await fs.rm(lock, { force: true })
      }
      if (behind) {
        state.applied = true
        const pending = await restore(true)
        if (pending) return pending
      }
      if (ahead) {
        message = 'Could not send changes. Local commits are saved. Check again and retry.'
        await verify(target)
        await git('push', '--porcelain', '--no-follow-tags', 'origin', target + ':' + branch)
      }
      ensure(await latest() === target && await getHead() === target)
      return await finish(await refresh())
    }

    // A secret removed from the latest version would still travel in the pushed history.
    if (head !== base) {
      const commits = await git('rev-list', head, ...(base ? ['^' + base] : []))
      for (const commit of commits.split('\n').filter(Boolean)) {
        const names = files(await git('diff-tree', '--root', '-m', '-r', '--no-commit-id',
          '--name-only', '--no-renames', '-z', commit))
        await inspectTree(git, commit, names)
      }
    }
    await inspectTree(git, plan.tree, state.local)
    if (behind) await inspectTree(git, remote, state.remote)
    message = 'Could not prepare changes. Check Git identity and repository history.'
    const local = plan.dirty.length ? await git('commit-tree', plan.tree, ...(head ? ['-p', head] : []),
      '-m', 'chore: update portable configuration') : head
    let target = behind ? remote : local
    if (status === 'review') {
      const tree = await reconcile(checkout, git, index + '-merge', base, local, remote, request, state)
      if (!tree) return { ...state, status: 'conflict', checkedAt, message: 'Choose how to resolve each conflicting file.' }
      await inspectTree(git, tree, [...state.local, ...state.remote])
      target = await git('commit-tree', tree, '-p', local, '-p', remote, '-m', 'chore: merge portable configuration')
      state.conflicts = []
    }
    if (separated) return await applySeparated(target, target, behind ? local : '')
    await verifyPlan()
    if (behind) await backup(local)
    if (local !== head) {
      // Install only the reviewed tree, holding Git's index lock and comparing the previous branch tip.
      const lock = path.join(dir, 'index.lock')
      await fs.copyFile(index, lock, fs.constants.COPYFILE_EXCL)
      try {
        ensure(await git('diff', '--cached', '--name-only', '--no-renames', '-z') === plan.staged)
        if (plan.staged) ensure(!await git('diff', '--name-only', '--', groups) &&
          await read(root, groups) === plan.originals.get(groups))
        for (const [name, content] of plan.generated) {
          const previous = plan.originals.get(name)
          ensure(await read(root, name) === previous)
          await fs.writeFile(path.join(root, name), content, { flag: previous === null ? 'wx' : 'w' })
        }
        await git('update-ref', branch, local, head || '0'.repeat(local.length))
        await fs.rename(lock, path.join(dir, 'index'))
      } finally {
        await fs.rm(lock, { force: true })
      }
    }
    if (behind) {
      message = 'Could not apply incoming changes safely. Check local files and retry.'
      await verify(local)
      await git('merge', '--ff-only', '--no-overwrite-ignore', target)
      state.applied = true
      const pending = await restore()
      if (pending) return pending
    }
    if (ahead) {
      message = 'Could not send changes. Local commits are saved. Check again and retry.'
      await verify(target)
      await git('push', '--porcelain', '--no-follow-tags', 'origin', target + ':' + branch)
    }
    ensure(await latest() === target && await getHead() === target)
    return await finish(await refresh())
  } catch (error) {
    return { ...state, status: 'error', conflicts: [], message: error instanceof SyncError ? error.message : message }
  } finally {
    if (index) for (const file of [index, index + '-merge', index + '.patch']) await fs.rm(file, { force: true }).catch(() => {})
  }
}
