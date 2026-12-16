import React, { useCallback, useRef, useState } from 'react'
import {
  Copy,
  EyeOff,
  FolderInput,
  FolderPlus,
  Link2,
  Plus,
  Plug,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import type {
  CanonicalMcpEntry,
  DiscoveredHarnessAsset,
  SectionGroupsConfig
} from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import { CollapseExpandAllButton } from './CollapseExpandAllButton'
import { BuiltInBadge, HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'
import {
  GroupedAssetSection,
  type GroupedSectionCollapseHandle,
  type GroupedSectionCollapseState
} from './GroupedAssetSection'
import { computeCollapseAllSummary } from '../utils/collapseState'

interface McpsViewProps {
  mcps: CanonicalMcpEntry[]
  discoveredMcps: DiscoveredHarnessAsset[]
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  onSaveMcp: (entry: CanonicalMcpEntry) => Promise<void>
  onDeleteMcp: (serverId: string) => Promise<void>
  onImportDiscovered: (assetId: string) => Promise<void>
  onReplaceDuplicate: (assetId: string) => Promise<void>
  onSetDiscoveredIgnored: (assetId: string, ignored: boolean) => Promise<void>
}

export const McpsView: React.FC<McpsViewProps> = ({
  mcps,
  discoveredMcps,
  groupsConfig,
  onChangeGroups,
  density,
  onDensityChange,
  onSaveMcp,
  onDeleteMcp,
  onImportDiscovered,
  onReplaceDuplicate,
  onSetDiscoveredIgnored
}) => {
  const sortedMcps = mcps
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { sensitivity: 'base' }))
  const visibleDiscovered = discoveredMcps.filter((a) => !a.ignored && !a.isBuiltIn)
  const hiddenDiscovered = discoveredMcps.filter((a) => a.ignored || a.isBuiltIn)
  const createGroupRef = useRef<(() => void) | null>(null)
  const collapseGroupsRef = useRef<GroupedSectionCollapseHandle | null>(null)
  const [groupsAnyExpanded, setGroupsAnyExpanded] = useState(false)
  const handleGroupsCollapseStateChange = useCallback(
    (state: GroupedSectionCollapseState) => {
      setGroupsAnyExpanded(state.anyExpanded)
    },
    []
  )
  const collapseSummary = computeCollapseAllSummary([
    { count: groupsConfig.groups.length, anyExpanded: groupsAnyExpanded }
  ])
  const handleToggleCollapseAll = (): void => {
    if (collapseSummary.anyExpanded) {
      collapseGroupsRef.current?.collapseAll()
    } else {
      collapseGroupsRef.current?.expandAll()
    }
  }
  const [importingId, setImportingId] = useState<string | null>(null)
  const [replacingId, setReplacingId] = useState<string | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [id, setId] = useState('')
  const [transport, setTransport] = useState<'stdio' | 'http' | 'sse'>('stdio')
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [url, setUrl] = useState('')
  const [envText, setEnvText] = useState('')

  const openNew = (): void => {
    setId('')
    setTransport('stdio')
    setCommand('')
    setArgsText('')
    setUrl('')
    setEnvText('')
    setShowModal(true)
  }

  const openEdit = (entry: CanonicalMcpEntry): void => {
    setId(entry.id)
    setTransport(entry.transport)
    setCommand(entry.command ?? '')
    setArgsText((entry.args ?? []).join(' '))
    setUrl(entry.url ?? '')
    setEnvText(
      Object.entries(entry.env ?? {})
        .map(([k, v]) => `${k}=${v}`)
        .join('\n')
    )
    setShowModal(true)
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const env: Record<string, string> = {}
    for (const line of envText.split(/\r?\n/)) {
      const idx = line.indexOf('=')
      if (idx > 0) {
        const key = line.slice(0, idx).trim()
        const val = line.slice(idx + 1).trim()
        if (key) env[key] = val
      }
    }

    await onSaveMcp({
      id: id.trim(),
      transport,
      command: transport === 'stdio' ? command.trim() : undefined,
      args:
        transport === 'stdio' && argsText.trim()
          ? argsText.trim().split(/\s+/)
          : [],
      url: transport !== 'stdio' ? url.trim() : undefined,
      env,
      enabled: true
    })
    setShowModal(false)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">MCP Servers</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Define MCP servers once in your canonical registry; per-harness adapters translate them
            into JSON, JSONC, TOML, or YAML without disturbing other settings.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {collapseSummary.hasCollapsible && (
            <CollapseExpandAllButton
              anyExpanded={collapseSummary.anyExpanded}
              onToggle={handleToggleCollapseAll}
            />
          )}
          <ViewDensityToggle value={density} onChange={onDensityChange} />
          <button
            type="button"
            onClick={() => createGroupRef.current?.()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
            New Group
          </button>
          <button
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add MCP Server
          </button>
        </div>
      </div>

      <GroupedAssetSection
        section="mcps"
        items={sortedMcps}
        getItemId={(server) => server.id}
        config={groupsConfig}
        density={density}
        normalLayout="list"
        onChangeConfig={onChangeGroups}
        createTriggerRef={createGroupRef}
        collapseControlRef={collapseGroupsRef}
        onGroupsCollapseStateChange={handleGroupsCollapseStateChange}
        renderItem={(server, { moveControl, dragProps }) => {
          if (density === 'compact') {
            return (
              <div
                {...dragProps}
                className={`px-3.5 py-2 flex items-center justify-between gap-3 ${
                  server.enabled ? '' : 'opacity-60 hover:opacity-90'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-semibold text-white whitespace-nowrap shrink-0">
                    {server.id}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 shrink-0">
                    {server.transport}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 truncate min-w-0 flex-1">
                    {server.transport === 'stdio'
                      ? `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
                      : server.url}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {moveControl}
                  <button
                    onClick={() => openEdit(server)}
                    className="px-2 py-1 rounded text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => void onDeleteMcp(server.id)}
                    className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={server.enabled}
                    onClick={() => void onSaveMcp({ ...server, enabled: !server.enabled })}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ml-1 ${
                      server.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        server.enabled ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )
          }

          return (
            <div
              {...dragProps}
              className={`rounded-xl border border-slate-800 bg-[#0e121c] ${
                density === 'expanded' ? 'p-5' : 'p-4'
              } flex items-center justify-between gap-4 hover:border-slate-700 transition-colors ${
                server.enabled ? '' : 'opacity-65 hover:opacity-90'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">{server.id}</span>
                  <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                    {server.transport}
                  </span>
                  {!server.enabled && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
                      Disabled
                    </span>
                  )}
                </div>
                <div
                  className={`text-xs font-mono text-slate-400 ${
                    density === 'expanded' ? 'break-all' : 'truncate'
                  }`}
                >
                  {server.transport === 'stdio'
                    ? `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
                    : server.url}
                </div>
                {density === 'expanded' && server.env && Object.keys(server.env).length > 0 && (
                  <div className="text-[11px] font-mono text-slate-500 pt-1">
                    Env: {Object.keys(server.env).join(', ')}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {moveControl}
                <button
                  onClick={() => openEdit(server)}
                  className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={server.enabled}
                  onClick={() => void onSaveMcp({ ...server, enabled: !server.enabled })}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                    server.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      server.enabled ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
                <button
                  onClick={() => void onDeleteMcp(server.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )
        }}
      />

      {sortedMcps.length === 0 && groupsConfig.groups.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
          <Plug className="w-8 h-8 text-slate-600 mx-auto" />
          <div className="text-sm font-medium text-slate-200">No MCP servers configured yet</div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Add your first stdio or HTTP/SSE MCP server here to manage it centrally in{' '}
            <span className="font-mono text-slate-300">mcps.json</span> across all enabled harnesses.
          </p>
        </div>
      )}

      {visibleDiscovered.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-white">
              Found in Harnesses ({visibleDiscovered.length})
            </h2>
          </div>
          <div className="space-y-2.5">
            {visibleDiscovered.map((asset) => (
              <div
                key={asset.id}
                className="rounded-xl border border-indigo-500/25 bg-[#101522] p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-white">{asset.displayName}</span>
                    {asset.isBuiltIn ? (
                      <BuiltInBadge harnessName={asset.harnessName} />
                    ) : (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                        {asset.harnessName}
                      </span>
                    )}
                    {asset.alreadyInCentral && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        <Copy className="w-3 h-3" />
                        Duplicate of Central
                      </span>
                    )}
                    {asset.duplicateHarnesses && asset.duplicateHarnesses.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        <Copy className="w-3 h-3" />
                        Also in {asset.duplicateHarnesses.join(', ')}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono text-slate-400 truncate">
                    {asset.detail || asset.description}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {asset.sourcePath}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => void onSetDiscoveredIgnored(asset.id, true)}
                    title="Ignore (keep local in this harness)"
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    Ignore
                  </button>
                  {asset.canReplace && (
                    <button
                      disabled={replacingId === asset.id}
                      onClick={async () => {
                        setReplacingId(asset.id)
                        try {
                          await onReplaceDuplicate(asset.id)
                        } finally {
                          setReplacingId(null)
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {replacingId === asset.id ? 'Replacing...' : 'Replace'}
                    </button>
                  )}
                  {asset.canImport && (
                    <button
                      disabled={importingId === asset.id}
                      onClick={async () => {
                        setImportingId(asset.id)
                        try {
                          await onImportDiscovered(asset.id)
                        } finally {
                          setImportingId(null)
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <FolderInput className="w-3.5 h-3.5" />
                      {importingId === asset.id ? 'Importing...' : 'Import to Central'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <HiddenDiscoveredDrawer
        items={hiddenDiscovered}
        onRestore={(id) => onSetDiscoveredIgnored(id, false)}
        onImport={(id) => onImportDiscovered(id)}
      />

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
              <h3 className="text-sm font-semibold text-white">Configure MCP Server</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Server ID</label>
                  <input
                    required
                    value={id}
                    onChange={(e) => setId(e.target.value)}
                    placeholder="e.g. github"
                    className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Transport</label>
                  <select
                    value={transport}
                    onChange={(e) => setTransport(e.target.value as 'stdio' | 'http' | 'sse')}
                    className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                  >
                    <option value="stdio">stdio (local command)</option>
                    <option value="http">HTTP (streamable)</option>
                    <option value="sse">SSE</option>
                  </select>
                </div>
              </div>

              {transport === 'stdio' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Command</label>
                    <input
                      required
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      placeholder="e.g. npx"
                      className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Arguments <span className="text-slate-500">(space-separated)</span>
                    </label>
                    <input
                      value={argsText}
                      onChange={(e) => setArgsText(e.target.value)}
                      placeholder="-y @modelcontextprotocol/server-github"
                      className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Server URL</label>
                  <input
                    required
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://mcp.example.com/sse"
                    className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Environment Variables <span className="text-slate-500">(KEY=VALUE per line)</span>
                </label>
                <textarea
                  rows={3}
                  value={envText}
                  onChange={(e) => setEnvText(e.target.value)}
                  placeholder="GITHUB_TOKEN=ghp_..."
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer"
              >
                Save MCP Server
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
