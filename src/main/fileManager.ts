import path from 'node:path'
import { stat } from 'node:fs/promises'

/** Sync previews can refer to files and directories that have yet to be created. */
export async function locateInFileManager(target: string): Promise<{ path: string; select: boolean }> {
  if (!path.isAbsolute(target)) throw new Error('Expected an absolute path')
  let current = target
  for (;;) {
    try {
      const info = await stat(current)
      return { path: current, select: !info.isDirectory() }
    } catch (error) {
      const parent = path.dirname(current)
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === current) throw error
      current = parent
    }
  }
}
