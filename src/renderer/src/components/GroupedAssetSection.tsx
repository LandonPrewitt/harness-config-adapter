import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
  X
} from 'lucide-react'
import type { AssetGroup, AssetGroupSection, SectionGroupsConfig } from '@shared/ipc'
import type { ViewDensity } from './ViewDensityToggle'
import {
  assignAssetToGroup,
  assignAssetsToGroup,
  buildGroupTree,
  canMoveGroup,
  countSubtreeAssets,
  createGroup,
  deleteGroup,
  flattenGroupOptions,
  moveGroup,
  renameGroup,
  type GroupOption,
  type GroupTreeNode
} from '../utils/assetGroups'
import {
  buildCollapsedAllGroupsMap,
  buildExpandedAllGroupsMap,
  hasAnyExpandedGroup
} from '../utils/collapseState'

export interface GroupedSectionCollapseHandle {
  collapseAll: () => void
  expandAll: () => void
}

export interface GroupedSectionCollapseState {
  hasGroups: boolean
  anyExpanded: boolean
}

export interface GroupedItemRenderHelpers {
  moveControl: React.ReactNode
  dragProps: React.HTMLAttributes<HTMLElement>
}

export interface GroupedAssetSectionProps<T> {
  section: AssetGroupSection
  items: T[]
  getItemId: (item: T) => string
  config: SectionGroupsConfig
  density: ViewDensity
  normalLayout?: 'grid' | 'list'
  onChangeConfig: (next: SectionGroupsConfig) => Promise<void>
  renderItem: (item: T, helpers: GroupedItemRenderHelpers) => React.ReactNode
  getGroupCopyPath?: (group: AssetGroup, subtreeItems: T[]) => string | null
  createTriggerRef?: React.MutableRefObject<(() => void) | null>
  collapseControlRef?: React.MutableRefObject<GroupedSectionCollapseHandle | null>
  onGroupsCollapseStateChange?: (state: GroupedSectionCollapseState) => void
}

type DragPayload = { kind: 'assets'; ids: string[] } | { kind: 'group'; id: string }

const DRAG_MIME = 'application/x-hca-group-drag'

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('button, a, input, textarea, select, label, [role="button"]'))
}

function findScrollContainer(el: HTMLElement | null): HTMLElement | null {
  let cursor: HTMLElement | null = el
  while (cursor) {
    const style = window.getComputedStyle(cursor)
    if (
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      cursor.scrollHeight > cursor.clientHeight + 2
    ) {
      return cursor
    }
    cursor = cursor.parentElement
  }
  return (document.scrollingElement as HTMLElement | null) ?? null
}

function createMultiDragBadge(count: number): HTMLElement {
  const badge = document.createElement('div')
  badge.textContent = `Moving ${count} items`
  badge.style.position = 'fixed'
  badge.style.top = '-1000px'
  badge.style.left = '-1000px'
  badge.style.padding = '6px 12px'
  badge.style.borderRadius = '9999px'
  badge.style.background = '#4f46e5'
  badge.style.color = '#ffffff'
  badge.style.fontSize = '12px'
  badge.style.fontWeight = '600'
  badge.style.fontFamily = 'system-ui, -apple-system, sans-serif'
  badge.style.boxShadow = '0 10px 25px rgba(0, 0, 0, 0.45)'
  badge.style.pointerEvents = 'none'
  document.body.appendChild(badge)
  return badge
}

function readCollapsedState(section: AssetGroupSection): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(`hca:collapsed-groups:${section}`)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>
    }
    return {}
  } catch {
    return {}
  }
}

function writeCollapsedState(section: AssetGroupSection, state: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(`hca:collapsed-groups:${section}`, JSON.stringify(state))
  } catch {
    // Ignore storage quota or private mode errors
  }
}

interface MoveToGroupButtonProps {
  currentGroupId: string | null
  options: GroupOption[]
  onSelect: (groupId: string | null) => void
  label?: string
  title?: string
}

const MoveToGroupButton: React.FC<MoveToGroupButtonProps> = ({
  currentGroupId,
  options,
  onSelect,
  label,
  title = 'Move to group'
}) => {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number; openUp: boolean } | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const menuWidth = 230
    const approxMenuHeight = Math.min(280, (options.length + 2) * 32 + 16)
    const spaceBelow = window.innerHeight - rect.bottom
    const openUp = spaceBelow < approxMenuHeight && rect.top > approxMenuHeight
    const left = Math.max(
      8,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8)
    )
    const top = openUp ? rect.top - 6 : rect.bottom + 6
    setPos({ top, left, openUp })
  }, [options.length])

  useEffect(() => {
    if (!open) return
    updatePosition()

    const handlePointerDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }

    const handleScrollOrResize = (): void => {
      setOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleScrollOrResize)
    window.addEventListener('scroll', handleScrollOrResize, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleScrollOrResize)
      window.removeEventListener('scroll', handleScrollOrResize, true)
    }
  }, [open, updatePosition])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((prev) => !prev)
        }}
        title={title}
        className={
          label
            ? `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                open
                  ? 'bg-indigo-500 text-white'
                  : 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/35'
              }`
            : `p-1 rounded transition-colors cursor-pointer ${
                open
                  ? 'bg-indigo-500/20 text-indigo-300'
                  : 'text-slate-400 hover:text-indigo-300 hover:bg-slate-800'
              }`
        }
      >
        <FolderInput className="w-3.5 h-3.5" />
        {label && <span>{label}</span>}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              width: 230,
              transform: pos.openUp ? 'translateY(-100%)' : undefined
            }}
            className="z-50 rounded-xl border border-slate-700/90 bg-[#111622] shadow-2xl py-1.5 max-h-72 overflow-y-auto"
          >
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Move to group
            </div>
            <button
              type="button"
              onClick={() => {
                onSelect(null)
                setOpen(false)
              }}
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              <span className="truncate">Ungrouped (Root)</span>
              {currentGroupId === null && (
                <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              )}
            </button>
            <div className="my-1 border-t border-slate-800" />
            {options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={opt.pathLabel}
                onClick={() => {
                  onSelect(opt.id)
                  setOpen(false)
                }}
                style={{ paddingLeft: `${10 + opt.depth * 14}px` }}
                className="w-full flex items-center justify-between gap-2 pr-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800/80 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Folder className="w-3 h-3 text-indigo-400/80 shrink-0" />
                  <span className="truncate">{opt.name}</span>
                </span>
                {currentGroupId === opt.id && (
                  <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                )}
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  )
}

export function GroupedAssetSection<T>({
  section,
  items,
  getItemId,
  config,
  density,
  normalLayout = 'list',
  onChangeConfig,
  renderItem,
  getGroupCopyPath,
  createTriggerRef,
  collapseControlRef,
  onGroupsCollapseStateChange
}: GroupedAssetSectionProps<T>): React.JSX.Element {
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() =>
    readCollapsedState(section)
  )
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined)
  const [draftGroupName, setDraftGroupName] = useState('')
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null)
  const [dropTarget, setDropTarget] = useState<string | 'root' | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  const rootRef = useRef<HTMLDivElement | null>(null)
  const dragPayloadRef = useRef<DragPayload | null>(null)
  const lastSelectedIdRef = useRef<string | null>(null)
  const pointerYRef = useRef<number | null>(null)

  useEffect(() => {
    setCollapsed(readCollapsedState(section))
    setSelectedIds(new Set())
    lastSelectedIdRef.current = null
  }, [section])

  // Prune any selected IDs that are no longer in the current item list
  useEffect(() => {
    const validIds = new Set(items.map((item) => getItemId(item)))
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev
      let changed = false
      const next = new Set<string>()
      for (const id of prev) {
        if (validIds.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [items, getItemId])

  // Escape clears multi-selection
  useEffect(() => {
    if (selectedIds.size === 0) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setSelectedIds(new Set())
        lastSelectedIdRef.current = null
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selectedIds.size])

  // Auto-scroll nearest scrollable container when dragging near top or bottom edges
  useEffect(() => {
    if (!activeDrag) {
      pointerYRef.current = null
      return
    }

    const handleWindowDragOver = (e: DragEvent): void => {
      pointerYRef.current = e.clientY
    }

    window.addEventListener('dragover', handleWindowDragOver, { passive: true })

    let rafId = 0
    const edgeThreshold = 96
    const maxSpeed = 18

    const tick = (): void => {
      const y = pointerYRef.current
      if (y !== null) {
        const container = findScrollContainer(rootRef.current)
        if (container) {
          const isDoc =
            container === document.documentElement || container === document.body
          const rect = isDoc
            ? { top: 0, bottom: window.innerHeight }
            : container.getBoundingClientRect()

          const distTop = y - rect.top
          const distBottom = rect.bottom - y

          if (distTop >= 0 && distTop < edgeThreshold) {
            const ratio = 1 - distTop / edgeThreshold
            container.scrollTop -= Math.max(2, Math.round(ratio * ratio * maxSpeed))
          } else if (distBottom >= 0 && distBottom < edgeThreshold) {
            const ratio = 1 - distBottom / edgeThreshold
            container.scrollTop += Math.max(2, Math.round(ratio * ratio * maxSpeed))
          }
        }
      }
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      window.removeEventListener('dragover', handleWindowDragOver)
      window.cancelAnimationFrame(rafId)
      pointerYRef.current = null
    }
  }, [activeDrag])

  const openCreateRoot = useCallback(() => {
    setRenamingGroupId(null)
    setDraftGroupName('')
    setCreatingParentId(null)
  }, [])

  useEffect(() => {
    if (createTriggerRef) {
      createTriggerRef.current = openCreateRoot
      return () => {
        createTriggerRef.current = null
      }
    }
    return undefined
  }, [createTriggerRef, openCreateRoot])

  const toggleCollapse = useCallback(
    (groupId: string) => {
      setCollapsed((prev) => {
        const next = { ...prev, [groupId]: !prev[groupId] }
        writeCollapsedState(section, next)
        return next
      })
    },
    [section]
  )

  const expandGroup = useCallback(
    (groupId: string) => {
      setCollapsed((prev) => {
        if (!prev[groupId]) return prev
        const next = { ...prev, [groupId]: false }
        writeCollapsedState(section, next)
        return next
      })
    },
    [section]
  )

  const collapseAllGroups = useCallback(() => {
    const next = buildCollapsedAllGroupsMap(config.groups)
    writeCollapsedState(section, next)
    setCollapsed(next)
  }, [config.groups, section])

  const expandAllGroups = useCallback(() => {
    const next = buildExpandedAllGroupsMap()
    writeCollapsedState(section, next)
    setCollapsed(next)
  }, [section])

  useEffect(() => {
    if (collapseControlRef) {
      collapseControlRef.current = {
        collapseAll: collapseAllGroups,
        expandAll: expandAllGroups
      }
      return () => {
        collapseControlRef.current = null
      }
    }
    return undefined
  }, [collapseControlRef, collapseAllGroups, expandAllGroups])

  const tree = useMemo(() => buildGroupTree(config), [config])
  const anyGroupExpanded = useMemo(
    () => hasAnyExpandedGroup(tree, collapsed),
    [tree, collapsed]
  )

  useEffect(() => {
    onGroupsCollapseStateChange?.({
      hasGroups: config.groups.length > 0,
      anyExpanded: anyGroupExpanded
    })
  }, [onGroupsCollapseStateChange, config.groups.length, anyGroupExpanded])
  const groupOptions = useMemo(() => flattenGroupOptions(config), [config])
  const validGroupIds = useMemo(
    () => new Set(config.groups.map((g) => g.id)),
    [config.groups]
  )

  const { itemsByGroup, ungroupedItems } = useMemo(() => {
    const byGroup = new Map<string, T[]>()
    const ungrouped: T[] = []
    for (const item of items) {
      const id = getItemId(item)
      const assigned = config.assignments[id]
      if (assigned && validGroupIds.has(assigned)) {
        const list = byGroup.get(assigned) ?? []
        list.push(item)
        byGroup.set(assigned, list)
      } else {
        ungrouped.push(item)
      }
    }
    return { itemsByGroup: byGroup, ungroupedItems: ungrouped }
  }, [items, getItemId, config.assignments, validGroupIds])

  const visibleItemIds = useMemo(() => {
    const ordered: string[] = []
    const walk = (nodes: GroupTreeNode[]): void => {
      for (const node of nodes) {
        if (collapsed[node.group.id]) continue
        walk(node.children)
        const direct = itemsByGroup.get(node.group.id) ?? []
        for (const item of direct) {
          ordered.push(getItemId(item))
        }
      }
    }
    walk(tree)
    for (const item of ungroupedItems) {
      ordered.push(getItemId(item))
    }
    return ordered
  }, [tree, collapsed, itemsByGroup, ungroupedItems, getItemId])

  const handleItemClick = useCallback(
    (itemId: string, e: React.MouseEvent): void => {
      if (isInteractiveTarget(e.target)) return

      if (e.shiftKey) {
        e.preventDefault()
        window.getSelection()?.removeAllRanges()
        const anchor = lastSelectedIdRef.current
        if (!anchor) {
          setSelectedIds(new Set([itemId]))
          lastSelectedIdRef.current = itemId
          return
        }
        const startIdx = visibleItemIds.indexOf(anchor)
        const endIdx = visibleItemIds.indexOf(itemId)
        if (startIdx === -1 || endIdx === -1) {
          setSelectedIds(new Set([itemId]))
          lastSelectedIdRef.current = itemId
          return
        }
        const [from, to] = startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx]
        const rangeIds = visibleItemIds.slice(from, to + 1)
        setSelectedIds((prev) => {
          const next = e.ctrlKey || e.metaKey ? new Set(prev) : new Set<string>()
          for (const id of rangeIds) next.add(id)
          return next
        })
        return
      }

      if (e.ctrlKey || e.metaKey) {
        setSelectedIds((prev) => {
          const next = new Set(prev)
          if (next.has(itemId)) next.delete(itemId)
          else next.add(itemId)
          return next
        })
        lastSelectedIdRef.current = itemId
        return
      }

      // Plain click: toggle single selection cleanly so it's easy to set a Shift+Click anchor or clear
      setSelectedIds((prev) => {
        if (prev.size === 1 && prev.has(itemId)) {
          lastSelectedIdRef.current = null
          return new Set()
        }
        lastSelectedIdRef.current = itemId
        return new Set([itemId])
      })
    },
    [visibleItemIds]
  )

  const handleSubmitCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (creatingParentId === undefined) return
    const trimmed = draftGroupName.trim()
    if (!trimmed) {
      setCreatingParentId(undefined)
      return
    }
    const parentId = creatingParentId
    setCreatingParentId(undefined)
    setDraftGroupName('')
    if (parentId !== null) {
      expandGroup(parentId)
    }
    await onChangeConfig(createGroup(config, trimmed, parentId))
  }

  const handleSubmitRename = async (groupId: string): Promise<void> => {
    const trimmed = renameValue.trim()
    setRenamingGroupId(null)
    setRenameValue('')
    if (!trimmed) return
    await onChangeConfig(renameGroup(config, groupId, trimmed))
  }

  const collectSubtreeItems = (node: GroupTreeNode): T[] => {
    const out: T[] = [...(itemsByGroup.get(node.group.id) ?? [])]
    for (const child of node.children) {
      out.push(...collectSubtreeItems(child))
    }
    return out
  }

  const handleCopyGroupPath = async (groupId: string, targetPath: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(targetPath)
      setCopiedGroupId(groupId)
      window.setTimeout(() => {
        setCopiedGroupId((prev) => (prev === groupId ? null : prev))
      }, 1500)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const handleDeleteGroup = async (groupId: string): Promise<void> => {
    await onChangeConfig(deleteGroup(config, groupId))
  }

  const startDrag = (payload: DragPayload, e: React.DragEvent): void => {
    e.stopPropagation()
    dragPayloadRef.current = payload
    pointerYRef.current = e.clientY
    setActiveDrag(payload)
    try {
      e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload))
      e.dataTransfer.effectAllowed = 'move'
      if (payload.kind === 'assets' && payload.ids.length > 1) {
        const badge = createMultiDragBadge(payload.ids.length)
        e.dataTransfer.setDragImage(badge, 24, 16)
        window.setTimeout(() => badge.remove(), 0)
      }
    } catch {
      // Ignore dataTransfer restrictions in synthetic events
    }
  }

  const endDrag = (): void => {
    dragPayloadRef.current = null
    pointerYRef.current = null
    setActiveDrag(null)
    setDropTarget(null)
  }

  const readPayload = (e: React.DragEvent): DragPayload | null => {
    if (dragPayloadRef.current) return dragPayloadRef.current
    try {
      const raw = e.dataTransfer.getData(DRAG_MIME)
      if (!raw) return null
      const parsed = JSON.parse(raw) as DragPayload
      if (
        parsed &&
        ((parsed.kind === 'assets' && Array.isArray(parsed.ids) && parsed.ids.length > 0) ||
          (parsed.kind === 'group' && Boolean(parsed.id)))
      ) {
        return parsed
      }
    } catch {
      // Ignore parse error
    }
    return null
  }

  const canDropOn = (payload: DragPayload | null, target: string | 'root'): boolean => {
    if (!payload) return false
    if (payload.kind === 'assets') {
      const next = target === 'root' ? null : target
      return payload.ids.some((id) => (config.assignments[id] ?? null) !== next)
    }
    const nextParentId = target === 'root' ? null : target
    return canMoveGroup(config, payload.id, nextParentId)
  }

  const handleDragOverTarget = (target: string | 'root', e: React.DragEvent): void => {
    pointerYRef.current = e.clientY
    const payload = readPayload(e)
    if (!canDropOn(payload, target)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    if (dropTarget !== target) {
      setDropTarget(target)
    }
  }

  const handleDropOnTarget = async (
    target: string | 'root',
    e: React.DragEvent
  ): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    const payload = readPayload(e)
    endDrag()
    if (!payload || !canDropOn(payload, target)) return

    if (payload.kind === 'assets') {
      const nextGroupId = target === 'root' ? null : target
      if (nextGroupId !== null) expandGroup(nextGroupId)
      setSelectedIds(new Set())
      lastSelectedIdRef.current = null
      await onChangeConfig(assignAssetsToGroup(config, payload.ids, nextGroupId))
    } else {
      const nextParentId = target === 'root' ? null : target
      if (nextParentId !== null) expandGroup(nextParentId)
      await onChangeConfig(moveGroup(config, payload.id, nextParentId))
    }
  }

  const hasGroups = config.groups.length > 0

  const renderItemList = (bucketItems: T[]): React.ReactNode => {
    if (bucketItems.length === 0) return null

    const renderWithHelpers = (item: T): React.ReactNode => {
      const itemId = getItemId(item)
      const assigned = config.assignments[itemId]
      const currentGroupId = assigned && validGroupIds.has(assigned) ? assigned : null
      const isSelected = hasGroups && selectedIds.has(itemId)
      const batchMoveIds = isSelected && selectedIds.size > 1 ? Array.from(selectedIds) : [itemId]

      const moveControl = hasGroups ? (
        <MoveToGroupButton
          currentGroupId={batchMoveIds.length > 1 ? null : currentGroupId}
          options={groupOptions}
          title={
            batchMoveIds.length > 1
              ? `Move ${batchMoveIds.length} selected items to group`
              : 'Move to group'
          }
          onSelect={(nextGroupId) => {
            if (nextGroupId !== null) expandGroup(nextGroupId)
            if (batchMoveIds.length > 1) {
              setSelectedIds(new Set())
              lastSelectedIdRef.current = null
              void onChangeConfig(assignAssetsToGroup(config, batchMoveIds, nextGroupId))
            } else {
              void onChangeConfig(assignAssetToGroup(config, itemId, nextGroupId))
            }
          }}
        />
      ) : null

      const dragProps: React.HTMLAttributes<HTMLElement> = hasGroups
        ? {
            draggable: true,
            onMouseDown: (e) => {
              if (e.shiftKey && !isInteractiveTarget(e.target)) {
                e.preventDefault()
              }
            },
            onClick: (e) => handleItemClick(itemId, e),
            onDragStart: (e) => {
              const ids = selectedIds.has(itemId) ? Array.from(selectedIds) : [itemId]
              startDrag({ kind: 'assets', ids }, e)
            },
            onDragEnd: endDrag,
            style: isSelected
              ? {
                  backgroundColor: 'rgba(99, 102, 241, 0.14)',
                  boxShadow: 'inset 3px 0 0 0 #6366f1'
                }
              : undefined
          }
        : {}

      return renderItem(item, { moveControl, dragProps })
    }

    if (density === 'compact') {
      return (
        <div className="rounded-xl border border-slate-800 bg-[#0e121c] divide-y divide-slate-800/70 overflow-hidden">
          {bucketItems.map((item) => (
            <React.Fragment key={getItemId(item)}>{renderWithHelpers(item)}</React.Fragment>
          ))}
        </div>
      )
    }

    const containerClass =
      density === 'expanded'
        ? 'space-y-3.5'
        : normalLayout === 'grid'
          ? 'grid grid-cols-1 md:grid-cols-2 gap-3'
          : 'space-y-2.5'

    return (
      <div className={containerClass}>
        {bucketItems.map((item) => (
          <React.Fragment key={getItemId(item)}>{renderWithHelpers(item)}</React.Fragment>
        ))}
      </div>
    )
  }

  const renderCreateForm = (placeholder: string): React.ReactNode => (
    <form
      onSubmit={(e) => void handleSubmitCreate(e)}
      className="flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-[#111622] px-3 py-2"
    >
      <FolderPlus className="w-4 h-4 text-indigo-400 shrink-0" />
      <input
        autoFocus
        type="text"
        value={draftGroupName}
        onChange={(e) => setDraftGroupName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setCreatingParentId(undefined)
            setDraftGroupName('')
          }
        }}
        placeholder={placeholder}
        className="flex-1 min-w-0 bg-transparent text-xs text-white placeholder:text-slate-500 focus:outline-none"
      />
      <button
        type="submit"
        disabled={!draftGroupName.trim()}
        className="px-2.5 py-1 rounded-md text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white transition-colors cursor-pointer"
      >
        Create
      </button>
      <button
        type="button"
        onClick={() => {
          setCreatingParentId(undefined)
          setDraftGroupName('')
        }}
        className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
        title="Cancel"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </form>
  )

  const renderGroupNode = (node: GroupTreeNode): React.ReactNode => {
    const { group } = node
    const isCollapsed = Boolean(collapsed[group.id])
    const directItems = itemsByGroup.get(group.id) ?? []
    const totalCount = countSubtreeAssets(node, itemsByGroup)
    const isDropTarget = dropTarget === group.id
    const isRenaming = renamingGroupId === group.id
    const isCreatingChild = creatingParentId === group.id
    const deleteTooltip = group.parentId
      ? 'Delete group (items and subgroups move up to parent group)'
      : 'Delete group (items and subgroups move up to root)'

    return (
      <div
        key={group.id}
        onDragOver={(e) => handleDragOverTarget(group.id, e)}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
            if (dropTarget === group.id) setDropTarget(null)
          }
        }}
        onDrop={(e) => void handleDropOnTarget(group.id, e)}
        className={`rounded-xl transition-all ${
          isDropTarget ? 'ring-2 ring-indigo-500/60 bg-indigo-500/10' : ''
        }`}
      >
        {/* Group Header */}
        <div
          draggable={!isRenaming}
          onDragStart={(e) => {
            if (isRenaming) return
            startDrag({ kind: 'group', id: group.id }, e)
          }}
          onDragEnd={endDrag}
          className="group/header flex items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-[#111622]/90 hover:border-slate-700/90 px-3 py-2 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => toggleCollapse(group.id)}
              className="p-0.5 rounded text-slate-400 hover:text-white cursor-pointer shrink-0"
              title={isCollapsed ? 'Expand group' : 'Collapse group'}
            >
              {isCollapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            {isCollapsed ? (
              <Folder className="w-4 h-4 text-indigo-400 shrink-0" />
            ) : (
              <FolderOpen className="w-4 h-4 text-indigo-400 shrink-0" />
            )}
            {isRenaming ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSubmitRename(group.id)
                }}
                className="flex items-center gap-1.5 flex-1 min-w-0"
              >
                <input
                  autoFocus
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setRenamingGroupId(null)
                      setRenameValue('')
                    }
                  }}
                  className="flex-1 min-w-0 rounded bg-[#0b0e14] border border-indigo-500/60 px-2 py-0.5 text-xs text-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="p-1 rounded text-emerald-300 hover:bg-emerald-500/15 cursor-pointer"
                  title="Save name"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenamingGroupId(null)
                    setRenameValue('')
                  }}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  title="Cancel"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => toggleCollapse(group.id)}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
              >
                <span className="text-xs font-semibold text-white truncate">{group.name}</span>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400 shrink-0">
                  {totalCount}
                </span>
              </button>
            )}
          </div>

          {!isRenaming && (
            <div className="flex items-center gap-1 shrink-0">
              {(() => {
                const copyPath = getGroupCopyPath?.(group, collectSubtreeItems(node)) ?? null
                if (!copyPath) return null
                const isCopied = copiedGroupId === group.id
                return (
                  <button
                    type="button"
                    onClick={() => void handleCopyGroupPath(group.id, copyPath)}
                    title={isCopied ? 'Copied path!' : `Copy path: ${copyPath}`}
                    className={`p-1 rounded transition-colors cursor-pointer ${
                      isCopied
                        ? 'text-emerald-300 bg-emerald-500/15'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                )
              })()}
              <button
                type="button"
                onClick={() => {
                  expandGroup(group.id)
                  setRenamingGroupId(null)
                  setDraftGroupName('')
                  setCreatingParentId(group.id)
                }}
                title="New subgroup"
                className="p-1 rounded text-slate-400 hover:text-indigo-300 hover:bg-slate-800 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingParentId(undefined)
                  setRenamingGroupId(group.id)
                  setRenameValue(group.name)
                }}
                title="Rename group"
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteGroup(group.id)}
                title={deleteTooltip}
                className="p-1 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Group Body */}
        {!isCollapsed && (
          <div className="border-l border-slate-800/80 ml-3 pl-3 mt-2 space-y-2.5">
            {isCreatingChild && renderCreateForm(`New subgroup inside "${group.name}"...`)}

            {node.children.map((child) => renderGroupNode(child))}

            {directItems.length > 0 && renderItemList(directItems)}

            {node.children.length === 0 && directItems.length === 0 && !isCreatingChild && (
              <div className="rounded-lg border border-dashed border-slate-800/80 bg-[#0e121c]/40 px-3 py-2.5 text-[11px] text-slate-500">
                Empty group — drag items here or use the move button on any item.
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  // Zero clutter when no groups exist (and not currently creating one)
  if (!hasGroups && creatingParentId !== null) {
    return <>{renderItemList(items)}</>
  }

  const showUngroupedZone = ungroupedItems.length > 0 || activeDrag !== null

  return (
    <div ref={rootRef} className="space-y-3.5">
      {creatingParentId === null && renderCreateForm('New group name...')}

      {tree.length > 0 && (
        <div className="space-y-3">{tree.map((node) => renderGroupNode(node))}</div>
      )}

      {showUngroupedZone && (
        <div
          onDragOver={(e) => handleDragOverTarget('root', e)}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
              if (dropTarget === 'root') setDropTarget(null)
            }
          }}
          onDrop={(e) => void handleDropOnTarget('root', e)}
          className={`space-y-2 rounded-xl transition-all ${
            dropTarget === 'root' ? 'ring-2 ring-indigo-500/60 bg-indigo-500/10 p-2' : ''
          }`}
        >
          {hasGroups && (
            <div className="flex items-center gap-2 px-1 pt-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Ungrouped
              </span>
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-800/90 text-slate-400">
                {ungroupedItems.length}
              </span>
              {activeDrag && (
                <span className="text-[11px] text-indigo-300/80">
                  — Drop here to move to root
                </span>
              )}
            </div>
          )}
          {ungroupedItems.length > 0 ? (
            renderItemList(ungroupedItems)
          ) : (
            <div className="rounded-xl border border-dashed border-slate-800 bg-[#0e121c]/40 px-4 py-3 text-center text-xs text-slate-500">
              Drop here to move to root
            </div>
          )}
        </div>
      )}
    </div>
  )
}
