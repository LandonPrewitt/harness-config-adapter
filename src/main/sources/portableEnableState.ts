import fs from 'node:fs/promises'
import path from 'node:path'
import type { CanonicalMcpEntry } from '../../shared/ipc'
import { buildConfigManifest, MANIFEST_FILENAME, type ConfigSourcesManifest } from './configManifest'
import { runGitCommand } from './gitUpdate'

const categories = ['skills', 'plugins', 'agents', 'instructions']
const assetPath = new RegExp(`^((?:${categories.join('|')})/[^/]+)(?:/|$)`)
const disabledPrefix = '.disabled/'
type EnableState = {
  paths: Set<string>
  links: Map<string, boolean>
  mcps: Map<string, boolean>
  json: Map<string, { original: string; normalized: string }>
}
const emptyState = (): EnableState => ({ paths: new Set(), links: new Map(), mcps: new Map(), json: new Map() })

export function withEnableState(name: string, state?: EnableState): string {
  const asset = assetPath.exec(name)?.[1]
  return asset && state?.paths.has(asset) ? disabledPrefix + name : name
}

function manifestStates(manifest: ConfigSourcesManifest, saved: EnableState, state?: EnableState) {
  const project = (key: string, link: { disabled?: boolean }) => {
    if (typeof link.disabled === 'boolean') saved.links.set(key, link.disabled)
    delete link.disabled
    if (state?.links.has(key)) link.disabled = state.links.get(key)
  }
  for (const repo of manifest.skillRepos) {
    for (const skill of repo.enabledSkills) project(JSON.stringify(['skill', repo.slug, skill.skillName]), skill)
  }
  for (const repo of manifest.pluginRepos) {
    for (const plugin of repo.enabledPlugins) project(JSON.stringify(['plugin', repo.slug, plugin.pluginName]), plugin)
  }
}

function mcpStates(data: { servers?: Record<string, Partial<CanonicalMcpEntry>> }, saved: EnableState, state?: EnableState) {
  for (const [key, server] of Object.entries(data.servers ?? {})) {
    if (typeof server.enabled === 'boolean') saved.mcps.set(key, server.enabled)
    delete server.enabled
    if (state?.mcps.has(key)) server.enabled = state.mcps.get(key)
    // Saving a toggle also writes the defaults supplied by readCanonicalMcps.
    server.transport ??= server.url ? 'http' : 'stdio'
    server.args ??= []
    server.env ??= {}
    server.headers ??= {}
  }
}

const sortJsonKeys = (_key: string, value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
  : value

export async function workingTreePatch(root: string, from: string, to: string, file: string) {
  await runGitCommand(['diff', '--binary', '--full-index', '--no-renames', '--no-ext-diff', '--no-textconv',
    '--output=' + file, from, to], root)
  return (await fs.stat(file)).size > 0
}

// Repository replacement still uses the original backup; change the clone's working files before installing it.
export async function preserveImportedEnableState(root: string, clone: string) {
  const state = emptyState()
  for (const category of categories) {
    const disabled = await fs.readdir(path.join(root, '.disabled', category), { withFileTypes: true }).catch(() => [])
    for (const entry of disabled) {
      if (!entry.isSymbolicLink()) state.paths.add(`${category}/${entry.name}`)
    }
  }
  manifestStates(await buildConfigManifest(root), state)
  const mcp = await fs.readFile(path.join(root, 'mcps.json'), 'utf8').catch(() => '')
  if (mcp) {
    // Invalid local configuration is still kept in the backup.
    try { mcpStates(JSON.parse(mcp), state) } catch { /* No readable enable state. */ }
  }
  const head = await runGitCommand(['rev-parse', '--verify', 'HEAD'], clone).catch(() => '')
  if (!head) return
  const index = path.join(clone, '.git', 'portable-import-index')
  const patch = index + '.patch'
  try {
    const applied = await portableTree(clone, index, head, state)
    if (await workingTreePatch(clone, head, applied.tree, patch)) {
      await runGitCommand(['apply', '--whitespace=nowarn', '--', patch], clone)
    }
  } finally {
    await Promise.all([index, patch].map(file => fs.rm(file, { force: true })))
  }
}

// Flatten standalone assets to their enabled paths and record where they were stored.
// Repository links carry the same information in sources.json instead of Git paths.
export async function portableTree(
  root: string, index: string, tree: string | undefined, state?: EnableState
) {
  const git = (args: string[], input?: string) => runGitCommand(args, root, input)
  const stage = (args: string[], input?: string) => runGitCommand(args, root, input, index)
  const saved = emptyState()
  const active = new Set<string>()
  const entries = [] as string[]
  const raw = tree ? await git(['ls-tree', '-r', '-z', tree]) : ''
  for (const entry of raw.split('\0').filter(Boolean)) {
    const tab = entry.indexOf('\t')
    const [mode, type, blob] = entry.slice(0, tab).split(' ')
    let name = entry.slice(tab + 1)
    let id = blob
    const disabled = name.startsWith(disabledPrefix)
    const enabledPath = disabled ? name.slice(disabledPrefix.length) : name
    const asset = assetPath.exec(enabledPath)?.[1]
    if (asset) {
      const current = disabled ? saved.paths : active
      const opposite = disabled ? active : saved.paths
      if (opposite.has(asset)) throw new Error('Resolve duplicate enabled and disabled assets before syncing.')
      current.add(asset)
      name = withEnableState(enabledPath, state)
    }
    if ([MANIFEST_FILENAME, 'mcps.json'].includes(name) && mode.startsWith('100') && type === 'blob') {
      const data = JSON.parse(await git(['cat-file', 'blob', blob]))
      const previous = state?.json.get(name)
      const project = name === MANIFEST_FILENAME ? manifestStates : mcpStates
      project(data, saved, state)
      const content = JSON.stringify(data, name === 'mcps.json' ? sortJsonKeys : undefined, 2) + '\n'
      // Reuse an unchanged JSON file exactly as it was stored on that side.
      id = previous && previous.normalized === blob
        ? previous.original : await git(['hash-object', '-w', '--stdin'], content)
      saved.json.set(name, { original: blob, normalized: id })
    }
    entries.push(`${mode} ${id}\t${name}`)
  }
  await stage(['read-tree', '--empty'])
  if (entries.length) await stage(['update-index', '-z', '--index-info'], entries.join('\0') + '\0')
  return { tree: await stage(['write-tree']), state: saved }
}
