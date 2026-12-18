import fs from 'node:fs/promises'
import path from 'node:path'
import type { PluginFormat } from '../../shared/ipc'

const manifests: Array<[PluginFormat, string]> = [
  ['claude-code', '.claude-plugin/plugin.json'],
  ['codex', '.codex-plugin/plugin.json'],
  ['cursor', '.cursor-plugin/plugin.json'],
  ['antigravity', '.antigravity-plugin/plugin.json'],
  ['gemini-cli', '.gemini-plugin/plugin.json'],
  ['gemini-cli', 'gemini-extension.json'],
  ['generic', 'plugin.json']
]

export async function declarativePluginManifests(directory: string, onError?: (error: unknown) => void) {
  const missing = (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') onError?.(error)
    return undefined
  }
  const entries = await Promise.all(manifests.map(async ([format, relative]) => {
    const manifest: Record<string, unknown> | undefined = await fs.readFile(path.join(directory, relative), 'utf8')
      .then(raw => JSON.parse(raw)).catch(missing)
    if (!manifest || typeof manifest.name !== 'string' || !manifest.name.trim()) return undefined
    if (format === 'generic') {
      const hints = await Promise.all(['mcp_config.json', 'rules', 'hooks.json'].map(hint =>
        fs.stat(path.join(directory, hint)).catch(missing)))
      if (hints.some(Boolean)) return { format: 'antigravity' as const, manifest, relative }
    }
    return { format, manifest, relative }
  }))
  return entries.filter(entry => entry !== undefined)
}
