import React, { useState } from 'react'
import {
  CheckCircle2,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X
} from 'lucide-react'
import type { CustomHarnessDefinition, HarnessCategory, HarnessStatus, McpFormatKind } from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'

interface HarnessesViewProps {
  harnesses: HarnessStatus[]
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  onToggle: (harnessId: string, enabled: boolean) => Promise<void>
  onRescan: () => Promise<void>
  onAddCustom: (def: Omit<CustomHarnessDefinition, 'id'>) => Promise<void>
  onRemoveCustom: (harnessId: string) => Promise<void>
  onOpenPath: (p: string) => Promise<void>
  onPickDirectory: () => Promise<string | null>
}

export const HarnessesView: React.FC<HarnessesViewProps> = ({
  harnesses,
  density,
  onDensityChange,
  onToggle,
  onRescan,
  onAddCustom,
  onRemoveCustom,
  onOpenPath,
  onPickDirectory
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'detected' | HarnessCategory>('all')
  const [query, setQuery] = useState('')
  const [scanning, setScanning] = useState(false)
  const [showAddModal, setShowAddModal] = useState(false)

  // Custom harness form state
  const [customName, setCustomName] = useState('')
  const [customSkillsPath, setCustomSkillsPath] = useState('')
  const [customMcpPath, setCustomMcpPath] = useState('')
  const [customMcpFormat, setCustomMcpFormat] = useState<McpFormatKind>('mcpServers-json')
  const [customInstructionsPath, setCustomInstructionsPath] = useState('')
  const [customAgentsPath, setCustomAgentsPath] = useState('')

  const filtered = harnesses
    .filter((h) => {
      if (filter === 'active') return h.enabled
      if (filter === 'detected') return h.detected
      if (filter !== 'all') return h.category === filter
      return true
    })
    .filter((h) => {
      if (!query.trim()) return true
      const q = query.toLowerCase()
      return h.name.toLowerCase().includes(q) || h.skillsPath.toLowerCase().includes(q)
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  const handleRescan = async (): Promise<void> => {
    setScanning(true)
    try {
      await onRescan()
    } finally {
      setScanning(false)
    }
  }

  const handleCreateCustom = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!customName.trim() || !customSkillsPath.trim()) return
    await onAddCustom({
      name: customName.trim(),
      skillsPath: customSkillsPath.trim(),
      mcpConfigPath: customMcpPath.trim() || undefined,
      mcpFormat: customMcpPath.trim() ? customMcpFormat : 'none',
      instructionsPath: customInstructionsPath.trim() || undefined,
      agentsPath: customAgentsPath.trim() || undefined
    })
    setCustomName('')
    setCustomSkillsPath('')
    setCustomMcpPath('')
    setCustomInstructionsPath('')
    setCustomAgentsPath('')
    setShowAddModal(false)
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Harnesses</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Toggle which installed harnesses stay in sync, re-scan anytime, or add a custom harness.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void handleRescan()}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/70 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            Re-scan Machine
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Custom Harness
          </button>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `All (${harnesses.length})`],
              ['active', `Active (${harnesses.filter((h) => h.enabled).length})`],
              ['detected', `Detected (${harnesses.filter((h) => h.detected).length})`],
              ['cli', 'CLI Agents'],
              ['ide', 'IDEs'],
              ['extension', 'Extensions'],
              ['custom', 'Custom']
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                filter === key
                  ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                  : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <ViewDensityToggle value={density} onChange={onDensityChange} />
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter harnesses..."
              className="pl-8 pr-3 py-1.5 w-48 rounded-lg bg-slate-900/90 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
            />
          </div>
        </div>
      </div>

      {/* Harness list / grid */}
      {density === 'compact' ? (
        <div className="rounded-xl border border-slate-800/90 bg-[#0e121c] divide-y divide-slate-800/70 overflow-hidden">
          {filtered.map((h) => (
            <div
              key={h.id}
              className={`px-3.5 py-2 flex items-center justify-between gap-3 transition-colors ${
                h.enabled ? 'bg-[#111726]/70' : 'opacity-75 hover:opacity-100'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                  {h.name}
                </span>
                {h.enabled && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 shrink-0">
                    Synced
                  </span>
                )}
                {h.detected && !h.isCustom && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                    Detected
                  </span>
                )}
                {h.conflictCount > 0 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25 shrink-0">
                    {h.conflictCount} conflict{h.conflictCount === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[11px] text-slate-500 hidden md:inline">
                  {h.syncedSkillCount}/{h.existingSkillCount} skills
                </span>
                <button
                  onClick={() => void onOpenPath(h.configRootPath ?? h.skillsPath)}
                  title="Open harness config folder"
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
                {h.isCustom && (
                  <button
                    onClick={() => void onRemoveCustom(h.id)}
                    title="Remove custom harness"
                    className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={h.enabled}
                  onClick={() => void onToggle(h.id, !h.enabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    h.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      h.enabled ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
      <div className={density === 'expanded' ? 'space-y-3' : 'grid grid-cols-1 lg:grid-cols-2 gap-3'}>
        {filtered.map((h) => (
          <div
            key={h.id}
            className={`rounded-xl border p-4 transition-all ${
              h.enabled
                ? 'border-indigo-500/35 bg-[#111726]'
                : 'border-slate-800/90 bg-[#0e121c]/80 opacity-85 hover:opacity-100'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-white">{h.name}</span>
                  {h.enabled && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                      <CheckCircle2 className="w-3 h-3" />
                      Synced
                    </span>
                  )}
                  {h.detected && !h.isCustom && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      Detected
                    </span>
                  )}
                  {h.conflictCount > 0 && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25">
                      {h.conflictCount} conflict{h.conflictCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <div className="mt-2 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                    <span className="text-slate-500">Skills:</span>
                    <span className="truncate">{h.skillsPath}</span>
                  </div>
                  {h.mcpConfigPath && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                      <span className="text-slate-500">MCP:</span>
                      <span className="truncate">{h.mcpConfigPath}</span>
                    </div>
                  )}
                  {h.instructionsPath && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                      <span className="text-slate-500">Instructions:</span>
                      <span className="truncate">{h.instructionsPath}</span>
                    </div>
                  )}
                  {h.agentsPath && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                      <span className="text-slate-500">Agents:</span>
                      <span className="truncate">{h.agentsPath}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Toggle */}
              <button
                type="button"
                role="switch"
                aria-checked={h.enabled}
                onClick={() => void onToggle(h.id, !h.enabled)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  h.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    h.enabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-400">
              <div className="flex items-center gap-3">
                <span>{h.syncedSkillCount} linked</span>
                <span>·</span>
                <span>{h.existingSkillCount} in folder</span>
                {h.mcpFormat !== 'none' && (
                  <>
                    <span>·</span>
                    <span className="font-mono text-slate-500">{h.mcpFormat}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => void onOpenPath(h.configRootPath ?? h.skillsPath)}
                  title="Open harness config folder"
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
                {h.isCustom && (
                  <button
                    onClick={() => void onRemoveCustom(h.id)}
                    title="Remove custom harness"
                    className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Add Custom Harness Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => void handleCreateCustom(e)}
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
              <h3 className="text-sm font-semibold text-white">Add Custom Harness</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Harness Name
                </label>
                <input
                  required
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. My Custom Agent"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Global Skills Directory
                </label>
                <div className="flex gap-2">
                  <input
                    required
                    value={customSkillsPath}
                    onChange={(e) => setCustomSkillsPath(e.target.value)}
                    placeholder="C:\Users\you\.my-agent\skills"
                    className="flex-1 rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await onPickDirectory()
                      if (picked) setCustomSkillsPath(picked)
                    }}
                    className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Global Instructions File <span className="text-slate-500">(optional)</span>
                </label>
                <input
                  value={customInstructionsPath}
                  onChange={(e) => setCustomInstructionsPath(e.target.value)}
                  placeholder="C:\Users\you\.my-agent\AGENTS.md"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Agents Directory <span className="text-slate-500">(optional)</span>
                </label>
                <input
                  value={customAgentsPath}
                  onChange={(e) => setCustomAgentsPath(e.target.value)}
                  placeholder="C:\Users\you\.my-agent\agents"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  MCP Config Path <span className="text-slate-500">(optional)</span>
                </label>
                <input
                  value={customMcpPath}
                  onChange={(e) => setCustomMcpPath(e.target.value)}
                  placeholder="C:\Users\you\.my-agent\mcp.json"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              {customMcpPath.trim() && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    MCP Config Format
                  </label>
                  <select
                    value={customMcpFormat}
                    onChange={(e) => setCustomMcpFormat(e.target.value as McpFormatKind)}
                    className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="mcpServers-json">Standard JSON (mcpServers)</option>
                    <option value="vscode-servers-json">VS Code JSON (servers)</option>
                    <option value="opencode-mcp-json">OpenCode JSON (mcp)</option>
                    <option value="codex-toml">Codex TOML (mcp_servers)</option>
                    <option value="goose-yaml">Goose YAML (extensions)</option>
                  </select>
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer"
              >
                Add & Enable
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
