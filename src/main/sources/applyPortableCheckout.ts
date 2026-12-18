import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { runGitCommand } from './gitUpdate'

type Update = { branch: string; head: string; target: string; patchBase64: string }
const journal = (dir: string) => path.join(dir, 'adapter-portable-update')

export async function cleanPortableCheckout(checkout: string) {
  return !await runGitCommand(['status', '--porcelain', '--untracked-files=all'], checkout)
}

// The journal retains the reviewed patch if the application stops between changing the two directories.
export async function recoverPortableCheckout(checkout: string, dir: string, liveGit: (...args: string[]) => Promise<string>,
  branch: string, head: string) {
  const saved = await fs.readFile(journal(dir), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })
  if (!saved) return
  const update: Update & { pid: number } = JSON.parse(saved)
  if (update.pid !== process.pid) {
    let active = true
    try { process.kill(update.pid, 0) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') active = false
    }
    if (active) throw new Error('Another application process is using the checkout.')
  }
  if (update.branch !== branch || (head !== update.head && head !== update.target)) {
    throw new Error('The checkout changed after an interrupted sync.')
  }
  await updateCheckout(checkout, dir, liveGit, update, head === update.target)
}

export async function applyPortableCheckout(checkout: string, dir: string, liveGit: (...args: string[]) => Promise<string>, update: Update) {
  const staged = journal(dir) + '-' + randomUUID()
  try {
    await fs.writeFile(staged, JSON.stringify({ ...update, pid: process.pid }), { flag: 'wx' })
    await fs.link(staged, journal(dir))
  } finally {
    await fs.rm(staged, { force: true })
  }
  await updateCheckout(checkout, dir, liveGit, update, true).catch(async error => {
    const head = await runGitCommand(['rev-parse', '--verify', 'HEAD'], checkout).catch(() => '')
    if (head === update.head) await recoverPortableCheckout(checkout, dir, liveGit, update.branch, head)
    throw error
  })
}

async function updateCheckout(checkout: string, dir: string, liveGit: (...args: string[]) => Promise<string>,
  { branch, head, target, patchBase64 }: Update, forward: boolean) {
  const git = (...args: string[]) => runGitCommand(args, checkout)
  const index = await git('write-tree')
  const before = head ? await git('rev-parse', head + '^{tree}') : await runGitCommand(['mktree'], checkout, '')
  const after = await git('rev-parse', target + '^{tree}')
  if (![before, after].includes(index) || await git('diff', '--name-only') ||
    await git('ls-files', '--others', '--exclude-standard', '-z')) throw new Error('The managed checkout contains edits.')

  const from = forward ? before : after
  const to = forward ? after : before
  if (await git('symbolic-ref', 'HEAD') !== branch) throw new Error('The managed checkout changed branches.')
  if (index !== to) {
    // Git can overwrite ignored files when a new tracked path takes their place.
    const ignored = (await git('ls-files', '--others', '--ignored', '--exclude-standard', '-z'))
      .split('\0').filter(Boolean).map(name => name.toLowerCase())
    if (ignored.length) {
      const additions = await git('diff', '--no-renames', '--diff-filter=A', '--name-only', '-z', index, to)
      for (const name of additions.toLowerCase().split('\0').filter(Boolean)) {
        if (ignored.some(file => file === name || file.startsWith(name + '/') || name.startsWith(file + '/'))) {
          throw new Error('An update would overwrite an ignored file in the managed checkout.')
        }
      }
    }
  }
  if (patchBase64) {
    const patchFile = path.join(dir, 'portable-recovery-' + randomUUID())
    try {
      await fs.writeFile(patchFile, Buffer.from(patchBase64, 'base64'), { flag: 'wx' })
      // Check the opposite direction too so a retry never overwrites unrelated live edits.
      const direction = forward ? [] : ['--reverse']
      const opposite = forward ? ['--reverse'] : []
      const args = ['apply', '--whitespace=nowarn']
      if (await liveGit(...args, '--check', ...direction, '--', patchFile).then(() => true, () => false)) {
        await liveGit(...args, ...direction, '--', patchFile)
      } else {
        await liveGit(...args, '--check', ...opposite, '--', patchFile)
      }
    } finally {
      await fs.rm(patchFile, { force: true })
    }
  }
  if (index !== to) await git('read-tree', '-m', '-u', from, to)
  if (await git('symbolic-ref', 'HEAD') !== branch) throw new Error('The managed checkout changed branches.')
  if (forward) {
    const current = await git('rev-parse', '--verify', 'HEAD').catch(() => '')
    if (current !== target) await git('update-ref', branch, target, head || '0'.repeat(target.length))
  }
  await fs.unlink(journal(dir))
}
