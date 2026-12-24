import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import {
  CheckIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderInputIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  IconHoverContext,
  PencilIcon,
  TrashIcon,
  XIcon
} from './icons/AnimatedIcons'
import { Collapsible, FadeSlide, IconButton } from './ui/MotionPrimitives'
import { useConfirmDelete } from './ui/ConfirmDeleteModal'
import { CopyUrlButton } from './ui/ClipboardButtons'
import { Tooltip } from './ui/Tooltip'
import {
  TabularActions,
  getTabularGridTemplate,
  type TabularColumn
} from './ui/TabularList'
import type {
  AppearanceStyle,
  AssetGroup,
  AssetGroupSection,
  SectionGroupsConfig
} from '@shared/ipc'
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
import { hasAnyExpandedGroup } from '../utils/collapseState'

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
  depth: number
  gridTemplate?: string
}

export interface GroupedAssetSectionProps<T> {
  section: AssetGroupSection
  items: T[]
  getSearchText: (item: T) => string
  getItemId: (item: T) => string
  config: SectionGroupsConfig
  density: ViewDensity
  appearanceStyle?: AppearanceStyle
  tabularColumns?: readonly TabularColumn[]
  normalLayout?: 'grid' | 'list'
  onChangeConfig: (next: SectionGroupsConfig) => Promise<void>
  renderItem: (item: T, helpers: GroupedItemRenderHelpers) => React.ReactNode
  getGroupCopyPath?: (group: AssetGroup, subtreeItems: T[]) => string | null
  createTriggerRef?: React.MutableRefObject<(() => void) | null>
  collapseControlRef?: React.MutableRefObject<GroupedSectionCollapseHandle | null>
  onGroupsCollapseStateChange?: (state: GroupedSectionCollapseState) => void
  hideEmptyGroups?: boolean
}

type DragPayload = { kind: 'assets'; ids: string[] } | { kind: 'group'; id: string }

const DRAG_MIME = 'application/x-hca-group-drag'
const DRAG_EXPAND_DELAY_MS = 300
const UNGROUPED_DROP_TARGET = Symbol('ungrouped')
type DropTarget = string | typeof UNGROUPED_DROP_TARGET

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

// Folder expansion outlives the mounted views but is reset with the renderer.
const noExpandedGroups: ReadonlySet<string> = new Set()
const expandedGroupsBySection = new Map<AssetGroupSection, ReadonlySet<string>>()
const expandedGroupListeners = new Set<() => void>()

function subscribeToExpandedGroups(listener: () => void): () => void {
  expandedGroupListeners.add(listener)
  return () => {
    expandedGroupListeners.delete(listener)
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
  const [hovered, setHovered] = useState(false)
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
      <Tooltip content={open ? undefined : title}>
        <IconHoverContext.Provider value={hovered}>
          <motion.button
            ref={buttonRef}
            type="button"
            aria-label={title}
            aria-expanded={open}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.93 }}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onClick={(e) => {
              e.stopPropagation()
              setOpen((prev) => !prev)
            }}
            className={
              label
                ? `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    open
                      ? 'bg-indigo-500 text-white'
                      : 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/35'
                  }`
                : `p-1 rounded-md transition-colors cursor-pointer ${
                    open
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : 'text-slate-400 hover:text-indigo-300 hover:bg-slate-800'
                  }`
            }
          >
            <FolderInputIcon size={14} />
            {label && <span>{label}</span>}
          </motion.button>
        </IconHoverContext.Provider>
      </Tooltip>
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, scale: 0.95, y: pos.openUp ? 6 : -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: pos.openUp ? 4 : -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: pos.top,
                  left: pos.left,
                  width: 230,
                  transformOrigin: pos.openUp ? 'bottom right' : 'top right',
                  ...(pos.openUp ? { translateY: '-100%' } : {})
                }}
                className="z-[9990] rounded-xl border border-slate-700/90 bg-[#111622]/98 backdrop-blur-md shadow-2xl py-1.5 max-h-72 overflow-y-auto"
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
                  <span className="truncate">Ungrouped</span>
                  {currentGroupId === null && (
                    <CheckIcon size={14} className="text-indigo-400 shrink-0" />
                  )}
                </button>
                <div className="my-1 border-t border-slate-800" />
                {options.map((opt) => (
                  <Tooltip
                    key={opt.id}
                    content={opt.pathLabel !== opt.name ? opt.pathLabel : undefined}
                    side="left"
                    className="w-full"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(opt.id)
                        setOpen(false)
                      }}
                      style={{ paddingLeft: `${10 + opt.depth * 14}px` }}
                      className="w-full flex items-center justify-between gap-2 pr-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800/80 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <FolderIcon size={12} className="text-indigo-400/80 shrink-0" />
                        <span className="truncate">{opt.name}</span>
                      </span>
                      {currentGroupId === opt.id && (
                        <CheckIcon size={14} className="text-indigo-400 shrink-0" />
                      )}
                    </button>
                  </Tooltip>
                ))}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  )
}

const batchSize = 24

export function GroupedAssetSection<T>(props: GroupedAssetSectionProps<T>): React.JSX.Element {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const term = query.trim().toLowerCase()
  const items = term
    ? props.items.filter(item =>
        [props.getItemId(item), props.getSearchText(item)].join(' ').toLowerCase().includes(term)
      )
    : props.items
  const clear = (): void => {
    setQuery('')
    input.current?.focus()
  }

  return (
    <>
      {(props.items.length > 0 || query) && (
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <input
            ref={input}
            type="search"
            aria-label="Search central items"
            placeholder="Search central items?"
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-slate-100 focus:border-indigo-400"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Escape' && query) {
                event.preventDefault()
                event.stopPropagation()
                clear()
              }
            }}
          />
          <span role="status">{items.length} of {props.items.length}</span>
          {query && <button type="button" className="text-indigo-300 hover:underline" onClick={clear}>Clear</button>}
        </div>
      )}
      {term && !items.length && props.items.length > 0 && (
        <p className="text-sm text-slate-400">No matches. Try another search or change the status filter.</p>
      )}
      <AssetRows {...props} items={items} searchTerm={term} hideEmptyGroups={!!term || props.hideEmptyGroups} />
    </>
  )
}

function AssetRows<T>({
  searchTerm,
  section,
  items,
  getItemId,
  config,
  density,
  appearanceStyle = 'classic',
  tabularColumns,
  normalLayout = 'list',
  onChangeConfig,
  renderItem,
  getGroupCopyPath,
  createTriggerRef,
  collapseControlRef,
  onGroupsCollapseStateChange,
  hideEmptyGroups = false
}: GroupedAssetSectionProps<T> & { searchTerm: string }): React.JSX.Element {
  const [limits, setLimits] = useState(new Map<string | null, number>())
  const [searchGroups, setSearchGroups] = useState<ReadonlySet<string> | null>(null)
  const [previousTerm, setPreviousTerm] = useState(searchTerm)
  if (previousTerm !== searchTerm) {
    setPreviousTerm(searchTerm)
    setLimits(new Map())
    setSearchGroups(null)
  }
  const allGroups = useMemo(() => new Set(config.groups.map(group => group.id)), [config.groups])
  const page = useCallback((rows: T[], group: string | null = null) =>
    rows.slice(0, limits.get(group) ?? batchSize), [limits])
  const showMore = (rows: T[], group: string | null = null): React.ReactNode => {
    const limit = limits.get(group) ?? batchSize
    if (rows.length <= limit) return null
    return (
      <button
        type="button"
        className="w-full rounded-lg py-2 text-xs font-medium text-indigo-300 hover:bg-indigo-500/10"
        onClick={() => setLimits(prev => new Map(prev).set(group, limit + batchSize))}
      >
        Show more ({limit} of {rows.length} shown)
      </button>
    )
  }
  const getExpandedGroups = useCallback(
    () => searchTerm ? searchGroups ?? allGroups : expandedGroupsBySection.get(section) ?? noExpandedGroups,
    [section, searchTerm, searchGroups, allGroups]
  )
  const expandedGroups = useSyncExternalStore(subscribeToExpandedGroups, getExpandedGroups)
  const setExpandedGroups = useCallback(
    (next: ReadonlySet<string>) => {
      if (searchTerm) return setSearchGroups(next)
      expandedGroupsBySection.set(section, next)
      expandedGroupListeners.forEach((listener) => listener())
    },
    [section, searchTerm]
  )
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined)
  const [draftGroupName, setDraftGroupName] = useState('')
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  const rootRef = useRef<HTMLDivElement | null>(null)
  const dragPayloadRef = useRef<DragPayload | null>(null)
  const dropTargetRef = useRef<DropTarget | null>(null)
  const dragExpandTimerRef = useRef<number | null>(null)
  const lastSelectedIdRef = useRef<string | null>(null)
  const pointerYRef = useRef<number | null>(null)

  useEffect(() => {
    setSelectedIds(new Set())
    lastSelectedIdRef.current = null
  }, [section])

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
      const next = new Set(getExpandedGroups())
      if (!next.delete(groupId)) next.add(groupId)
      setExpandedGroups(next)
    },
    [getExpandedGroups, setExpandedGroups]
  )

  const expandGroup = useCallback(
    (groupId: string) => {
      const current = getExpandedGroups()
      if (!current.has(groupId)) setExpandedGroups(new Set([...current, groupId]))
    },
    [getExpandedGroups, setExpandedGroups]
  )

  const collapseAllGroups = useCallback(() => {
    setExpandedGroups(noExpandedGroups)
  }, [setExpandedGroups])

  const expandAllGroups = useCallback(() => {
    setExpandedGroups(new Set(config.groups.map((group) => group.id)))
  }, [config.groups, setExpandedGroups])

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
    () => hasAnyExpandedGroup(tree, expandedGroups),
    [tree, expandedGroups]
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

  const clearDragExpandTimer = useCallback(() => {
    if (dragExpandTimerRef.current !== null) {
      window.clearTimeout(dragExpandTimerRef.current)
      dragExpandTimerRef.current = null
    }
  }, [])

  const updateDropTarget = useCallback((next: DropTarget | null) => {
    dropTargetRef.current = next
    setDropTarget((prev) => (prev === next ? prev : next))
  }, [])

  const autoExpandTarget =
    typeof dropTarget === 'string' &&
    validGroupIds.has(dropTarget) &&
    !expandedGroups.has(dropTarget)
      ? dropTarget
      : null

  useEffect(() => {
    clearDragExpandTimer()
    if (!autoExpandTarget) return
    dragExpandTimerRef.current = window.setTimeout(() => {
      dragExpandTimerRef.current = null
      if (dropTargetRef.current === autoExpandTarget) {
        expandGroup(autoExpandTarget)
      }
    }, DRAG_EXPAND_DELAY_MS)
    return clearDragExpandTimer
  }, [autoExpandTarget, expandGroup, clearDragExpandTimer])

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
        if (!expandedGroups.has(node.group.id)) continue
        walk(node.children)
        const direct = itemsByGroup.get(node.group.id) ?? []
        for (const item of page(direct, node.group.id)) {
          ordered.push(getItemId(item))
        }
      }
    }
    walk(tree)
    for (const item of page(ungroupedItems)) {
      ordered.push(getItemId(item))
    }
    return ordered
  }, [tree, expandedGroups, itemsByGroup, ungroupedItems, getItemId, page])

  const visibleItemIdSet = useMemo(() => new Set(visibleItemIds), [visibleItemIds])

  // Prune selected IDs and range anchor when items leave the visible list (deleted, filtered, or collapsed)
  useEffect(() => {
    if (lastSelectedIdRef.current !== null && !visibleItemIdSet.has(lastSelectedIdRef.current)) {
      lastSelectedIdRef.current = null
    }
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev
      let changed = false
      const next = new Set<string>()
      for (const id of prev) {
        if (visibleItemIdSet.has(id)) next.add(id)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [visibleItemIdSet])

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

  const confirmDelete = useConfirmDelete()

  const handleDeleteGroup = async (groupId: string): Promise<void> => {
    await onChangeConfig(deleteGroup(config, groupId))
  }

  const requestDeleteGroup = (group: AssetGroup, trigger: HTMLButtonElement): void => {
    confirmDelete(
      {
        title: 'Delete group?',
        description: (
          <>
            Delete group <strong>{group.name}</strong>. Its items will move to{' '}
            {group.parentId ? 'the parent group' : 'the root list'}.
          </>
        ),
        confirmLabel: 'Delete',
        errorMessage: 'Failed to delete group',
        onConfirm: () => handleDeleteGroup(group.id)
      },
      trigger
    )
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
    clearDragExpandTimer()
    setActiveDrag(null)
    updateDropTarget(null)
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

  const canDropOn = (payload: DragPayload | null, target: DropTarget): boolean => {
    if (!payload) return false
    if (payload.kind === 'assets') {
      const next = target === UNGROUPED_DROP_TARGET ? null : target
      return payload.ids.some((id) => (config.assignments[id] ?? null) !== next)
    }
    const nextParentId = target === UNGROUPED_DROP_TARGET ? null : target
    return canMoveGroup(config, payload.id, nextParentId)
  }

  const handleDragOverTarget = (target: DropTarget, e: React.DragEvent): void => {
    pointerYRef.current = e.clientY
    const payload = readPayload(e)
    if (!canDropOn(payload, target)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    if (dropTargetRef.current !== target) {
      updateDropTarget(target)
    }
  }

  const handleDragLeaveTarget = (target: DropTarget, e: React.DragEvent): void => {
    const related = e.relatedTarget instanceof Node ? e.relatedTarget : null
    if (!e.currentTarget.contains(related) && dropTargetRef.current === target) {
      updateDropTarget(null)
    }
  }

  const handleDropOnTarget = async (
    target: DropTarget,
    e: React.DragEvent
  ): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    const payload = readPayload(e)
    endDrag()
    if (!payload || !canDropOn(payload, target)) return

    if (payload.kind === 'assets') {
      const nextGroupId = target === UNGROUPED_DROP_TARGET ? null : target
      if (nextGroupId !== null) expandGroup(nextGroupId)
      setSelectedIds(new Set())
      lastSelectedIdRef.current = null
      await onChangeConfig(assignAssetsToGroup(config, payload.ids, nextGroupId))
    } else {
      const nextParentId = target === UNGROUPED_DROP_TARGET ? null : target
      if (nextParentId !== null) expandGroup(nextParentId)
      await onChangeConfig(moveGroup(config, payload.id, nextParentId))
    }
  }

  const hasGroups = config.groups.length > 0
  const isTabular = appearanceStyle === 'tabular' && Boolean(tabularColumns?.length)
  const tabularGridTemplate = useMemo(
    () => (tabularColumns?.length ? getTabularGridTemplate(tabularColumns) : undefined),
    [tabularColumns]
  )

  const renderWithHelpers = (item: T, depth = 0): React.ReactNode => {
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
            const visibleSelected = selectedIds.has(itemId)
              ? Array.from(selectedIds).filter((id) => visibleItemIdSet.has(id))
              : []
            const ids = visibleSelected.length > 0 ? visibleSelected : [itemId]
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

    return renderItem(item, { moveControl, dragProps, depth, gridTemplate: tabularGridTemplate })
  }

  const renderItemList = (bucketItems: T[]): React.ReactNode => {
    if (bucketItems.length === 0) return null

    if (density === 'compact') {
      return (
        <div className="rounded-xl border border-slate-800 bg-[#0e121c] divide-y divide-slate-800/70 overflow-hidden">
          {bucketItems.map((item) => (
            <React.Fragment key={getItemId(item)}>{renderWithHelpers(item, 0)}</React.Fragment>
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
          <React.Fragment key={getItemId(item)}>{renderWithHelpers(item, 0)}</React.Fragment>
        ))}
      </div>
    )
  }

  const renderCreateForm = (placeholder: string): React.ReactNode => (
    <FadeSlide direction="down" distance={6} duration={0.18}>
      <form
        onSubmit={(e) => void handleSubmitCreate(e)}
        className="flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-[#111622] px-3 py-2"
      >
        <FolderPlusIcon size={16} className="text-indigo-400 shrink-0" />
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
        <IconButton
          type="submit"
          disabled={!draftGroupName.trim()}
          tooltip="Create group"
          variant="primary"
          size="xs"
        >
          <CheckIcon size={14} />
        </IconButton>
        <IconButton
          onClick={() => {
            setCreatingParentId(undefined)
            setDraftGroupName('')
          }}
          tooltip="Cancel"
          variant="ghost"
          size="xs"
        >
          <XIcon size={14} />
        </IconButton>
      </form>
    </FadeSlide>
  )

  const subtreeContainsCreatingTarget = (node: GroupTreeNode): boolean => {
    if (creatingParentId === undefined || creatingParentId === null) return false
    if (node.group.id === creatingParentId) return true
    return node.children.some(subtreeContainsCreatingTarget)
  }

  const renderGroupNode = (node: GroupTreeNode): React.ReactNode => {
    const { group } = node
    const isCollapsed = !expandedGroups.has(group.id)
    const directItems = itemsByGroup.get(group.id) ?? []
    const totalCount = countSubtreeAssets(node, itemsByGroup)
    if (hideEmptyGroups && totalCount === 0 && !subtreeContainsCreatingTarget(node)) {
      return null
    }
    const isDropTarget = dropTarget === group.id
    const isRenaming = renamingGroupId === group.id
    const isCreatingChild = creatingParentId === group.id
    const visibleChildren = hideEmptyGroups
      ? node.children.filter(
          (child) =>
            countSubtreeAssets(child, itemsByGroup) > 0 || subtreeContainsCreatingTarget(child)
        )
      : node.children
    const deleteTooltip = group.parentId
      ? 'Delete group (items move to parent)'
      : 'Delete group (items move to root)'

    return (
      <div
        key={group.id}
        onDragOver={(e) => handleDragOverTarget(group.id, e)}
        onDragLeave={(e) => handleDragLeaveTarget(group.id, e)}
        onDrop={(e) => void handleDropOnTarget(group.id, e)}
        className={`rounded-xl transition-all duration-200 ${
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
          onClick={() => {
            if (!isRenaming) toggleCollapse(group.id)
          }}
          className={`group/header flex items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-[#111622]/90 hover:border-slate-700/90 px-3 py-2 transition-colors ${
            isRenaming ? '' : 'cursor-pointer hover:bg-[#151b2a]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <IconButton
              onClick={(e) => {
                e.stopPropagation()
                toggleCollapse(group.id)
              }}
              tooltip={isCollapsed ? 'Expand' : 'Collapse'}
              aria-expanded={!isCollapsed}
              size="xs"
              className="p-0.5 shrink-0"
            >
              <motion.span
                animate={{ rotate: isCollapsed ? 0 : 90 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="inline-flex"
              >
                <ChevronRightIcon size={15} />
              </motion.span>
            </IconButton>
            {isCollapsed ? (
              <FolderIcon size={16} className="text-indigo-400 shrink-0" />
            ) : (
              <FolderOpenIcon size={16} className="text-indigo-400 shrink-0" />
            )}
            {isRenaming ? (
              <form
                onClick={(e) => e.stopPropagation()}
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSubmitRename(group.id)
                }}
                className="flex items-center gap-1 flex-1 min-w-0"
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
                <IconButton type="submit" tooltip="Save" variant="success" size="xs">
                  <CheckIcon size={14} />
                </IconButton>
                <IconButton
                  onClick={() => {
                    setRenamingGroupId(null)
                    setRenameValue('')
                  }}
                  tooltip="Cancel"
                  variant="ghost"
                  size="xs"
                >
                  <XIcon size={14} />
                </IconButton>
              </form>
            ) : (
              <div className="flex items-center gap-2 min-w-0 text-left">
                <span className="text-xs font-semibold text-white truncate">{group.name}</span>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400 shrink-0">
                  {totalCount}
                </span>
              </div>
            )}
          </div>

          {!isRenaming && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center gap-0.5 shrink-0"
            >
              {(() => {
                const copyPath = getGroupCopyPath?.(group, collectSubtreeItems(node)) ?? null
                if (!copyPath) return null
                return (
                  <CopyUrlButton
                    url={copyPath}
                    tooltip={`Copy path: ${copyPath}`}
                    size="xs"
                    iconSize={14}
                  />
                )
              })()}
              <IconButton
                onClick={() => {
                  expandGroup(group.id)
                  setRenamingGroupId(null)
                  setDraftGroupName('')
                  setCreatingParentId(group.id)
                }}
                tooltip="New subgroup"
                variant="ghost"
                size="xs"
                className="hover:text-indigo-300"
              >
                <FolderPlusIcon size={14} />
              </IconButton>
              <IconButton
                onClick={() => {
                  setCreatingParentId(undefined)
                  setRenamingGroupId(group.id)
                  setRenameValue(group.name)
                }}
                tooltip="Rename"
                variant="ghost"
                size="xs"
              >
                <PencilIcon size={14} />
              </IconButton>
              <IconButton
                onClick={(e) => requestDeleteGroup(group, e.currentTarget)}
                tooltip={deleteTooltip}
                aria-label={`Delete group ${group.name}`}
                variant="danger"
                size="xs"
              >
                <TrashIcon size={14} />
              </IconButton>
            </div>
          )}
        </div>

        {/* Group Body */}
        <Collapsible open={!isCollapsed}>
          <div
            inert={isCollapsed}
            className="border-l border-slate-800/80 ml-3 pl-3 mt-2 space-y-2.5"
          >
            <AnimatePresence>
              {isCreatingChild && renderCreateForm(`New subgroup in "${group.name}"…`)}
            </AnimatePresence>

            {visibleChildren.map((child) => renderGroupNode(child))}

            {directItems.length > 0 && renderItemList(page(directItems, group.id))}
            {showMore(directItems, group.id)}

            {visibleChildren.length === 0 && directItems.length === 0 && !isCreatingChild && (
              <div className="rounded-lg border border-dashed border-slate-800/80 bg-[#0e121c]/40 px-3 py-2 text-[11px] text-slate-500">
                Empty group
              </div>
            )}
          </div>
        </Collapsible>
      </div>
    )
  }

  const renderTabularCreateForm = (placeholder: string, depth: number): React.ReactNode => (
    <FadeSlide direction="down" distance={4} duration={0.16}>
      <form
        onSubmit={(e) => void handleSubmitCreate(e)}
        style={{ paddingLeft: `${12 + depth * 16}px` }}
        className="flex items-center gap-2 border-b border-indigo-500/35 bg-indigo-500/[0.08] pr-3 py-1.5"
      >
        <FolderPlusIcon size={14} className="text-indigo-400 shrink-0" />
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
        <IconButton
          type="submit"
          disabled={!draftGroupName.trim()}
          tooltip="Create group"
          variant="primary"
          size="xs"
        >
          <CheckIcon size={13} />
        </IconButton>
        <IconButton
          onClick={() => {
            setCreatingParentId(undefined)
            setDraftGroupName('')
          }}
          tooltip="Cancel"
          variant="ghost"
          size="xs"
        >
          <XIcon size={13} />
        </IconButton>
      </form>
    </FadeSlide>
  )

  const renderTabularGroupNode = (node: GroupTreeNode, depth: number): React.ReactNode => {
    const { group } = node
    const isCollapsed = !expandedGroups.has(group.id)
    const directItems = itemsByGroup.get(group.id) ?? []
    const totalCount = countSubtreeAssets(node, itemsByGroup)
    if (hideEmptyGroups && totalCount === 0 && !subtreeContainsCreatingTarget(node)) {
      return null
    }
    const isDropTarget = dropTarget === group.id
    const isRenaming = renamingGroupId === group.id
    const isCreatingChild = creatingParentId === group.id
    const visibleChildren = hideEmptyGroups
      ? node.children.filter(
          (child) =>
            countSubtreeAssets(child, itemsByGroup) > 0 || subtreeContainsCreatingTarget(child)
        )
      : node.children
    const deleteTooltip = group.parentId
      ? 'Delete group (items move to parent)'
      : 'Delete group (items move to root)'
    const actionsColIndex = Math.max(2, (tabularColumns?.length ?? 4) - 1)
    const copyPath = getGroupCopyPath?.(group, collectSubtreeItems(node)) ?? null

    return (
      <div
        key={group.id}
        onDragOver={(e) => handleDragOverTarget(group.id, e)}
        onDragLeave={(e) => handleDragLeaveTarget(group.id, e)}
        onDrop={(e) => void handleDropOnTarget(group.id, e)}
        className={`transition-colors ${
          isDropTarget ? 'bg-indigo-500/10 ring-1 ring-inset ring-indigo-500/50' : ''
        }`}
      >
        <div
          draggable={!isRenaming}
          onDragStart={(e) => {
            if (isRenaming) return
            startDrag({ kind: 'group', id: group.id }, e)
          }}
          onDragEnd={endDrag}
          onClick={() => {
            if (!isRenaming) toggleCollapse(group.id)
          }}
          style={{ gridTemplateColumns: tabularGridTemplate }}
          className={`group/row grid items-center gap-2 px-3 h-8 border-b border-white/[0.05] transition-colors ${
            depth === 0 ? 'bg-white/[0.018]' : 'bg-white/[0.008]'
          } ${isRenaming ? '' : 'cursor-pointer hover:bg-white/[0.04]'}`}
        >
          <div
            style={{
              paddingLeft: depth * 16,
              ...(isRenaming ? { gridColumn: '1 / -1' } : {})
            }}
            className="flex items-center gap-1.5 min-w-0"
          >
            <IconButton
              onClick={(e) => {
                e.stopPropagation()
                toggleCollapse(group.id)
              }}
              tooltip={isCollapsed ? 'Expand' : 'Collapse'}
              aria-expanded={!isCollapsed}
              size="xs"
              className="p-0.5 shrink-0 text-slate-500"
            >
              <motion.span
                animate={{ rotate: isCollapsed ? 0 : 90 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="inline-flex"
              >
                <ChevronRightIcon size={13} />
              </motion.span>
            </IconButton>
            {isCollapsed ? (
              <FolderIcon size={14} className="text-indigo-400 shrink-0" />
            ) : (
              <FolderOpenIcon size={14} className="text-indigo-400 shrink-0" />
            )}
            {isRenaming ? (
              <form
                onClick={(e) => e.stopPropagation()}
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSubmitRename(group.id)
                }}
                className="flex items-center gap-1 flex-1 min-w-0"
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
                  className="flex-1 min-w-0 rounded bg-[#0a0c10] border border-indigo-500/60 px-2 py-0.5 text-xs text-white focus:outline-none"
                />
                <IconButton type="submit" tooltip="Save" variant="success" size="xs">
                  <CheckIcon size={13} />
                </IconButton>
                <IconButton
                  onClick={() => {
                    setRenamingGroupId(null)
                    setRenameValue('')
                  }}
                  tooltip="Cancel"
                  variant="ghost"
                  size="xs"
                >
                  <XIcon size={13} />
                </IconButton>
              </form>
            ) : (
              <>
                <span className="text-[11.5px] font-semibold text-slate-200 truncate">
                  {group.name}
                </span>
                <span className="text-[10.5px] text-slate-500 tabular-nums shrink-0">
                  {totalCount}
                </span>
              </>
            )}
          </div>

          {!isRenaming && (
            <TabularActions style={{ gridColumn: actionsColIndex }}>
              {copyPath && (
                <CopyUrlButton
                  url={copyPath}
                  tooltip={`Copy path: ${copyPath}`}
                  size="xs"
                  iconSize={13}
                />
              )}
              <IconButton
                onClick={() => {
                  expandGroup(group.id)
                  setRenamingGroupId(null)
                  setDraftGroupName('')
                  setCreatingParentId(group.id)
                }}
                tooltip="New subgroup"
                variant="ghost"
                size="xs"
                className="hover:text-indigo-300"
              >
                <FolderPlusIcon size={13} />
              </IconButton>
              <IconButton
                onClick={() => {
                  setCreatingParentId(undefined)
                  setRenamingGroupId(group.id)
                  setRenameValue(group.name)
                }}
                tooltip="Rename"
                variant="ghost"
                size="xs"
              >
                <PencilIcon size={13} />
              </IconButton>
              <IconButton
                onClick={(e) => requestDeleteGroup(group, e.currentTarget)}
                tooltip={deleteTooltip}
                aria-label={`Delete group ${group.name}`}
                variant="danger"
                size="xs"
              >
                <TrashIcon size={13} />
              </IconButton>
            </TabularActions>
          )}
        </div>

        <Collapsible open={!isCollapsed}>
          <div inert={isCollapsed}>
            <AnimatePresence>
              {isCreatingChild && renderTabularCreateForm(`New subgroup in "${group.name}"…`, depth + 1)}
            </AnimatePresence>

            {visibleChildren.map((child) => renderTabularGroupNode(child, depth + 1))}

            {page(directItems, group.id).map((item) => (
              <React.Fragment key={getItemId(item)}>
                {renderWithHelpers(item, depth + 1)}
              </React.Fragment>
            ))}
            {showMore(directItems, group.id)}

            {visibleChildren.length === 0 && directItems.length === 0 && !isCreatingChild && (
              <div
                style={{ paddingLeft: `${12 + (depth + 1) * 16}px` }}
                className="pr-3 py-2 text-[11px] text-slate-500 border-b border-white/[0.04]"
              >
                Empty group
              </div>
            )}
          </div>
        </Collapsible>
      </div>
    )
  }

  // When filtering hides empty groups and no items match, render nothing unless creating a group
  if (hideEmptyGroups && items.length === 0 && creatingParentId === undefined) {
    return <></>
  }

  const visibleTree = hideEmptyGroups
    ? tree.filter(
        (node) =>
          countSubtreeAssets(node, itemsByGroup) > 0 || subtreeContainsCreatingTarget(node)
      )
    : tree

  const showUngroupedZone = ungroupedItems.length > 0 || activeDrag !== null

  if (isTabular && tabularColumns && tabularGridTemplate) {
    if (!hasGroups && creatingParentId !== null && items.length === 0) {
      return <></>
    }
    const flatItems = hasGroups ? ungroupedItems : items
    const showTabularUngrouped = hasGroups ? showUngroupedZone : flatItems.length > 0

    return (
      <div
        ref={rootRef}
        className="rounded-[10px] border border-white/[0.07] bg-[#0d1016] overflow-hidden"
      >
        <div
          style={{ gridTemplateColumns: tabularGridTemplate }}
          className="grid items-center gap-2 px-3 h-[30px] bg-white/[0.025] border-b border-white/[0.07] text-[10px] font-semibold uppercase tracking-[0.07em] text-slate-500 select-none"
        >
          {tabularColumns.map((col) => (
            <div key={col.key} className={col.align === 'right' ? 'text-right' : 'text-left'}>
              {col.label}
            </div>
          ))}
        </div>

        <AnimatePresence>
          {creatingParentId === null && renderTabularCreateForm('New group name…', 0)}
        </AnimatePresence>

        {visibleTree.map((node) => renderTabularGroupNode(node, 0))}

        {showTabularUngrouped && (
          <div
            onDragOver={
              hasGroups ? (e) => handleDragOverTarget(UNGROUPED_DROP_TARGET, e) : undefined
            }
            onDragLeave={
              hasGroups ? (e) => handleDragLeaveTarget(UNGROUPED_DROP_TARGET, e) : undefined
            }
            onDrop={
              hasGroups ? (e) => void handleDropOnTarget(UNGROUPED_DROP_TARGET, e) : undefined
            }
            className={`transition-colors ${
              dropTarget === UNGROUPED_DROP_TARGET
                ? 'bg-indigo-500/10 ring-1 ring-inset ring-indigo-500/50'
                : ''
            }`}
          >
            {hasGroups && (
              <div className="flex items-center gap-2 px-3 h-7 bg-white/[0.014] border-b border-white/[0.05]">
                <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-slate-500">
                  Ungrouped
                </span>
                <span className="text-[10px] text-slate-500 tabular-nums">
                  {ungroupedItems.length}
                </span>
                {activeDrag && (
                  <span className="text-[10.5px] text-indigo-300/80 ml-1">Drop to ungroup</span>
                )}
              </div>
            )}
            {flatItems.length > 0 ? (
              page(flatItems).map((item) => (
                <React.Fragment key={getItemId(item)}>{renderWithHelpers(item, 0)}</React.Fragment>
              ))
            ) : (
              <div className="px-3 py-2.5 text-center text-[11px] text-slate-500">
                Drop to ungroup
              </div>
            )}
            {showMore(flatItems)}
          </div>
        )}
      </div>
    )
  }

  // Zero clutter when no groups exist (and not currently creating one)
  if (!hasGroups && creatingParentId !== null) {
    return <>{renderItemList(page(items))}{showMore(items)}</>
  }

  return (
    <div ref={rootRef} className="space-y-3.5">
      <AnimatePresence>
        {creatingParentId === null && renderCreateForm('New group name…')}
      </AnimatePresence>

      {visibleTree.length > 0 && (
        <div className="space-y-3">{visibleTree.map((node) => renderGroupNode(node))}</div>
      )}

      {showUngroupedZone && (
        <div
          onDragOver={(e) => handleDragOverTarget(UNGROUPED_DROP_TARGET, e)}
          onDragLeave={(e) => handleDragLeaveTarget(UNGROUPED_DROP_TARGET, e)}
          onDrop={(e) => void handleDropOnTarget(UNGROUPED_DROP_TARGET, e)}
          className={`space-y-2 rounded-xl transition-all duration-200 ${
            dropTarget === UNGROUPED_DROP_TARGET
              ? 'ring-2 ring-indigo-500/60 bg-indigo-500/10 p-2'
              : ''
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
                <span className="text-[11px] text-indigo-300/80">Drop to ungroup</span>
              )}
            </div>
          )}
          {ungroupedItems.length > 0 ? (
            <>{renderItemList(page(ungroupedItems))}{showMore(ungroupedItems)}</>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-800 bg-[#0e121c]/40 px-4 py-3 text-center text-xs text-slate-500">
              Drop to ungroup
            </div>
          )}
        </div>
      )}
    </div>
  )
}
