import fs from 'node:fs/promises'
import path from 'node:path'

// Context Mode ships its multi-harness release inside the source checkout.
// Check the release itself, including real paths, before using it as a sync source.
export async function contextModeBundle(sourceDir: string): Promise<string | undefined> {
  const root = await fs.realpath(sourceDir)
  for (const directory of [root, path.join(root, 'plugins', 'claude-code')]) {
    try {
      if (await fs.realpath(directory) !== directory) continue
      const manifest = path.join(directory, 'package.json')
      if (!(await fs.lstat(manifest)).isFile()) continue
      const pkg = JSON.parse(await fs.readFile(manifest, 'utf8'))
      if (pkg?.name !== 'context-mode' ||
          pkg.repository?.url !== 'git+https://github.com/mksglu/context-mode.git' ||
          pkg.exports?.['./server'] !== './opencode/plugin.js') continue
      const entry = path.join(directory, 'opencode', 'plugin.js')
      if (await fs.realpath(entry) === entry && (await fs.stat(entry)).isFile()) return directory
    } catch (error) {
      if (!(error instanceof SyntaxError) && !['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
  }
}
