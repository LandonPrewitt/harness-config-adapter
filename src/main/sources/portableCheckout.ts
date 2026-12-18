import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { runGitCommand } from './gitUpdate'
import type { PortableCheckoutMigration } from '../../shared/ipc'

const binding = 'adapter-portable-root'
const legacyBackup = 'adapter-legacy-live-git'
const gitDir = (root: string) => path.join(root, '.git')
const stat = (name: string) => fs.lstat(name).catch(error => {
  if (error.code !== 'ENOENT') throw error
  return null
})

export const pendingGitOperation = /^(MERGE_HEAD|CHERRY_PICK_HEAD|REVERT_HEAD|REBASE_HEAD|sequencer|rebase-merge|rebase-apply|BISECT_LOG|index.lock)$/

export function portableCheckoutPath(root: string) {
  return root + '.portable-config'
}

export async function markPortableCheckout(checkout: string, root: string) {
  await fs.writeFile(path.join(gitDir(checkout), binding), root, { flag: 'wx' })
}

export async function isManagedCheckout(root: string) {
  return !!await stat(path.join(gitDir(root), binding))
}

export async function publishPortableCheckout(staged: string, checkout: string) {
  await fs.mkdir(checkout)
  try {
    const entries = (await fs.readdir(staged)).filter(name => name !== '.git')
    for (const name of [...entries, '.git']) await fs.rename(path.join(staged, name), path.join(checkout, name))
  } catch (error) {
    await fs.rm(checkout, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

export async function portableRepository(liveRoot: string) {
  const root = await fs.realpath(liveRoot).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return path.resolve(liveRoot)
  })
  if (await stat(gitDir(root))) return { root, checkout: root, separated: false, connected: true }

  const checkout = portableCheckoutPath(root)
  const managed = (await stat(checkout))?.isDirectory() && (await stat(gitDir(checkout)))?.isDirectory() &&
    await fs.readFile(path.join(gitDir(checkout), binding), 'utf8').catch(() => '') === root
  return { root, checkout: managed ? checkout : root, separated: !!managed, connected: !!managed }
}

async function previewMigration(liveRoot: string, locked = false): Promise<Required<Pick<PortableCheckoutMigration,
  'liveRoot' | 'checkout' | 'backup' | 'origin' | 'branch' | 'token'>> & { message?: string }> {
  const root = await fs.realpath(liveRoot)
  const old = gitDir(root)
  const checkout = portableCheckoutPath(root)
  const backup = path.join(gitDir(checkout), legacyBackup)
  const git = (...args: string[]) => runGitCommand(args, root)
  const origin = await git('remote', 'get-url', 'origin').catch(() => '')
  const branch = await git('symbolic-ref', '--short', 'HEAD').catch(() => '')
  const preview = { liveRoot: root, checkout, backup, origin, branch, token: '' }
  const blocked = (message: string) => ({ ...preview, message })

  if (root === path.dirname(root)) return blocked('Choose a configuration directory inside the filesystem root first.')
  if (!(await stat(old))?.isDirectory() || await isManagedCheckout(root) ||
    path.normalize(await git('rev-parse', '--absolute-git-dir').catch(() => '')) !== old ||
    (await git('worktree', 'list', '--porcelain')).split('\n').filter(line => line.startsWith('worktree ')).length !== 1) {
    return blocked('Use a standalone Git checkout before moving Portable Config.')
  }
  if (!origin || !branch || await git('remote', 'get-url', '--push', '--all', 'origin') !== origin) {
    return blocked('Check out a branch with the same origin for fetch and push first.')
  }
  if (!path.isAbsolute(origin) && !/^[\w+.-]+:\/\/|^[^/\\:]+:/i.test(origin)) {
    return blocked('Set origin to an absolute path or a Git URL before moving the checkout.')
  }
  if (await stat(checkout)) return blocked('The destination already exists. Move it aside before retrying.')
  if ((await fs.readdir(old)).some(name => !(locked && name === 'index.lock') &&
      (pendingGitOperation.test(name) || name.endsWith('.lock')))) {
    return blocked('Finish the pending Git operation first.')
  }
  if (await git('config', '--local', '--get-regexp',
    '^(core\\.(worktree|sparsecheckout|fsmonitor)|extensions\\.(worktreeconfig|partialclone)|include(if)?\\.|remote\\..*\\.promisor)').catch(() => '') ||
    await stat(path.join(old, 'objects', 'info', 'alternates')) || await stat(path.join(old, 'commondir')) ||
    await git('rev-parse', '--is-shallow-repository') === 'true') {
    return blocked('This Git checkout uses settings that cannot be moved safely.')
  }
  if (await git('diff', '--cached', '--name-only', '-z') ||
    (await git('ls-files', '-v', '-z')).split('\0').some(entry => /^[a-zS] /.test(entry))) {
    return blocked('Commit or unstage existing edits and remove any hidden Git index flags first.')
  }
  const head = await git('rev-parse', '--verify', 'HEAD').catch(() => '')
  if (head && (await git('ls-tree', '-r', '-z', head)).split('\0').some(entry => entry && !entry.startsWith('100'))) {
    return blocked('Remove tracked links or submodules from this branch before moving the checkout.')
  }
  const refs = await git('show-ref').catch(() => '')
  const config = await fs.readFile(path.join(old, 'config'))
  const index = await fs.readFile(path.join(old, 'index')).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })
  const token = createHash('sha256').update(JSON.stringify([root, origin, branch, head, refs])).update(config).update(index).digest('hex')
  return { ...preview, token }
}

export async function portableCheckoutMigration(root: string, token?: string): Promise<PortableCheckoutMigration> {
  const preview = await previewMigration(root)
  if (token === undefined || !preview.token) return preview
  if (token !== preview.token) return { ...preview, message: 'The repository changed. Review the move again.' }

  const old = gitDir(preview.liveRoot)
  const staging = await fs.mkdtemp(preview.checkout + '-prepare-')
  let published = false
  let moved = false
  let locked = false
  try {
    await fs.cp(old, gitDir(staging), { recursive: true, verbatimSymlinks: true })
    await fs.rm(path.join(gitDir(staging), 'index'), { force: true })
    const git = (...args: string[]) => runGitCommand(args, staging)
    if (path.normalize(await git('rev-parse', '--show-toplevel')) !== staging) {
      throw new Error('The prepared checkout is not standalone.')
    }
    const head = await git('rev-parse', '--verify', 'HEAD').catch(() => '')
    if (head) await git('read-tree', '--reset', '-u', head)
    if (await git('status', '--porcelain', '--untracked-files=all')) throw new Error('The prepared checkout is not clean.')
    await markPortableCheckout(staging, preview.liveRoot)

    await (await fs.open(path.join(old, 'index.lock'), 'wx')).close()
    locked = true
    const current = await previewMigration(root, true)
    if (current.token !== token) return { ...current, message: current.message ?? 'The repository changed. Review the move again.' }
    // Reserve the destination so even an empty directory belonging to someone else cannot be replaced.
    await publishPortableCheckout(staging, preview.checkout)
    published = true
    // Legacy Git takes precedence until this final rename. This also keeps its original index and refs recoverable.
    await fs.rename(old, preview.backup)
    moved = true
    return { ...preview, moved }
  } finally {
    if (locked) await fs.rm(path.join(moved ? preview.backup : old, 'index.lock'), { force: true }).catch(() => {})
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {})
    if (published && !moved) await fs.rm(preview.checkout, { recursive: true, force: true }).catch(() => {})
  }
}
