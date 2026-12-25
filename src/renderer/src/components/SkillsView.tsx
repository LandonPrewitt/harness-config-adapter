import { compareNames } from '../utils/compareNames'
import { LocationLink } from './ui/LocationLink'
import { ConfigOriginBadge } from './ui/ConfigOriginBadge'
import React, { useRef, useState } from 'react'
import { motion } from 'motion/react'
import type {
  AppearanceStyle,
  CentralSkillSummary,
  ClonedSourceRepo,
  ConflictItem,
  DiscoveredHarnessAsset,
  RepoUpdateCheckResult,
  SectionGroupsConfig,
  TransferMode
} from '@shared/ipc'
import {
  AlertTriangleIcon,
  BookOpenIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  EyeOffIcon,
  FileCodeIcon,
  FileTextIcon,
  FolderIcon,
  FolderInputIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GitBranchIcon,
  LinkIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SparklesIcon,
  TrashIcon,
  XIcon
} from './icons/AnimatedIcons'
import {
  AnimatedModal,
  BuiltInAssetBadge,
  BuiltInAssetNotice,
  Collapsible,
  CopyUrlButton,
  FadeSlide,
  HideAllBuiltInButton,
  IconButton,
  InlineSyncIndicator,
  PasteUrlButton,
  RepoItemToggleButton,
  RepoUrlLink,
  TabularActions,
  TabularActiveCell,
  TabularHeaderBar,
  TabularOriginCell,
  TabularRow,
  Tooltip,
  tabularSubTabClass,
  useConfirmDelete,
  type TabularColumn
} from './ui'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import {
  StatusFilterToggle,
  filterByEnabledStatus,
  type EnabledStatusFilter
} from './StatusFilterToggle'
import { CollapseExpandAllButton } from './CollapseExpandAllButton'
import { HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'
import { DeleteDiscoveredButton } from './DeleteDiscoveredAsset'
import { MarkdownEditorModal } from './MarkdownEditorModal'
import {
  GroupedAssetSection,
  type GroupedSectionCollapseHandle
} from './GroupedAssetSection'
import {
  buildCollapsedAllByKeyMap,
  buildExpandedAllByKeyMap,
  hasAnyCollapsible
} from '../utils/collapseState'

const SKILLS_TABULAR_COLUMNS: readonly TabularColumn[] = [
  { key: 'name', label: 'Skill / Group', width: 'minmax(0, 1fr)' },
  { key: 'origin', label: 'Origin', width: '140px' },
  { key: 'files', label: 'Files', width: '88px' },
  { key: 'actions', label: 'Actions', width: '132px', align: 'right' },
  { key: 'active', label: 'Active', width: '64px', align: 'right' }
]

interface SkillsViewProps {
  openDiscovered?: boolean
  skills: CentralSkillSummary[]
  disabledSkills: CentralSkillSummary[]
  syncingIds?: ReadonlySet<string>
  skillsDirPath: string
  repos: ClonedSourceRepo[]
  discoveredAssets: DiscoveredHarnessAsset[]
  conflicts: ConflictItem[]
  onOpenConflicts: () => void
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  appearanceStyle?: AppearanceStyle
  onCreateSkill: (input: { name: string; description: string; instructions: string }) => Promise<void>
  onReadSkill: (skillId: string) => Promise<string>
  onSaveSkill: (skillId: string, content: string) => Promise<void>
  onReadSkillFile: (skillId: string, relativePath: string) => Promise<string>
  onSaveSkillFile: (skillId: string, relativePath: string, content: string) => Promise<void>
  onToggleSkillEnabled: (skillId: string, enabled: boolean) => Promise<void>
  onDeleteSkill: (skillId: string) => Promise<void>
  onImportDiscovered: (assetId: string, mode?: TransferMode) => Promise<void>
  onReplaceDuplicate: (assetId: string) => Promise<void>
  onSetDiscoveredIgnored: (assetId: string, ignored: boolean) => Promise<void>
  onSetDiscoveredIgnoredBatch?: (assetIds: string[], ignored: boolean) => Promise<void>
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
  syncingIds,
  skillsDirPath,
  repos,
  openDiscovered,
  discoveredAssets,
  conflicts,
  onOpenConflicts,
  groupsConfig,
  onChangeGroups,
  density,
  onDensityChange,
  appearanceStyle = 'classic',
  onCreateSkill,
  onReadSkill,
  onSaveSkill,
  onReadSkillFile,
  onSaveSkillFile,
  onToggleSkillEnabled,
  onDeleteSkill,
  onImportDiscovered,
  onReplaceDuplicate,
  onSetDiscoveredIgnored,
  onSetDiscoveredIgnoredBatch,
  onOpenPath,
  onCloneRepo,
  onCheckRepoUpdates,
  onPullRepo,
  onToggleRepoSkill,
  onRemoveRepo
}) => {
  const confirmDelete = useConfirmDelete()
  const requestDeleteSkill = (
    skill: CentralSkillSummary,
    trigger: HTMLButtonElement
  ): void => {
    const isRepo = skill.origin === 'repo'
    confirmDelete(
      {
        title: isRepo ? 'Unlink skill?' : 'Delete skill?',
        description: isRepo ? (
          <>
            Remove <strong>{skill.displayName}</strong> from your central skills and synced
            harnesses. It will remain in{' '}
            {skill.repoSlug ? (
              <>
                the <strong>{skill.repoSlug}</strong> repository
              </>
            ) : (
              'its cloned repository'
            )}
            .
          </>
        ) : (
          <>
            Permanently delete <strong>{skill.displayName}</strong> from your central skills and
            remove its synced links and copies from harnesses.
          </>
        ),
        confirmLabel: isRepo ? 'Unlink' : 'Delete',
        errorMessage: 'Failed to delete skill',
        onConfirm: () => onDeleteSkill(skill.id)
      },
      trigger
    )
  }

  const requestRemoveRepo = (repo: ClonedSourceRepo, trigger: HTMLButtonElement): void => {
    confirmDelete(
      {
        title: 'Remove cloned repository?',
        description: (
          <>
            Remove cloned skill repository <strong>{repo.slug}</strong> and unlink its skills from
            your central folder.
          </>
        ),
        confirmLabel: 'Remove',
        errorMessage: 'Failed to remove cloned repository',
        onConfirm: () => onRemoveRepo(repo.slug)
      },
      trigger
    )
  }

  const allCentralSkills = [
    ...skills.map((s) => ({ ...s, enabled: true })),
    ...disabledSkills.map((s) => ({ ...s, enabled: false }))
  ].sort(
    (a, b) =>
      compareNames(a.displayName, b.displayName) ||
      a.id.localeCompare(b.id)
  )
  const discoveredSkillsAll = discoveredAssets.filter((a) => a.kind === 'skill')
  const discoveredSkillsAndPlugins = discoveredSkillsAll.filter((a) => !a.ignored)
  const hiddenDiscoveredSkills = discoveredSkillsAll.filter((a) => a.ignored)
  const builtInVisibleSkills = discoveredSkillsAndPlugins.filter((a) => a.isBuiltIn)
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
  const [subTab, setSubTab] = useState<'skills' | 'discovered' | 'repos'>(
    openDiscovered ? 'discovered' : 'skills'
  )
  const [statusFilter, setStatusFilter] = useState<EnabledStatusFilter>('all')
  const filteredCentralSkills = filterByEnabledStatus(
    allCentralSkills,
    statusFilter,
    (skill) => skill.enabled
  )
  const statusCounts = {
    all: allCentralSkills.length,
    enabled: skills.length,
    disabled: disabledSkills.length
  }
  const createGroupRef = useRef<(() => void) | null>(null)
  const collapseGroupsRef = useRef<GroupedSectionCollapseHandle | null>(null)
  const [importingId, setImportingId] = useState<string | null>(null)
  const [replacingId, setReplacingId] = useState<string | null>(null)
  const [hidingAllBuiltIn, setHidingAllBuiltIn] = useState(false)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newBody, setNewBody] = useState('')

  const [editingFile, setEditingFile] = useState<{ skillId: string; relativePath: string } | null>(
    null
  )
  const [editingContent, setEditingContent] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [expandedSkills, setExpandedSkills] = useState<Record<string, boolean>>({})

  const toggleSkillExpanded = (skillId: string): void => {
    setExpandedSkills((prev) => ({ ...prev, [skillId]: !prev[skillId] }))
  }

  const [repoUrl, setRepoUrl] = useState('')
  const [cloning, setCloning] = useState(false)
  const [repoStage, setRepoStage] = useState<
    Record<string, 'idle' | 'checking' | 'up-to-date' | 'updates-available' | 'pulling'>
  >({})
  const [expandedRepos, setExpandedRepos] = useState<Record<string, boolean>>({})

  const repoSlugs = repos.map((r) => r.slug)
  const hasCollapsible =
    subTab === 'skills'
      ? hasAnyCollapsible([groupsConfig.groups.length])
      : subTab === 'repos'
        ? hasAnyCollapsible([repoSlugs.length])
        : false

  const handleExpandAll = (): void => {
    if (subTab === 'skills') {
      collapseGroupsRef.current?.expandAll()
    } else if (subTab === 'repos') {
      setExpandedRepos(buildExpandedAllByKeyMap(repoSlugs))
    }
  }

  const handleCollapseAll = (): void => {
    if (subTab === 'skills') {
      collapseGroupsRef.current?.collapseAll()
    } else if (subTab === 'repos') {
      setExpandedRepos(buildCollapsedAllByKeyMap())
    }
  }

  const handleCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newName.trim()) return
    await onCreateSkill({ name: newName, description: newDesc, instructions: newBody })
    setNewName('')
    setNewDesc('')
    setNewBody('')
    setShowCreateModal(false)
  }

  const handleOpenEditor = async (skillId: string, relativePath = 'SKILL.md'): Promise<void> => {
    const content =
      relativePath === 'SKILL.md'
        ? await onReadSkill(skillId)
        : await onReadSkillFile(skillId, relativePath)
    setEditingFile({ skillId, relativePath })
    setEditingContent(content)
  }

  const handleSaveEditor = async (): Promise<void> => {
    if (!editingFile) return
    setSavingEdit(true)
    try {
      if (editingFile.relativePath === 'SKILL.md') {
        await onSaveSkill(editingFile.skillId, editingContent)
      } else {
        await onSaveSkillFile(editingFile.skillId, editingFile.relativePath, editingContent)
      }
      setEditingFile(null)
    } finally {
      setSavingEdit(false)
    }
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const renderSkillFilesPanel = (skill: CentralSkillSummary & { enabled: boolean }): React.ReactNode => {
    const files = skill.files ?? []
    const grouped = new Map<string, typeof files>()
    for (const file of files) {
      const slashIdx = file.relativePath.lastIndexOf('/')
      const dirKey = slashIdx === -1 ? '' : file.relativePath.slice(0, slashIdx)
      const list = grouped.get(dirKey) ?? []
      list.push(file)
      grouped.set(dirKey, list)
    }
    const dirKeys = Array.from(grouped.keys()).sort((a, b) => {
      if (a === '') return -1
      if (b === '') return 1
      return compareNames(a, b)
    })

    return (
      <div className="border-t border-slate-800/70 bg-[#0a0d14] px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Files ({files.length})
          </span>
          <IconButton
            size="xs"
            tooltip="Open skill folder"
            onClick={(e) => {
              e.stopPropagation()
              void onOpenPath(skill.skillPath)
            }}
          >
            <FolderOpenIcon size={14} />
          </IconButton>
        </div>

        {files.length === 0 ? (
          <div className="text-[11px] text-slate-500">No files</div>
        ) : (
          <div className="space-y-2">
            {dirKeys.map((dirKey) => {
              const dirFiles = grouped.get(dirKey) ?? []
              return (
                <div key={dirKey || '__root__'} className="space-y-1">
                  {dirKey && (
                    <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 pt-0.5">
                      <FolderIcon size={12} className="text-indigo-400/80 shrink-0" />
                      <span>{dirKey}/</span>
                    </div>
                  )}
                  <div className={dirKey ? 'pl-4 space-y-1' : 'space-y-1'}>
                    {dirFiles.map((file) => {
                      const isMd = /\.(md|mdx|markdown)$/i.test(file.name)
                      return (
                        <button
                          key={file.relativePath}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleOpenEditor(skill.id, file.relativePath)
                          }}
                          className="w-full flex items-center justify-between gap-3 rounded-lg border border-slate-800/70 bg-[#0e121c] hover:border-indigo-500/40 hover:bg-slate-900/70 px-2.5 py-1.5 text-left transition-colors cursor-pointer group"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {isMd ? (
                              <FileTextIcon size={14} className="text-indigo-400 shrink-0" />
                            ) : (
                              <FileCodeIcon size={14} className="text-cyan-400 shrink-0" />
                            )}
                            <span className="text-xs font-mono text-slate-200 group-hover:text-white truncate">
                              {file.name}
                            </span>
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {formatFileSize(file.sizeBytes)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  const renderTabularSkillFilesPanel = (
    skill: CentralSkillSummary & { enabled: boolean },
    depth: number,
    isExpanded: boolean
  ): React.ReactNode => {
    const files = skill.files ?? []
    const grouped = new Map<string, typeof files>()
    for (const file of files) {
      const slashIdx = file.relativePath.lastIndexOf('/')
      const dirKey = slashIdx === -1 ? '' : file.relativePath.slice(0, slashIdx)
      const list = grouped.get(dirKey) ?? []
      list.push(file)
      grouped.set(dirKey, list)
    }
    const dirKeys = Array.from(grouped.keys()).sort((a, b) => {
      if (a === '') return -1
      if (b === '') return 1
      return compareNames(a, b)
    })

    return (
      <div
        inert={!isExpanded}
        style={{ paddingLeft: `${36 + depth * 16}px` }}
        className="bg-[#090b10] border-t border-white/[0.06] pr-3.5 py-2 space-y-1"
      >
        <div className="flex items-center justify-between gap-2 pb-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500">
            Files ({files.length})
          </span>
          <IconButton
            size="xs"
            tooltip="Open skill folder"
            onClick={(e) => {
              e.stopPropagation()
              void onOpenPath(skill.skillPath)
            }}
          >
            <FolderOpenIcon size={13} />
          </IconButton>
        </div>

        {files.length === 0 ? (
          <div className="text-[11px] text-slate-500 py-0.5">No files</div>
        ) : (
          <div className="space-y-1">
            {dirKeys.map((dirKey) => {
              const dirFiles = grouped.get(dirKey) ?? []
              return (
                <div key={dirKey || '__root__'} className="space-y-0.5">
                  {dirKey && (
                    <div className="flex items-center gap-1.5 text-[10.5px] font-mono text-slate-500 px-2 pt-1">
                      <FolderIcon size={11} className="text-indigo-400/80 shrink-0" />
                      <span>{dirKey}/</span>
                    </div>
                  )}
                  <div className={dirKey ? 'pl-3 space-y-0.5' : 'space-y-0.5'}>
                    {dirFiles.map((file) => {
                      const isMd = /\.(md|mdx|markdown)$/i.test(file.name)
                      return (
                        <button
                          key={file.relativePath}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleOpenEditor(skill.id, file.relativePath)
                          }}
                          className="w-full flex items-center justify-between gap-3 rounded-[5px] px-2 py-1 font-mono text-[11px] text-slate-300 hover:bg-white/[0.05] hover:text-white text-left transition-colors cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            {isMd ? (
                              <FileTextIcon size={13} className="text-indigo-400 shrink-0" />
                            ) : (
                              <FileCodeIcon size={13} className="text-cyan-400 shrink-0" />
                            )}
                            <span className="truncate">{file.name}</span>
                          </span>
                          <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                            {formatFileSize(file.sizeBytes)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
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

  const isTabular = appearanceStyle === 'tabular'

  return (
    <div className={isTabular ? 'space-y-4' : 'space-y-5'}>
      {isTabular ? (
        <TabularHeaderBar
          title="Skills"
          leftExtra={
            <div className="flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => setSubTab('skills')}
                className={tabularSubTabClass(subTab === 'skills')}
              >
                <BookOpenIcon size={13} />
                Central ({skills.length}/{allCentralSkills.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('discovered')}
                className={tabularSubTabClass(subTab === 'discovered')}
              >
                <SparklesIcon size={13} />
                Discovered ({discoveredSkillsAndPlugins.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('repos')}
                className={tabularSubTabClass(subTab === 'repos')}
              >
                <GitBranchIcon size={13} />
                Git Repos ({repos.length})
              </button>
            </div>
          }
          controls={
            <>
              {subTab === 'skills' && (
                <StatusFilterToggle
                  value={statusFilter}
                  onChange={setStatusFilter}
                  counts={statusCounts}
                />
              )}
              {hasCollapsible && (
                <CollapseExpandAllButton
                  onExpandAll={handleExpandAll}
                  onCollapseAll={handleCollapseAll}
                />
              )}
              <ViewDensityToggle value={density} onChange={onDensityChange} />
            </>
          }
          actions={
            <>
              <IconButton
                variant="subtle"
                size="sm"
                tooltip={`Open ${skillsDirPath}`}
                onClick={() => void onOpenPath(skillsDirPath)}
              >
                <FolderOpenIcon size={15} />
              </IconButton>
              {subTab === 'skills' && (
                <IconButton
                  variant="subtle"
                  size="sm"
                  tooltip="New group"
                  onClick={() => createGroupRef.current?.()}
                >
                  <FolderPlusIcon size={15} className="text-indigo-400" />
                </IconButton>
              )}
              <IconButton
                variant="primary"
                size="sm"
                tooltip="New local skill"
                data-tour="new-skill"
                onClick={() => setShowCreateModal(true)}
              >
                <PlusIcon size={15} />
              </IconButton>
            </>
          }
        />
      ) : (
        <>
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold text-white">Skills</h1>
              <Tooltip content={`${skills.length} of ${allCentralSkills.length} enabled`}>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-300 border border-slate-700/70">
                  {skills.length}/{allCentralSkills.length}
                </span>
              </Tooltip>
            </div>
            <div className="flex items-center gap-2">
              <IconButton
                variant="subtle"
                size="md"
                tooltip={`Open ${skillsDirPath}`}
                onClick={() => void onOpenPath(skillsDirPath)}
              >
                <FolderOpenIcon size={16} />
              </IconButton>
              {subTab === 'skills' && (
                <IconButton
                  variant="subtle"
                  size="md"
                  tooltip="New group"
                  onClick={() => createGroupRef.current?.()}
                >
                  <FolderPlusIcon size={16} className="text-indigo-400" />
                </IconButton>
              )}
              <IconButton
                variant="primary"
                size="md"
                tooltip="New local skill"
                data-tour="new-skill"
                onClick={() => setShowCreateModal(true)}
              >
                <PlusIcon size={16} />
              </IconButton>
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSubTab('skills')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'skills'
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <BookOpenIcon size={14} />
                Central ({skills.length}/{allCentralSkills.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('discovered')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'discovered'
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <SparklesIcon size={14} />
                Discovered ({discoveredSkillsAndPlugins.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('repos')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'repos'
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <GitBranchIcon size={14} />
                Git Repos ({repos.length})
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {subTab === 'skills' && (
                <StatusFilterToggle
                  value={statusFilter}
                  onChange={setStatusFilter}
                  counts={statusCounts}
                />
              )}
              {hasCollapsible && (
                <CollapseExpandAllButton
                  onExpandAll={handleExpandAll}
                  onCollapseAll={handleCollapseAll}
                />
              )}
              <ViewDensityToggle value={density} onChange={onDensityChange} />
            </div>
          </div>
        </>
      )}

      {subTab === 'discovered' ? (
        <FadeSlide key="tab-discovered" direction="up" distance={4} duration={0.11} className="space-y-4">
            {builtInVisibleSkills.length >= 2 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/20 bg-sky-500/5 px-3.5 py-2">
                <span className="text-xs text-sky-200/90">
                  {builtInVisibleSkills.length} built-in harness skills detected — recommended to hide instead of centralizing.
                </span>
                <HideAllBuiltInButton
                  count={builtInVisibleSkills.length}
                  busy={hidingAllBuiltIn}
                  onClick={async () => {
                    setHidingAllBuiltIn(true)
                    try {
                      const ids = builtInVisibleSkills.map((a) => a.id)
                      if (onSetDiscoveredIgnoredBatch) {
                        await onSetDiscoveredIgnoredBatch(ids, true)
                      } else {
                        for (const id of ids) await onSetDiscoveredIgnored(id, true)
                      }
                    } finally {
                      setHidingAllBuiltIn(false)
                    }
                  }}
                />
              </div>
            )}
            {discoveredSkillsAndPlugins.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
                <SparklesIcon size={28} className="text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">No unmanaged skills found</div>
              </div>
            ) : (
              <div className="space-y-3">
                {discoveredSkillsAndPlugins.map((asset) => (
                  <div
                    key={asset.id}
                    className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 transition-colors ${
                      asset.isBuiltIn
                        ? 'border-sky-500/25 bg-[#0e1420] hover:border-sky-500/40'
                        : 'border-slate-800 bg-[#0e121c] hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {asset.kind}
                        </span>
                        <span className="text-sm font-semibold text-white">{asset.displayName}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                          {asset.harnessName}
                        </span>
                        {asset.isBuiltIn && (
                          <BuiltInAssetBadge
                            harnessName={asset.harnessName}
                            reason={asset.builtInReason}
                          />
                        )}
                        {asset.alreadyInCentral && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                            <CopyIcon size={12} />
                            Duplicate
                          </span>
                        )}
                        {asset.duplicateHarnesses && asset.duplicateHarnesses.length > 0 && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                            <CopyIcon size={12} />
                            Also in {asset.duplicateHarnesses.join(', ')}
                          </span>
                        )}
                      </div>
                      {asset.isBuiltIn && (
                        <BuiltInAssetNotice
                          harnessName={asset.harnessName}
                          reason={asset.builtInReason}
                        />
                      )}
                      {asset.description && (
                        <p className="text-xs text-slate-400">{asset.description}</p>
                      )}
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        <LocationLink path={asset.sourcePath} />
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <IconButton
                        size="md"
                        variant={asset.isBuiltIn ? 'info' : 'ghost'}
                        active={Boolean(asset.isBuiltIn)}
                        tooltip={
                          asset.isBuiltIn
                            ? 'Hide from Discover (recommended for built-in)'
                            : 'Ignore (keep local in harness)'
                        }
                        onClick={() => void onSetDiscoveredIgnored(asset.id, true)}
                      >
                        <EyeOffIcon size={15} />
                      </IconButton>
                      <DeleteDiscoveredButton asset={asset} />
                      <IconButton
                        size="md"
                        variant="subtle"
                        tooltip={
                          window.api.platform === 'darwin'
                            ? 'Open in Finder'
                            : window.api.platform === 'win32'
                              ? 'Open in Explorer'
                              : 'Open folder'
                        }
                        onClick={() => void onOpenPath(asset.sourcePath)}
                      >
                        <FolderOpenIcon size={15} />
                      </IconButton>
                      {asset.canReplace && (
                        <IconButton
                          size="md"
                          variant="subtle"
                          disabled={replacingId === asset.id}
                          tooltip={
                            replacingId === asset.id
                              ? 'Replacing…'
                              : 'Replace duplicate with link'
                          }
                          className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 hover:border-cyan-500/40"
                          onClick={async () => {
                            setReplacingId(asset.id)
                            try {
                              await onReplaceDuplicate(asset.id)
                            } finally {
                              setReplacingId(null)
                            }
                          }}
                        >
                          <LinkIcon size={15} animate={replacingId === asset.id} />
                        </IconButton>
                      )}
                      {asset.canImport && (
                        <>
                          <IconButton
                            size="md"
                            variant={asset.isBuiltIn ? 'subtle' : 'primary'}
                            disabled={importingId === asset.id}
                            tooltip={
                              importingId === asset.id
                                ? 'Transferring…'
                                : asset.isBuiltIn
                                  ? 'Move to central & link (not recommended for built-in)'
                                  : 'Move to central & link (recommended)'
                            }
                            onClick={async () => {
                              setImportingId(asset.id)
                              try {
                                await onImportDiscovered(asset.id, 'move-and-link')
                              } finally {
                                setImportingId(null)
                              }
                            }}
                          >
                            <FolderInputIcon size={15} animate={importingId === asset.id} />
                          </IconButton>
                          <IconButton
                            size="md"
                            variant="subtle"
                            disabled={importingId === asset.id}
                            tooltip="Copy to central (keep original)"
                            onClick={async () => {
                              setImportingId(asset.id)
                              try {
                                await onImportDiscovered(asset.id, 'copy-keep-original')
                              } finally {
                                setImportingId(null)
                              }
                            }}
                          >
                            <CopyIcon size={15} />
                          </IconButton>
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
          </FadeSlide>
        ) : subTab === 'skills' ? (
          <FadeSlide key="tab-skills" direction="up" distance={4} duration={0.11} className="space-y-4">
            <GroupedAssetSection
              section="skills"
              items={filteredCentralSkills}
              getItemId={(skill) => skill.id}
              getSearchText={(item) => [item.displayName, item.description, item.repoSlug].join(" ")}
              config={groupsConfig}
              density={density}
              appearanceStyle={appearanceStyle}
              tabularColumns={SKILLS_TABULAR_COLUMNS}
              normalLayout="grid"
              hideEmptyGroups={statusFilter !== 'all'}
              onChangeConfig={onChangeGroups}
              createTriggerRef={createGroupRef}
              collapseControlRef={collapseGroupsRef}
              getGroupCopyPath={(_group, groupSkills) => {
                const repoSlugsSet = new Set(
                  groupSkills
                    .filter((s) => s.origin === 'repo' && s.repoSlug)
                    .map((s) => s.repoSlug as string)
                )
                if (
                  groupSkills.length > 0 &&
                  repoSlugsSet.size === 1 &&
                  groupSkills.every((s) => s.origin === 'repo')
                ) {
                  const slug = Array.from(repoSlugsSet)[0]
                  const repo = repos.find((r) => r.slug === slug)
                  if (repo?.repoPath) return repo.repoPath
                }
                return skillsDirPath
              }}
              renderItem={(skill, { moveControl, dragProps, depth, gridTemplate }) => {
                const dupes = duplicatesBySkillId.get(skill.id.toLowerCase()) ?? []
                const skillConflicts = conflictsBySkillId.get(skill.id.toLowerCase()) ?? []
                const isExpanded = Boolean(expandedSkills[skill.id])
                const fileCount = skill.files?.length ?? 1
                const extraFileCount = Math.max(0, fileCount - 1)
                const handleRowClick = (e: React.MouseEvent<HTMLDivElement>): void => {
                  dragProps.onClick?.(e)
                  if (e.shiftKey || e.ctrlKey || e.metaKey) return
                  if ((e.target as HTMLElement).closest('button, a, input')) return
                  toggleSkillExpanded(skill.id)
                }

                if (isTabular && gridTemplate) {
                  return (
                    <TabularRow
                      gridTemplate={gridTemplate}
                      dragProps={dragProps}
                      enabled={skill.enabled}
                      expanded={isExpanded}
                      density={density}
                      interactive
                      onClick={handleRowClick}
                      expandedContent={() => renderTabularSkillFilesPanel(skill, depth, isExpanded)}
                    >
                      <div
                        style={{ paddingLeft: depth * 16 }}
                        className={`flex ${
                          density === 'compact' ? 'items-center' : 'items-start'
                        } gap-1.5 min-w-0`}
                      >
                        <motion.span
                          animate={{ rotate: isExpanded ? 90 : 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className={`inline-flex shrink-0 text-slate-500 ${
                            density === 'compact' ? '' : 'mt-0.5'
                          }`}
                        >
                          <ChevronRightIcon size={13} />
                        </motion.span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-xs font-medium text-slate-50 truncate">
                              {skill.displayName}
                            </span>
                            {skillConflicts.length > 0 && (
                              <Tooltip
                                content={`Conflict in ${skillConflicts.map((c) => c.harnessName).join(', ')} — resolve`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onOpenConflicts()
                                  }}
                                  className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer transition-colors"
                                >
                                  <AlertTriangleIcon size={10} />
                                  {skillConflicts.length === 1
                                    ? skillConflicts[0].harnessName
                                    : `${skillConflicts.length} conflicts`}
                                </button>
                              </Tooltip>
                            )}
                            {dupes.length > 0 && (
                              <Tooltip
                                content={`Duplicate in ${dupes.map((d) => d.harnessName).join(', ')}`}
                              >
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0">
                                  <CopyIcon size={10} />
                                  {dupes.length === 1
                                    ? dupes[0].harnessName
                                    : `${dupes.length} dupes`}
                                </span>
                              </Tooltip>
                            )}
                            {density === 'compact' && skill.description && (
                              <span className="text-[10.5px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                                — {skill.description}
                              </span>
                            )}
                          </div>
                          {density !== 'compact' && skill.description && (
                            <p
                              className={`text-[10.5px] text-slate-500 leading-snug ${
                                density === 'expanded' ? 'mt-0.5' : 'truncate'
                              }`}
                            >
                              {skill.description}
                            </p>
                          )}
                          {density === 'expanded' && (
                            <div className="text-[10.5px] font-mono text-slate-500 mt-1 break-all">
                              <LocationLink path={skill.skillPath} hideCopy wrap />
                            </div>
                          )}
                        </div>
                      </div>

                      <TabularOriginCell
                        enabled={skill.enabled}
                        origin={skill.origin}
                        repoSlug={skill.repoSlug}
                      />

                      <div className="min-w-0 overflow-hidden">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleSkillExpanded(skill.id)
                          }}
                          className={
                            fileCount > 1
                              ? 'max-w-full truncate font-mono text-[10.5px] text-indigo-300 px-1.5 py-0.5 rounded-[5px] bg-indigo-500/[0.12] hover:bg-indigo-500/[0.24] transition-colors cursor-pointer whitespace-nowrap'
                              : 'max-w-full truncate font-mono text-[10.5px] text-slate-500 hover:text-slate-300 px-1 py-0.5 rounded-[5px] hover:bg-white/[0.04] transition-colors cursor-pointer whitespace-nowrap'
                          }
                        >
                          {fileCount} {fileCount === 1 ? 'file' : 'files'}
                        </button>
                      </div>

                      <TabularActions softShow={isExpanded}>
                        {dupes.length === 1 && (
                          <IconButton
                            size="xs"
                            variant="subtle"
                            disabled={replacingId === dupes[0].id}
                            tooltip={
                              replacingId === dupes[0].id
                                ? 'Replacing…'
                                : `Replace duplicate in ${dupes[0].harnessName} with link`
                            }
                            className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                            onClick={async () => {
                              setReplacingId(dupes[0].id)
                              try {
                                await onReplaceDuplicate(dupes[0].id)
                              } finally {
                                setReplacingId(null)
                              }
                            }}
                          >
                            <LinkIcon size={13} animate={replacingId === dupes[0].id} />
                          </IconButton>
                        )}
                        {dupes.length > 1 && (
                          <IconButton
                            size="xs"
                            variant="subtle"
                            tooltip={`Resolve ${dupes.length} duplicates`}
                            className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                            onClick={() => setSubTab('discovered')}
                          >
                            <LinkIcon size={13} />
                          </IconButton>
                        )}
                        {moveControl}
                        <CopyUrlButton
                          url={skill.skillPath}
                          tooltip={`Copy path: ${skill.skillPath}`}
                          copiedTooltip="Copied path"
                          size="xs"
                          iconSize={13}
                        />
                        <IconButton
                          size="xs"
                          tooltip="Edit SKILL.md"
                          onClick={() => void handleOpenEditor(skill.id)}
                        >
                          <PencilIcon size={13} />
                        </IconButton>
                        <IconButton
                          size="xs"
                          variant="danger"
                          tooltip={
                            skill.origin === 'repo'
                              ? 'Unlink from central skills'
                              : 'Delete skill'
                          }
                          aria-label={
                            skill.origin === 'repo'
                              ? `Unlink ${skill.displayName}`
                              : `Delete ${skill.displayName}`
                          }
                          onClick={(e) => requestDeleteSkill(skill, e.currentTarget)}
                        >
                          <TrashIcon size={13} />
                        </IconButton>
                      </TabularActions>

                      <TabularActiveCell
                        checked={skill.enabled}
                        syncing={syncingIds?.has(skill.id)}
                        tooltip={skill.enabled ? 'Disable skill' : 'Enable skill'}
                        ariaLabel={`Toggle ${skill.displayName}`}
                        onToggle={() => void onToggleSkillEnabled(skill.id, !skill.enabled)}
                      />
                    </TabularRow>
                  )
                }
                if (density === 'compact') {
                  return (
                    <div className={skill.enabled ? '' : 'opacity-60 hover:opacity-90'}>
                      <div
                        {...dragProps}
                        onClick={handleRowClick}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-900/40 transition-colors"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <motion.span
                            animate={{ rotate: isExpanded ? 90 : 0 }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className="inline-flex shrink-0 text-slate-400"
                          >
                            <ChevronRightIcon size={14} />
                          </motion.span>
                          <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                            {skill.displayName}
                          </span>
                          <ConfigOriginBadge asset={skill} compact />
                          {extraFileCount > 0 && (
                            <Tooltip
                              content={`${extraFileCount} supporting file${extraFileCount === 1 ? '' : 's'}`}
                            >
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/25 shrink-0">
                                +{extraFileCount} {extraFileCount === 1 ? 'file' : 'files'}
                              </span>
                            </Tooltip>
                          )}
                          {skillConflicts.length > 0 && (
                            <Tooltip
                              content={`Conflict in ${skillConflicts.map((c) => c.harnessName).join(', ')} — resolve`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onOpenConflicts()
                                }}
                                className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer transition-colors"
                              >
                                <AlertTriangleIcon size={11} />
                                {skillConflicts.length === 1
                                  ? `Conflict (${skillConflicts[0].harnessName})`
                                  : `${skillConflicts.length} conflicts`}
                              </button>
                            </Tooltip>
                          )}
                          {dupes.length > 0 && (
                            <Tooltip content={`Duplicate in ${dupes.map((d) => d.harnessName).join(', ')}`}>
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0">
                                <CopyIcon size={11} />
                                {dupes.length === 1
                                  ? dupes[0].harnessName
                                  : `${dupes.length} duplicates`}
                              </span>
                            </Tooltip>
                          )}
                          {skill.description && dupes.length === 0 && (
                            <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                              — {skill.description}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {dupes.length === 1 && (
                            <IconButton
                              size="xs"
                              variant="subtle"
                              disabled={replacingId === dupes[0].id}
                              tooltip={
                                replacingId === dupes[0].id
                                  ? 'Replacing…'
                                  : `Replace duplicate in ${dupes[0].harnessName} with link`
                              }
                              className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                              onClick={async () => {
                                setReplacingId(dupes[0].id)
                                try {
                                  await onReplaceDuplicate(dupes[0].id)
                                } finally {
                                  setReplacingId(null)
                                }
                              }}
                            >
                              <LinkIcon size={13} animate={replacingId === dupes[0].id} />
                            </IconButton>
                          )}
                          {dupes.length > 1 && (
                            <IconButton
                              size="xs"
                              variant="subtle"
                              tooltip={`Resolve ${dupes.length} duplicates`}
                              className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                              onClick={() => setSubTab('discovered')}
                            >
                              <LinkIcon size={13} />
                            </IconButton>
                          )}
                          {moveControl}
                          <CopyUrlButton
                            url={skill.skillPath}
                            tooltip={`Copy path: ${skill.skillPath}`}
                            copiedTooltip="Copied path"
                            size="xs"
                            iconSize={14}
                          />
                          <IconButton
                            size="xs"
                            tooltip="Edit SKILL.md"
                            onClick={() => void handleOpenEditor(skill.id)}
                          >
                            <PencilIcon size={14} />
                          </IconButton>
                          <IconButton
                            size="xs"
                            variant="danger"
                            tooltip={
                              skill.origin === 'repo'
                                ? 'Unlink from central skills'
                                : 'Delete skill'
                            }
                            aria-label={
                              skill.origin === 'repo'
                                ? `Unlink ${skill.displayName}`
                                : `Delete ${skill.displayName}`
                            }
                            onClick={(e) => requestDeleteSkill(skill, e.currentTarget)}
                          >
                            <TrashIcon size={14} />
                          </IconButton>
                          <InlineSyncIndicator syncing={syncingIds?.has(skill.id)} className="ml-0.5" />
                          <Tooltip content={skill.enabled ? 'Disable skill' : 'Enable skill'}>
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
                          </Tooltip>
                        </div>
                      </div>
                      <Collapsible open={isExpanded}>
                        {() => renderSkillFilesPanel(skill)}
                      </Collapsible>
                    </div>
                  )
                }

                return (
                  <div
                    {...dragProps}
                    onClick={handleRowClick}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer ${
                      skill.enabled
                        ? 'border-slate-800 bg-[#0e121c] hover:border-slate-700'
                        : 'border-slate-800/60 bg-[#0b0e14] opacity-65 hover:opacity-90'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <motion.span
                            animate={{ rotate: isExpanded ? 90 : 0 }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className="inline-flex shrink-0 text-slate-400"
                          >
                            <ChevronRightIcon size={14} />
                          </motion.span>
                          <span className="text-sm font-semibold text-white truncate">
                            {skill.displayName}
                          </span>
                          <ConfigOriginBadge asset={skill} />
                          {extraFileCount > 0 && (
                            <Tooltip
                              content={`${extraFileCount} supporting file${extraFileCount === 1 ? '' : 's'}`}
                            >
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/25 shrink-0">
                                +{extraFileCount} {extraFileCount === 1 ? 'file' : 'files'}
                              </span>
                            </Tooltip>
                          )}
                          {skillConflicts.length > 0 && (
                            <Tooltip
                              content={`Conflict in ${skillConflicts.map((c) => c.harnessName).join(', ')} — resolve`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onOpenConflicts()
                                }}
                                className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer transition-colors"
                              >
                                <AlertTriangleIcon size={11} />
                                {skillConflicts.length === 1
                                  ? `Conflict (${skillConflicts[0].harnessName})`
                                  : `${skillConflicts.length} conflicts`}
                              </button>
                            </Tooltip>
                          )}
                          {dupes.map((d) => (
                            <span
                              key={d.id}
                              className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0"
                            >
                              <CopyIcon size={11} />
                              Duplicate in {d.harnessName}
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <InlineSyncIndicator syncing={syncingIds?.has(skill.id)} />
                          <Tooltip content={skill.enabled ? 'Disable skill' : 'Enable skill'}>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={skill.enabled}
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
                          </Tooltip>
                        </div>
                      </div>
                      {skill.description && (
                        <p
                          className={`text-xs text-slate-400 mt-1.5 ${
                            density === 'expanded' ? '' : 'line-clamp-2'
                          }`}
                        >
                          {skill.description}
                        </p>
                      )}
                      {density === 'expanded' && (
                        <div className="text-[11px] font-mono text-slate-500 mt-2 break-all">
                          <LocationLink path={skill.skillPath} hideCopy wrap />
                        </div>
                      )}
                      {dupes.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {dupes.map((d) => (
                            <IconButton
                              key={d.id}
                              size="sm"
                              variant="subtle"
                              disabled={replacingId === d.id}
                              tooltip={
                                replacingId === d.id
                                  ? 'Replacing…'
                                  : `Replace duplicate in ${d.harnessName} with link`
                              }
                              className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
                              onClick={async () => {
                                setReplacingId(d.id)
                                try {
                                  await onReplaceDuplicate(d.id)
                                } finally {
                                  setReplacingId(null)
                                }
                              }}
                            >
                              <LinkIcon size={14} animate={replacingId === d.id} />
                            </IconButton>
                          ))}
                        </div>
                      )}
                      <Collapsible open={isExpanded} className="-mx-4 mt-3">
                        {() => renderSkillFilesPanel(skill)}
                      </Collapsible>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-800/70">
                      <span className="text-[11px] font-mono text-slate-500 truncate">
                        {skill.id}
                      </span>
                      <div className="flex items-center gap-1">
                        {moveControl}
                        <CopyUrlButton
                          url={skill.skillPath}
                          tooltip={`Copy path: ${skill.skillPath}`}
                          copiedTooltip="Copied path"
                          size="sm"
                          iconSize={14}
                        />
                        <IconButton
                          size="sm"
                          tooltip="Edit SKILL.md"
                          onClick={() => void handleOpenEditor(skill.id)}
                        >
                          <PencilIcon size={14} />
                        </IconButton>
                        <IconButton
                          size="sm"
                          variant="danger"
                          tooltip={
                            skill.origin === 'repo'
                              ? 'Unlink from central skills'
                              : 'Delete skill'
                          }
                          aria-label={
                            skill.origin === 'repo'
                              ? `Unlink ${skill.displayName}`
                              : `Delete ${skill.displayName}`
                          }
                          onClick={(e) => requestDeleteSkill(skill, e.currentTarget)}
                        >
                          <TrashIcon size={14} />
                        </IconButton>
                      </div>
                    </div>
                  </div>
                )
              }}
            />

            {allCentralSkills.length === 0 && groupsConfig.groups.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
                <BookOpenIcon size={28} className="text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">No central skills</div>
              </div>
            )}

            {allCentralSkills.length > 0 && filteredCentralSkills.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-8 text-center text-xs text-slate-400">
                No {statusFilter} skills.
              </div>
            )}
          </FadeSlide>
        ) : (
          <FadeSlide key="tab-repos" direction="up" distance={4} duration={0.11} className="space-y-4">
            {/* Clone bar */}
            <form
              onSubmit={(e) => void handleClone(e)}
              className="rounded-xl border border-slate-800 bg-[#0e121c] p-3.5 flex flex-wrap items-center gap-2.5"
            >
              <input
                type="text"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/owner/agent-skills.git (or git@...)"
                className="flex-1 min-w-[260px] rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
              />
              <PasteUrlButton onPaste={setRepoUrl} disabled={cloning} iconSize={16} />
              <IconButton
                type="submit"
                variant="primary"
                size="md"
                disabled={cloning || !repoUrl.trim()}
                tooltip={cloning ? 'Cloning repository…' : 'Shallow clone repo'}
              >
                {cloning ? <RefreshCwIcon size={16} animate /> : <DownloadIcon size={16} />}
              </IconButton>
            </form>

            {/* Cloned repos list */}
            {repos.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
                <GitBranchIcon size={28} className="text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">No cloned repositories</div>
              </div>
            ) : (
              <div className="space-y-3">
                {repos.map((repo) => {
                  const isCollapsed = !expandedRepos[repo.slug]
                  const enabledInRepo = repo.skills.filter((s) => s.enabled).length
                  const stage = repoStage[repo.slug] ?? 'idle'
                  const busy = stage === 'checking' || stage === 'pulling'
                  const hasUpdates = stage === 'updates-available'
                  const upToDate = stage === 'up-to-date'
                  const updateTooltip =
                    stage === 'checking'
                      ? 'Checking for updates…'
                      : stage === 'pulling'
                        ? 'Pulling updates…'
                        : hasUpdates
                          ? 'Download updates'
                          : upToDate
                            ? 'Up to date (click to re-check)'
                            : 'Check for updates'

                  return (
                    <div
                      key={repo.slug}
                      className="rounded-xl border border-slate-800 bg-[#0e121c] overflow-hidden"
                    >
                      <div
                        className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#111622] transition-colors ${
                          isCollapsed ? '' : 'border-b border-slate-800/80'
                        }`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() =>
                            setExpandedRepos((prev) => ({ ...prev, [repo.slug]: !prev[repo.slug] }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setExpandedRepos((prev) => ({
                                ...prev,
                                [repo.slug]: !prev[repo.slug]
                              }))
                            }
                          }}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <motion.span
                            animate={{ rotate: isCollapsed ? 0 : 90 }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className="inline-flex text-slate-400 group-hover:text-slate-200 shrink-0"
                          >
                            <ChevronRightIcon size={16} />
                          </motion.span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-white">{repo.slug}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                {repo.branch} @ {repo.commitShort || 'HEAD'}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                                {enabledInRepo}/{repo.skills.length}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                              <RepoUrlLink url={repo.remoteUrl} className="truncate" />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <CopyUrlButton url={repo.remoteUrl} size="sm" iconSize={15} />
                          <IconButton
                            size="sm"
                            variant={hasUpdates ? 'primary' : upToDate ? 'success' : 'subtle'}
                            active={hasUpdates || upToDate}
                            disabled={busy}
                            tooltip={updateTooltip}
                            onClick={() => void handleCheckOrPull(repo.slug)}
                          >
                            {hasUpdates ? (
                              <DownloadIcon size={15} />
                            ) : upToDate ? (
                              <CheckIcon size={15} />
                            ) : (
                              <RefreshCwIcon size={15} animate={busy} />
                            )}
                          </IconButton>
                          <IconButton
                            size="sm"
                            variant="danger"
                            tooltip="Remove cloned repo"
                            aria-label={`Remove cloned repo ${repo.slug}`}
                            onClick={(e) => requestRemoveRepo(repo, e.currentTarget)}
                          >
                            <TrashIcon size={15} />
                          </IconButton>
                        </div>
                      </div>

                      <Collapsible open={!isCollapsed}>
                        {() => (
                          <div className="p-4">
                            {repo.skills.length === 0 ? (
                              <div className="text-xs text-slate-500">No SKILL.md folders found</div>
                            ) : (
                              <div className="space-y-2">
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
                                          <LocationLink path={skill.relativePath} basePath={repo.repoPath} />
                                        </span>
                                      </div>
                                      {skill.description && (
                                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                          {skill.description}
                                        </p>
                                      )}
                                    </div>
                                    <RepoItemToggleButton
                                      enabled={skill.enabled}
                                      removeTooltip="Remove from central skills"
                                      addTooltip="Add to central skills"
                                      addingTooltip="Adding to central skills…"
                                      removingTooltip="Removing from central skills…"
                                      onClick={() =>
                                        onToggleRepoSkill(
                                          repo.slug,
                                          skill.relativePath,
                                          skill.skillName,
                                          !skill.enabled
                                        )
                                      }
                                    />
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </Collapsible>
                    </div>
                  )
                })}
              </div>
            )}
          </FadeSlide>
        )}

      {/* Create Local Skill Modal */}
      <AnimatedModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        maxWidthClass="max-w-lg"
        ariaLabel="Create Local Skill"
      >
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
            <h3 className="text-sm font-semibold text-white">New Local Skill</h3>
            <IconButton
              size="xs"
              tooltip="Close"
              data-tour="skill-form-close"
              onClick={() => setShowCreateModal(false)}
            >
              <XIcon size={16} />
            </IconButton>
          </div>
          <div className="p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Name</label>
              <input
                required
                data-tour="skill-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="code-review-checklist"
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Description</label>
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="When should agents activate this skill?"
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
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
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
          </div>
          <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end items-center gap-2">
            <IconButton
              size="md"
              tooltip="Cancel"
              onClick={() => setShowCreateModal(false)}
            >
              <XIcon size={15} />
            </IconButton>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
            >
              <CheckIcon size={14} />
              Create
            </button>
          </div>
        </form>
      </AnimatedModal>

      {/* Inline Skill File Editor Modal */}
      {editingFile && (
        <MarkdownEditorModal
          key={`${editingFile.skillId}:${editingFile.relativePath}`}
          title={`${editingFile.skillId}/${editingFile.relativePath}`}
          value={editingContent}
          saving={savingEdit}
          saveLabel={`Save ${editingFile.relativePath.split('/').pop() ?? editingFile.relativePath}`}
          isMarkdown={/\.(md|mdx|markdown)$/i.test(editingFile.relativePath)}
          onChange={setEditingContent}
          onSave={handleSaveEditor}
          onClose={() => setEditingFile(null)}
        />
      )}
    </div>
  )
}
