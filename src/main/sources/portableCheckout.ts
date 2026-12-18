import fs from 'node:fs/promises'
import path from 'node:path'

const binding = 'adapter-portable-root'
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
