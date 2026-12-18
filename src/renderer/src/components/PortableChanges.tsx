import React from 'react'
import type { PortableFileChange } from '@shared/ipc'
import { LocationLink } from './ui/LocationLink'

const categories = {
  skills: 'Skills',
  agents: 'Agents',
  instructions: 'Instructions',
  mcps: 'MCP servers',
  plugins: 'Plugins',
  settings: 'Git sources & settings',
  other: 'Other'
} as const

const badges = {
  added: ['Added', 'bg-emerald-500/10 text-emerald-300'],
  modified: ['Modified', 'bg-amber-500/10 text-amber-200'],
  removed: ['Removed', 'bg-rose-500/10 text-rose-300']
} as const

export function PortableChanges({ changes, root, heading: Heading = 'h3' }: {
  changes: PortableFileChange[]
  root: string
  heading?: 'h3' | 'h5'
}) {
  type Category = keyof typeof categories
  const sections = new Map<Category, Map<string, PortableFileChange[]>>()
  const enabledPath = (path: string) => path.replace(/^\.disabled\//, '')
  const ordered = [...changes].sort((a, b) => enabledPath(a.path).localeCompare(enabledPath(b.path)) || a.path.localeCompare(b.path))
  for (const change of ordered) {
    const [directory, name, ...rest] = enabledPath(change.path).split('/')
    let category: Category = 'other'
    if (name && (directory === 'skills' || directory === 'agents' || directory === 'instructions' || directory === 'plugins')) {
      category = directory
    } else if (change.path === 'mcps.json') {
      category = 'mcps'
    } else if (['.gitignore', 'sources.json', 'asset-groups.json'].includes(change.path)) {
      category = 'settings'
    }
    const asset = rest.length && (category === 'skills' || category === 'plugins')
      ? change.path.slice(0, -rest.join('/').length) : change.path
    const section = sections.get(category) ?? new Map<string, PortableFileChange[]>()
    const files = section.get(asset) ?? []
    files.push(change)
    section.set(asset, files)
    sections.set(category, section)
  }

  return (
    <div className="space-y-2">
      {Object.entries(categories).map(([category, label]) => {
        const section = sections.get(category as Category)
        if (!section) return null
        const count = [...section.values()].reduce((sum, files) => sum + files.length, 0)
        return (
          <section key={category} aria-label={label} className="overflow-hidden rounded-md border border-slate-800">
            <Heading className="flex items-center justify-between gap-2 bg-slate-800/50 px-2.5 py-1.5 font-semibold text-slate-100">
              {label} <span className="font-normal tabular-nums text-slate-400">{count}</span>
            </Heading>
            {[...section].map(([asset, files]) => (
              <div key={asset} className="border-t border-slate-800/70 px-2.5 py-1">
                {files.length > 1 && <div className="py-1 font-mono whitespace-pre-wrap break-all text-slate-300">{asset}</div>}
                <ul className={files.length > 1 ? 'border-l border-slate-800 pl-2' : undefined}>
                  {files.map((file) => {
                    const [status, color] = badges[file.status]
                    const label = files.length > 1 ? file.path.slice(asset.length) : file.path
                    return (
                      <li key={file.path} className="flex min-h-7 items-center justify-between gap-2 py-0.5">
                        <div className="min-w-0 font-mono whitespace-pre-wrap break-all text-slate-300">
                          {file.localPath ? <LocationLink path={file.localPath} basePath={root} displayPath={label} wrap /> : label}
                        </div>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${color}`}>
                          {status}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
