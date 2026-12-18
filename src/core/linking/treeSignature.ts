import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { join } from 'node:path'

const ignored = new Set(['.git'])

/**
 * Describes a folder from file metadata alone, without reading any contents.
 * An equal signature means nothing in the folder was added, removed, replaced or written.
 * The change time is included because tools can restore a file's modification time.
 * Links are followed, so edits to linked files outside the folder count too.
 */
export async function treeSignature(root: string): Promise<string> {
  const visit = async (file: string, parents: string[]): Promise<unknown> => {
    const info = await fs.lstat(file, { bigint: true })
    if (info.isSymbolicLink()) {
      const target = await fs.realpath(file).catch(() => null)
      const link = await fs.readlink(file)
      if (target === null) return ['link', link]
      return ['link', link, parents.includes(target) ? 'cycle' : await visit(target, [...parents, target])]
    }
    if (!info.isDirectory()) {
      return [info.isFile() ? 'file' : 'other', String(info.ino), String(info.size), String(info.mtimeNs), String(info.ctimeNs)]
    }
    const names = (await fs.readdir(file)).filter(name => !ignored.has(name)).sort()
    return ['dir', await Promise.all(names.map(async name => [name, await visit(join(file, name), parents)]))]
  }
  const real = await fs.realpath(root)
  return createHash('sha256').update(JSON.stringify(await visit(real, [real]))).digest('hex')
}
