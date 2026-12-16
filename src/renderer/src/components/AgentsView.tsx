import React, { useCallback, useRef, useState } from 'react'
import {
  Bot,
  Copy,
  Edit3,
  EyeOff,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Plus,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import type {
  AgentFileSummary,
  DiscoveredHarnessAsset,
  SectionGroupsConfig,
  TransferMode
} from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import { CollapseExpandAllButton } from './CollapseExpandAllButton'
import { BuiltInBadge, HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'
import { MarkdownEditorModal } from './MarkdownEditorModal'
import {
  GroupedAssetSection,
  type GroupedSectionCollapseHandle,
  type GroupedSectionCollapseState
} from './GroupedAssetSection'
import { computeCollapseAllSummary } from '../utils/collapseState'

interface AgentsViewProps {
  agents: AgentFileSummary[]
  discoveredAgents: DiscoveredHarnessAsset[]
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  onCreate: (input: { name: string; description: string; content: string }) => Promise<void>
  onRead: (id: string) => Promise<string>
  onSave: (id: string, content: string) => Promise<void>
  onToggle: (id: string, enabled: boolean) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onImportDiscovered: (assetId: string, mode?: TransferMode) => Promise<void>
  onReplaceDuplicate: (assetId: string) => Promise<void>
  onSetDiscoveredIgnored: (assetId: string, ignored: boolean) => Promise<void>
  onOpenPath: (targetPath: string) => Promise<void>
}

export const AgentsView: React.FC<AgentsViewProps> = ({
  agents,
  discoveredAgents,
  groupsConfig,
  onChangeGroups,
  density,
  onDensityChange,
  onCreate,
  onRead,
  onSave,
  onToggle,
  onDelete,
  onImportDiscovered,
  onReplaceDuplicate,
  onSetDiscoveredIgnored,
  onOpenPath
}) => {
  const sorted = agents
    .slice()
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
        a.id.localeCompare(b.id)
    )
  const visibleDiscovered = discoveredAgents.filter((a) => !a.ignored && !a.isBuiltIn)
  const hiddenDiscovered = discoveredAgents.filter((a) => a.ignored || a.isBuiltIn)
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

  const [showCreate, setShowCreate] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newContent, setNewContent] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingBody, setEditingBody] = useState('')
  const [saving, setSaving] = useState(false)

  const [importingId, setImportingId] = useState<string | null>(null)
  const [replacingId, setReplacingId] = useState<string | null>(null)

  const enabledCount = sorted.filter((a) => a.enabled).length

  const handleCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newName.trim()) return
    await onCreate({ name: newName, description: newDesc, content: newContent })
    setNewName('')
    setNewDesc('')
    setNewContent('')
    setShowCreate(false)
  }

  const handleEdit = async (id: string): Promise<void> => {
    const body = await onRead(id)
    setEditingId(id)
    setEditingBody(body)
  }

  const handleSave = async (): Promise<void> => {
    if (!editingId) return
    setSaving(true)
    try {
      await onSave(editingId, editingBody)
      setEditingId(null)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Agents</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Centralized subagent & custom agent definitions ({enabledCount} of {sorted.length}{' '}
            enabled).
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
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Agent
          </button>
        </div>
      </div>

      <GroupedAssetSection
        section="agents"
        items={sorted}
        getItemId={(item) => item.id}
        config={groupsConfig}
        density={density}
        normalLayout="grid"
        onChangeConfig={onChangeGroups}
        createTriggerRef={createGroupRef}
        collapseControlRef={collapseGroupsRef}
        onGroupsCollapseStateChange={handleGroupsCollapseStateChange}
        renderItem={(item, { moveControl, dragProps }) => {
          if (density === 'compact') {
            return (
              <div
                {...dragProps}
                className={`px-3.5 py-2 flex items-center justify-between gap-3 ${
                  item.enabled ? '' : 'opacity-60 hover:opacity-90'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Bot className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                    {item.name}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {item.filename}
                  </span>
                  {!item.enabled && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400 shrink-0">
                      Disabled
                    </span>
                  )}
                  {item.description && (
                    <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                      — {item.description}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {moveControl}
                  <button
                    onClick={() => void handleEdit(item.id)}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    title="Edit"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => void onDelete(item.id)}
                    className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    onClick={() => void onToggle(item.id, !item.enabled)}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ml-1 ${
                      item.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        item.enabled ? 'translate-x-4.5' : 'translate-x-1'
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
              className={`rounded-xl border ${density === 'expanded' ? 'p-5' : 'p-4'} flex flex-col justify-between gap-3 transition-all ${
                item.enabled
                  ? 'border-slate-800 bg-[#0e121c] hover:border-slate-700'
                  : 'border-slate-800/60 bg-[#0b0e14] opacity-65 hover:opacity-90'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Bot className="w-4 h-4 text-indigo-400 shrink-0" />
                    <span className="text-sm font-semibold text-white truncate">{item.name}</span>
                    {!item.enabled && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 shrink-0">
                        Disabled
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    onClick={() => void onToggle(item.id, !item.enabled)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      item.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        item.enabled ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                <p
                  className={`text-xs text-slate-400 mt-1.5 ${
                    density === 'expanded' ? '' : 'line-clamp-2'
                  }`}
                >
                  {item.description || 'Custom agent definition.'}
                </p>
                {density === 'expanded' && (
                  <div className="text-[11px] font-mono text-slate-500 mt-2 break-all">
                    {item.filePath}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/70">
                <span className="text-[11px] font-mono text-slate-500 truncate">{item.filename}</span>
                <div className="flex items-center gap-1.5">
                  {moveControl}
                  <button
                    onClick={() => void handleEdit(item.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    onClick={() => void onDelete(item.id)}
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )
        }}
      />

      {sorted.length === 0 && groupsConfig.groups.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
          <Bot className="w-8 h-8 text-slate-600 mx-auto" />
          <div className="text-sm font-medium text-slate-200">No central agents yet</div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Create a custom agent definition here or transfer existing agents found in your
            harnesses below.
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
                    <span className="text-[11px] font-mono text-slate-400">{asset.assetId}</span>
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
                  </div>
                  <p className="text-xs text-slate-400">{asset.description}</p>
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
                  <button
                    onClick={() => void onOpenPath(asset.sourcePath)}
                    title="Open file"
                    className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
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
                      <Trash2 className="w-3.5 h-3.5" />
                      {replacingId === asset.id ? 'Replacing...' : 'Remove Duplicate'}
                    </button>
                  )}
                  {asset.canImport && (
                    <>
                      <button
                        disabled={importingId === asset.id}
                        onClick={async () => {
                          setImportingId(asset.id)
                          try {
                            await onImportDiscovered(asset.id, 'move-and-link')
                          } finally {
                            setImportingId(null)
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <FolderInput className="w-3.5 h-3.5" />
                        {importingId === asset.id ? 'Transferring...' : 'Transfer & Link'}
                      </button>
                      <button
                        disabled={importingId === asset.id}
                        onClick={async () => {
                          setImportingId(asset.id)
                          try {
                            await onImportDiscovered(asset.id, 'copy-keep-original')
                          } finally {
                            setImportingId(null)
                          }
                        }}
                        className="px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Copy (Keep Original)
                      </button>
                    </>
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
        onImport={onImportDiscovered}
        onOpenPath={onOpenPath}
      />

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
              <h3 className="text-sm font-semibold text-white">New Agent Configuration</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Agent Name</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. reviewer"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Description</label>
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="What is this agent's role?"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Agent Prompt (Markdown)
                </label>
                <textarea
                  rows={8}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="# Reviewer&#10;&#10;Review diffs for correctness and regressions..."
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer"
              >
                Create Agent
              </button>
            </div>
          </form>
        </div>
      )}

      {editingId && (
        <MarkdownEditorModal
          title={editingId}
          value={editingBody}
          saving={saving}
          onChange={setEditingBody}
          onSave={handleSave}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  )
}
