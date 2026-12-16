import React, { useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  EyeOff,
  FolderGit2,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Link2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import type {
  CentralSkillSummary,
  ClonedSourceRepo,
  ConflictItem,
  DiscoveredHarnessAsset,
  RepoUpdateCheckResult,
  SectionGroupsConfig,
  TransferMode
} from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import { BuiltInBadge, HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'
import { MarkdownEditorModal } from './MarkdownEditorModal'
import { GroupedAssetSection } from './GroupedAssetSection'

interface SkillsViewProps {
  skills: CentralSkillSummary[]
  disabledSkills: CentralSkillSummary[]
  skillsDirPath: string
  repos: ClonedSourceRepo[]
  discoveredAssets: DiscoveredHarnessAsset[]
  conflicts: ConflictItem[]
  onOpenConflicts: () => void
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  onCreateSkill: (input: { name: string; description: string; instructions: string }) => Promise<void>
  onReadSkill: (skillId: string) => Promise<string>
  onSaveSkill: (skillId: string, content: string) => Promise<void>
  onToggleSkillEnabled: (skillId: string, enabled: boolean) => Promise<void>
  onDeleteSkill: (skillId: string) => Promise<void>
  onImportDiscovered: (assetId: string, mode?: TransferMode) => Promise<void>
  onReplaceDuplicate: (assetId: string) => Promise<void>
  onSetDiscoveredIgnored: (assetId: string, ignored: boolean) => Promise<void>
  onOpenPath: (targetPath: string) => Promise<void>
  onCloneRepo: (repoUrl: string) => Promise<void>
  onCheckRepoUpdates: (slug: string) => Promise<RepoUpdateCheckResult>
  onPullRepo: (slug: string) => Promise<void>
  onToggleRepoSkill: (
    slug: string,
    relativePath: string,
    skillName: string,
    enabled: boolean
  ) => Promise<void>
  onRemoveRepo: (slug: string) => Promise<void>
}

export const SkillsView: React.FC<SkillsViewProps> = ({
  skills,
  disabledSkills,
  skillsDirPath,
  repos,
  discoveredAssets,
  conflicts,
  onOpenConflicts,
  groupsConfig,
  onChangeGroups,
  density,
  onDensityChange,
  onCreateSkill,
  onReadSkill,
  onSaveSkill,
  onToggleSkillEnabled,
  onDeleteSkill,
  onImportDiscovered,
  onReplaceDuplicate,
  onSetDiscoveredIgnored,
  onOpenPath,
  onCloneRepo,
  onCheckRepoUpdates,
  onPullRepo,
  onToggleRepoSkill,
  onRemoveRepo
}) => {
  const allCentralSkills = [
    ...skills.map((s) => ({ ...s, enabled: true })),
    ...disabledSkills.map((s) => ({ ...s, enabled: false }))
  ].sort(
    (a, b) =>
      a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }) ||
      a.id.localeCompare(b.id)
  )
  const discoveredSkillsAll = discoveredAssets.filter((a) => a.kind === 'skill')
  const discoveredSkillsAndPlugins = discoveredSkillsAll.filter((a) => !a.ignored && !a.isBuiltIn)
  const hiddenDiscoveredSkills = discoveredSkillsAll.filter((a) => a.ignored || a.isBuiltIn)
  const duplicatesBySkillId = new Map<string, DiscoveredHarnessAsset[]>()
  for (const asset of discoveredSkillsAndPlugins) {
    if (asset.alreadyInCentral) {
      const key = asset.assetId.toLowerCase()
      const list = duplicatesBySkillId.get(key) ?? []
      list.push(asset)
      duplicatesBySkillId.set(key, list)
    }
  }
  const conflictsBySkillId = new Map<string, ConflictItem[]>()
  for (const conflict of conflicts) {
    const key = conflict.assetId.toLowerCase()
    const list = conflictsBySkillId.get(key) ?? []
    list.push(conflict)
    conflictsBySkillId.set(key, list)
  }
  const [subTab, setSubTab] = useState<'skills' | 'discovered' | 'repos'>('skills')
  const createGroupRef = useRef<(() => void) | null>(null)
  const [importingId, setImportingId] = useState<string | null>(null)
  const [replacingId, setReplacingId] = useState<string | null>(null)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newBody, setNewBody] = useState('')

  const [editingSkillId, setEditingSkillId] = useState<string | null>(null)
  const [editingContent, setEditingContent] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  const [repoUrl, setRepoUrl] = useState('')
  const [cloning, setCloning] = useState(false)
  const [repoStage, setRepoStage] = useState<
    Record<string, 'idle' | 'checking' | 'up-to-date' | 'updates-available' | 'pulling'>
  >({})
  const [collapsedRepos, setCollapsedRepos] = useState<Record<string, boolean>>({})

  const handleCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newName.trim()) return
    await onCreateSkill({ name: newName, description: newDesc, instructions: newBody })
    setNewName('')
    setNewDesc('')
    setNewBody('')
    setShowCreateModal(false)
  }

  const handleOpenEditor = async (skillId: string): Promise<void> => {
    const content = await onReadSkill(skillId)
    setEditingSkillId(skillId)
    setEditingContent(content)
  }

  const handleSaveEditor = async (): Promise<void> => {
    if (!editingSkillId) return
    setSavingEdit(true)
    try {
      await onSaveSkill(editingSkillId, editingContent)
      setEditingSkillId(null)
    } finally {
      setSavingEdit(false)
    }
  }

  const handleClone = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!repoUrl.trim()) return
    setCloning(true)
    try {
      await onCloneRepo(repoUrl.trim())
      setRepoUrl('')
    } finally {
      setCloning(false)
    }
  }

  const handleCheckOrPull = async (slug: string): Promise<void> => {
    const current = repoStage[slug] ?? 'idle'
    if (current === 'updates-available') {
      setRepoStage((prev) => ({ ...prev, [slug]: 'pulling' }))
      try {
        await onPullRepo(slug)
        setRepoStage((prev) => ({ ...prev, [slug]: 'up-to-date' }))
      } catch {
        setRepoStage((prev) => ({ ...prev, [slug]: 'updates-available' }))
      }
      return
    }

    setRepoStage((prev) => ({ ...prev, [slug]: 'checking' }))
    try {
      const check = await onCheckRepoUpdates(slug)
      setRepoStage((prev) => ({
        ...prev,
        [slug]: check.hasUpdates ? 'updates-available' : 'up-to-date'
      }))
    } catch {
      setRepoStage((prev) => ({ ...prev, [slug]: 'idle' }))
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Skills</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Author local skills or shallow-clone open-source repos and toggle individual skills on/off.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onOpenPath(skillsDirPath)}
            title={`Open ${skillsDirPath}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-slate-300" />
            Open Folder
          </button>
          {subTab === 'skills' && (
            <button
              type="button"
              onClick={() => createGroupRef.current?.()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
              New Group
            </button>
          )}
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Local Skill
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
        <button
          onClick={() => setSubTab('skills')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            subTab === 'skills'
              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Central Skills ({skills.length}/{allCentralSkills.length})
        </button>
        <button
          onClick={() => setSubTab('discovered')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            subTab === 'discovered'
              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Found in Harnesses ({discoveredSkillsAndPlugins.length})
        </button>
        <button
          onClick={() => setSubTab('repos')}
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
            subTab === 'repos'
              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <FolderGit2 className="w-3.5 h-3.5" />
          Cloned Git Repos ({repos.length})
        </button>
        </div>
        <ViewDensityToggle value={density} onChange={onDensityChange} />
      </div>

      {subTab === 'discovered' ? (
        <div className="space-y-4">
        {discoveredSkillsAndPlugins.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
            <Sparkles className="w-8 h-8 text-slate-600 mx-auto" />
            <div className="text-sm font-medium text-slate-200">
              No unmanaged skills found in other harnesses
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              All detected skills in your enabled harnesses are already in your central folder or
              hidden below.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {discoveredSkillsAndPlugins.map((asset) => (
              <div
                key={asset.id}
                className="rounded-xl border border-slate-800 bg-[#0e121c] p-4 flex flex-wrap items-center justify-between gap-4 hover:border-slate-700 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {asset.kind}
                    </span>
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
                    title="Open in Explorer"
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
                      <Link2 className="w-3.5 h-3.5" />
                      {replacingId === asset.id ? 'Replacing...' : 'Replace with Link'}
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
                        title="Move to central folder and replace original with a link (Recommended)"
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
                        title="Copy to central folder while keeping the original copy in this harness"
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
        )}
        <HiddenDiscoveredDrawer
          items={hiddenDiscoveredSkills}
          onRestore={(id) => onSetDiscoveredIgnored(id, false)}
          onImport={onImportDiscovered}
          onOpenPath={onOpenPath}
        />
        </div>
      ) : subTab === 'skills' ? (
        <div className="space-y-4">
          <GroupedAssetSection
            section="skills"
            items={allCentralSkills}
            getItemId={(skill) => skill.id}
            config={groupsConfig}
            density={density}
            normalLayout="grid"
            onChangeConfig={onChangeGroups}
            createTriggerRef={createGroupRef}
            renderItem={(skill, { moveControl, dragProps }) => {
              const dupes = duplicatesBySkillId.get(skill.id.toLowerCase()) ?? []
              const skillConflicts = conflictsBySkillId.get(skill.id.toLowerCase()) ?? []
              if (density === 'compact') {
                return (
                  <div
                    {...dragProps}
                    className={`px-3.5 py-2 flex items-center justify-between gap-3 transition-colors ${
                      skill.enabled ? '' : 'opacity-60 hover:opacity-90'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                        {skill.displayName}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
                          !skill.enabled
                            ? 'bg-slate-800 text-slate-400'
                            : skill.origin === 'repo'
                              ? 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
                              : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {!skill.enabled
                          ? 'disabled'
                          : skill.origin === 'repo'
                            ? skill.repoSlug
                            : 'local'}
                      </span>
                      {skillConflicts.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onOpenConflicts()
                          }}
                          title={`Conflict in ${skillConflicts.map((c) => c.harnessName).join(', ')} — click to resolve`}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {skillConflicts.length === 1
                            ? `Conflict (${skillConflicts[0].harnessName})`
                            : `${skillConflicts.length} conflicts`}
                        </button>
                      )}
                      {dupes.length > 0 && (
                        <span
                          title={dupes.map((d) => d.harnessName).join(', ')}
                          className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          {dupes.length === 1
                            ? `Duplicate in ${dupes[0].harnessName}`
                            : `Duplicate in ${dupes.length} harnesses`}
                        </span>
                      )}
                      {skill.description && dupes.length === 0 && (
                        <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                          — {skill.description}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {dupes.length === 1 && (
                        <button
                          disabled={replacingId === dupes[0].id}
                          onClick={async () => {
                            setReplacingId(dupes[0].id)
                            try {
                              await onReplaceDuplicate(dupes[0].id)
                            } finally {
                              setReplacingId(null)
                            }
                          }}
                          title={`Replace duplicate in ${dupes[0].harnessName} with a link to central`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/30 cursor-pointer disabled:opacity-50"
                        >
                          <Link2 className="w-3 h-3" />
                          {replacingId === dupes[0].id ? 'Replacing...' : 'Replace'}
                        </button>
                      )}
                      {dupes.length > 1 && (
                        <button
                          onClick={() => setSubTab('discovered')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/30 cursor-pointer"
                        >
                          <Link2 className="w-3 h-3" />
                          Resolve ({dupes.length})
                        </button>
                      )}
                      {moveControl}
                      <button
                        onClick={() => void handleOpenEditor(skill.id)}
                        title="Edit SKILL.md"
                        className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void onDeleteSkill(skill.id)}
                        title={
                          skill.origin === 'repo' ? 'Unlink from central skills' : 'Delete skill'
                        }
                        className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={skill.enabled}
                        onClick={() => void onToggleSkillEnabled(skill.id, !skill.enabled)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ml-1 ${
                          skill.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            skill.enabled ? 'translate-x-4.5' : 'translate-x-1'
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
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                    skill.enabled
                      ? 'border-slate-800 bg-[#0e121c] hover:border-slate-700'
                      : 'border-slate-800/60 bg-[#0b0e14] opacity-65 hover:opacity-90'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="text-sm font-semibold text-white truncate">
                          {skill.displayName}
                        </span>
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                            !skill.enabled
                              ? 'bg-slate-800 text-slate-400'
                              : skill.origin === 'repo'
                                ? 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
                                : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {!skill.enabled
                            ? 'disabled'
                            : skill.origin === 'repo'
                              ? `repo: ${skill.repoSlug}`
                              : 'local'}
                        </span>
                        {skillConflicts.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenConflicts()
                            }}
                            title={`Duplicate/conflict in ${skillConflicts.map((c) => c.harnessName).join(', ')} — click to resolve`}
                            className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {skillConflicts.length === 1
                              ? `Conflict (${skillConflicts[0].harnessName})`
                              : `${skillConflicts.length} conflicts`}
                          </button>
                        )}
                        {dupes.map((d) => (
                          <span
                            key={d.id}
                            className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0"
                          >
                            <Copy className="w-2.5 h-2.5" />
                            Duplicate in {d.harnessName}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={skill.enabled}
                        title={
                          skill.enabled ? 'Disable skill across all harnesses' : 'Enable skill'
                        }
                        onClick={() => void onToggleSkillEnabled(skill.id, !skill.enabled)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          skill.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            skill.enabled ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                    <p
                      className={`text-xs text-slate-400 mt-1.5 ${
                        density === 'expanded' ? '' : 'line-clamp-2'
                      }`}
                    >
                      {skill.description || 'No description in SKILL.md frontmatter.'}
                    </p>
                    {density === 'expanded' && (
                      <div className="text-[11px] font-mono text-slate-500 mt-2 break-all">
                        {skill.skillPath}
                      </div>
                    )}
                    {dupes.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {dupes.map((d) => (
                          <button
                            key={d.id}
                            disabled={replacingId === d.id}
                            onClick={async () => {
                              setReplacingId(d.id)
                              try {
                                await onReplaceDuplicate(d.id)
                              } finally {
                                setReplacingId(null)
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/30 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Link2 className="w-3 h-3" />
                            {replacingId === d.id
                              ? 'Replacing...'
                              : `Replace duplicate in ${d.harnessName}`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-800/70">
                    <span className="text-[11px] font-mono text-slate-500 truncate">
                      {skill.id}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {moveControl}
                      <button
                        onClick={() => void handleOpenEditor(skill.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        onClick={() => void onDeleteSkill(skill.id)}
                        title={
                          skill.origin === 'repo' ? 'Unlink from central skills' : 'Delete skill'
                        }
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

          {allCentralSkills.length === 0 && groupsConfig.groups.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-3">
              <BookOpen className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-200">No central skills yet</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Create your first skill locally or switch to the{' '}
                <button
                  onClick={() => setSubTab('repos')}
                  className="text-indigo-400 hover:underline cursor-pointer"
                >
                  Cloned Git Repos
                </button>{' '}
                tab to import skills from an open-source repository.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Clone bar */}
          <form
            onSubmit={(e) => void handleClone(e)}
            className="rounded-xl border border-slate-800 bg-[#0e121c] p-4 flex flex-wrap items-center gap-2.5"
          >
            <input
              type="text"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/agent-skills.git (or SSH git@...)"
              className="flex-1 min-w-[260px] rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={cloning || !repoUrl.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white transition-colors cursor-pointer"
            >
              {cloning ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Cloning...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Shallow Clone Repo
                </>
              )}
            </button>
          </form>

          {/* Cloned repos list */}
          {repos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
              <FolderGit2 className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-200">No cloned repositories yet</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Paste any public or private Git URL above. We shallow-clone it into{' '}
                <span className="font-mono text-slate-300">.sources/</span> so you can toggle
                individual skills on and pull upstream updates with one click.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {repos.map((repo) => {
                const isCollapsed = Boolean(collapsedRepos[repo.slug])
                const enabledInRepo = repo.skills.filter((s) => s.enabled).length
                return (
                <div
                  key={repo.slug}
                  className="rounded-xl border border-slate-800 bg-[#0e121c] overflow-hidden"
                >
                  <div
                    className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#111622] ${
                      isCollapsed ? '' : 'border-b border-slate-800/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedRepos((prev) => ({ ...prev, [repo.slug]: !prev[repo.slug] }))
                      }
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                    >
                      <span className="text-slate-400 group-hover:text-slate-200 shrink-0">
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-white">{repo.slug}</span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                            {repo.branch} @ {repo.commitShort || 'HEAD'}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                            {enabledInRepo}/{repo.skills.length} in central
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                          {repo.remoteUrl}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      {(() => {
                        const stage = repoStage[repo.slug] ?? 'idle'
                        const busy = stage === 'checking' || stage === 'pulling'
                        const hasUpdates = stage === 'updates-available'
                        const upToDate = stage === 'up-to-date'
                        return (
                          <button
                            onClick={() => void handleCheckOrPull(repo.slug)}
                            disabled={busy}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                              hasUpdates
                                ? 'bg-indigo-500 hover:bg-indigo-400 text-white border-indigo-400 shadow-sm shadow-indigo-500/20'
                                : upToDate
                                  ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/25'
                                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                            }`}
                          >
                            {hasUpdates ? (
                              <Download className="w-3.5 h-3.5" />
                            ) : upToDate ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                            )}
                            {stage === 'checking'
                              ? 'Checking...'
                              : stage === 'pulling'
                                ? 'Downloading...'
                                : hasUpdates
                                  ? 'Download Updates'
                                  : upToDate
                                    ? 'Up to Date'
                                    : 'Check for Updates'}
                          </button>
                        )
                      })()}
                      <button
                        onClick={() => void onRemoveRepo(repo.slug)}
                        title="Remove cloned repo"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {!isCollapsed && (
                  <div className="p-4">
                    {repo.skills.length === 0 ? (
                      <div className="text-xs text-slate-500">
                        No <span className="font-mono">SKILL.md</span> folders discovered in this
                        repository.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="text-[11px] text-slate-400 pb-1">
                          Choose which skills from this repo to add to your{' '}
                          <span className="text-slate-200 font-medium">Central Skills</span> (and
                          sync to your harnesses):
                        </div>
                        {repo.skills.map((skill) => (
                          <div
                            key={`${repo.slug}:${skill.relativePath}`}
                            className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                              skill.enabled
                                ? 'border-emerald-500/25 bg-emerald-950/15'
                                : 'border-slate-800/80 bg-[#0b0e14] hover:border-slate-700'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-medium text-slate-100 whitespace-nowrap shrink-0">
                                  {skill.displayName}
                                </span>
                                <span className="text-[10px] font-mono text-slate-500 truncate">
                                  {skill.relativePath}
                                </span>
                              </div>
                              {skill.description && (
                                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                  {skill.description}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void onToggleRepoSkill(
                                  repo.slug,
                                  skill.relativePath,
                                  skill.skillName,
                                  !skill.enabled
                                )
                              }
                              title={
                                skill.enabled
                                  ? 'Remove from Central Skills and unlink from harnesses'
                                  : 'Add to Central Skills and sync to enabled harnesses'
                              }
                              className={`group inline-flex items-center justify-center gap-1.5 min-w-[118px] px-3 py-1.5 rounded-lg text-[11px] font-medium shrink-0 transition-colors cursor-pointer ${
                                skill.enabled
                                  ? 'bg-emerald-500/15 hover:bg-rose-500/20 text-emerald-300 hover:text-rose-200 border border-emerald-500/30 hover:border-rose-500/35'
                                  : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border border-indigo-500/30'
                              }`}
                            >
                              {skill.enabled ? (
                                <>
                                  <span className="inline-flex items-center gap-1.5 group-hover:hidden">
                                    <Check className="w-3.5 h-3.5" />
                                    In Central
                                  </span>
                                  <span className="hidden group-hover:inline-flex items-center gap-1.5">
                                    <X className="w-3.5 h-3.5" />
                                    Remove
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5" />
                                  Add to Central
                                </>
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  )}
                </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Create Local Skill Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => void handleCreate(e)}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
              <h3 className="text-sm font-semibold text-white">Create Local Skill</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Skill Name</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. code-review-checklist"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Description</label>
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="When should agents activate this skill?"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Instructions (Markdown)
                </label>
                <textarea
                  rows={7}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="# Instructions&#10;&#10;Describe the steps and conventions..."
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white cursor-pointer"
              >
                Create Skill
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inline Skill Editor Modal */}
      {editingSkillId && (
        <MarkdownEditorModal
          title={`${editingSkillId}/SKILL.md`}
          value={editingContent}
          saving={savingEdit}
          saveLabel="Save SKILL.md"
          onChange={setEditingContent}
          onSave={handleSaveEditor}
          onClose={() => setEditingSkillId(null)}
        />
      )}
    </div>
  )
}
