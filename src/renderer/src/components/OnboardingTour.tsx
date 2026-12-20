import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react'
import { CircleCheck } from 'lucide-react'
import { ArrowRightIcon, CheckIcon, ChevronDownIcon, CompassIcon, XIcon } from './icons/AnimatedIcons'
import { HoverActionButton, IconButton } from './ui'
import {
  controlToReveal,
  followApp,
  goToStep,
  placePopup,
  TOUR_STEPS,
  type Box,
  type PopupPlacement,
  type TourMark,
  type TourProgress,
  type TourScene,
  type TourSide,
  type TourStep,
  type TourStepId
} from '../utils/onboardingTour'

export type TourEnding = 'finished' | 'skipped'

interface OnboardingTourProps {
  activeHarnessCount: number
  /** Creating a skill also writes to the enabled harnesses. */
  autoSync: boolean
  planningPreview: boolean
  /** Counts from the open preview. */
  preview: { changes: number; conflicts: number } | null
  onExit: (ending: TourEnding) => void
}

interface Guide {
  alreadyDone: boolean
  /** The step's target is gone, so the popup points at this way back to it. */
  lost: TourMark | null
  /** Using the highlighted control would discard the open agent's unsaved changes. */
  losesAgent: boolean
  /** The target is scrolled out of sight. */
  scrolledAway: boolean
  highlight: Box | null
  place: PopupPlacement
  /** Ease to a new target. After that the popup follows it without lag. */
  glide: boolean
}

const POPUP_WIDTH = 288
const HIGHLIGHT_PADDING = 5
/** Room kept free beside a dialog: the popup, its pointer and margins. */
const DIALOG_ROOM = '308px'
/** How long a target may be missing, for example while a page or dialog animates. */
const SETTLE_MS = 350
const REVEAL_MS = 5000
const GLIDE_MS = 280

const find = (mark: TourMark): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-tour="${mark}"]`)

function readScene(): TourScene {
  const isOpen = (mark: TourMark): boolean => find(mark)?.hasAttribute('aria-current') ?? false
  return {
    tab: isOpen('nav-skills') ? 'skills' : isOpen('nav-mcps') ? 'mcps' : isOpen('nav-agent-builder') ? 'agent-builder' : 'other',
    skillForm: find('skill-name') !== null,
    toolkit: isOpen('agent-toolkit'),
    unsavedAgent: find('agent-unsaved') !== null,
    preview: find('preview-summary') !== null
  }
}

/** The New local skill button is only on the Skills page, so the way there comes first. */
const wayBack = (step: TourStep): TourMark => find(step.fallback) ? step.fallback : 'nav-skills'

const topDialog = (): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')].at(-1)

const boxOf = (element: Element): Box => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) }
}

/** The window area in which the element can be seen, after its scroll containers cut it off. */
function visibleArea(element: HTMLElement): { top: number; bottom: number } {
  let top = 0
  let bottom = window.innerHeight
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent === document.body || getComputedStyle(parent).overflowY === 'visible') continue
    const box = parent.getBoundingClientRect()
    top = Math.max(top, box.top)
    bottom = Math.min(bottom, box.bottom)
  }
  return { top, bottom }
}

const FALLBACK_SIDES: TourSide[] = ['right', 'bottom', 'left', 'top']

const POINTER_CLASS: Record<TourSide, string> = {
  right: '-left-[5.5px] border-b border-l',
  left: '-right-[5.5px] border-t border-r',
  bottom: '-top-[5.5px] border-t border-l',
  top: '-bottom-[5.5px] border-b border-r'
}

function describe(
  id: TourStepId,
  { activeHarnessCount, autoSync, planningPreview, preview }: OnboardingTourProps
): { title: string; text: string; lostTitle?: string; lostText?: string } {
  switch (id) {
    case 'skills':
      return {
        title: 'Open Skills',
        text: 'Skills are instructions your coding agents can reuse. Keep each one here once and share it with every harness.'
      }
    case 'new-skill':
      return {
        title: 'Add a skill',
        text: 'Open the form with this button. Nothing is saved until you choose Create.',
        lostTitle: 'Back to Skills',
        lostText: 'The next step is on the Skills page.'
      }
    case 'skill-name':
      return {
        title: 'Name it',
        text: `A name is all it needs. Create it now, or close the form and come back later.${
          autoSync && activeHarnessCount > 0 ? ' Create also links it to your active harnesses.' : ''
        }`,
        lostTitle: 'Open the form',
        lostText: 'Use New local skill to see the form.'
      }
    case 'mcps':
      return {
        title: 'Open MCP Servers',
        text: 'Servers work the same way. Add one here and each harness gets it in the format it expects.'
      }
    case 'agent-builder':
      return {
        title: 'Open Agent Builder',
        text: 'An agent is a helper with its own job. Build one from the skills and MCP servers you keep here.'
      }
    case 'agent-toolkit':
      return {
        title: 'Give it a toolkit',
        text: 'Open this to pick the skills and MCP servers it works with. Picks are not saved until you create or save the agent.',
        lostTitle: 'Back to Agent Builder',
        lostText: 'The next step is on the Agent Builder page.'
      }
    case 'preview':
      return {
        title: 'Preview your sync',
        text: 'See every change before it happens. Opening the preview changes nothing.'
      }
    case 'review': {
      if (!preview) {
        return planningPreview
          ? { title: 'Preparing the preview', text: 'It opens in a moment.' }
          : { title: 'Open the preview', text: 'Use Preview & Sync to see the plan.' }
      }
      const conflicts = preview.conflicts ? ' Conflicts are skipped until you choose what to keep.' : ''
      if (preview.changes) {
        return {
          title: 'Check, then apply',
          text: `These counts show what Apply would change. Close the preview to leave your harnesses as they are.${conflicts}`
        }
      }
      return {
        title: 'Nothing to sync yet',
        text: activeHarnessCount === 0
          ? 'Turn on a harness in Harnesses. What you add will then be listed here first.'
          : `New changes are listed here before they reach your harnesses.${conflicts}`
      }
    }
  }
}

/**
 * Hands-on tour of the main workflow. It points at the app's real controls, reads what the app
 * shows on every frame, and moves on when the user does what a step asks for. It never saves
 * anything: moving between steps only switches pages and opens or closes the form and the preview.
 */
export const OnboardingTour: React.FC<OnboardingTourProps> = (props) => {
  const { onExit } = props
  const reduceMotion = useReducedMotion()
  const titleId = useId()
  const textId = useId()
  const popupRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLButtonElement>(null)
  const openedFrom = useRef(document.activeElement)
  const [index, setIndex] = useState(0)
  const [guide, setGuide] = useState<Guide | null>(null)
  const [minimized, setMinimized] = useState(false)

  // Everything the frame loop changes without needing a render.
  const run = useRef({
    progress: null as TourProgress | null,
    revealing: true,
    revealUntil: 0,
    pressed: null as TourMark | null,
    scrollPending: true,
    found: false,
    glideUntil: 0,
    lastSeen: 0,
    minimized: false,
    ended: false
  })

  const exit = useCallback((ending: TourEnding) => {
    if (run.current.ended) return
    run.current.ended = true
    if (popupRef.current?.contains(document.activeElement) || pillRef.current === document.activeElement) {
      if (openedFrom.current instanceof HTMLElement && openedFrom.current.isConnected) {
        openedFrom.current.focus()
      }
    }
    onExit(ending)
  }, [onExit])

  const startStep = useCallback((progress: TourProgress) => {
    const now = performance.now()
    Object.assign(run.current, {
      progress, revealing: true, revealUntil: now + REVEAL_MS, pressed: null, scrollPending: true, found: false, lastSeen: now
    })
    setIndex(progress.index)
  }, [])

  const move = useCallback((change: 1 | -1) => {
    const { progress } = run.current
    if (!progress) return
    const next = goToStep(progress.index + change, readScene(), change > 0)
    if (next.index >= TOUR_STEPS.length) exit('finished')
    else {
      startStep(next)
      // The first step has no Back button to keep the focus.
      if (next.index === 0) popupRef.current?.focus({ preventScroll: true })
    }
  }, [exit, startStep])

  const update = useCallback(() => {
    const state = run.current
    if (state.ended) return
    const now = performance.now()
    const scene = readScene()
    const before = state.progress
    const progress = before ? followApp(before, scene) : goToStep(0, scene)
    if (progress.index >= TOUR_STEPS.length) return exit('finished')
    if (progress.index !== before?.index) startStep(progress)
    else state.progress = progress

    const step = TOUR_STEPS[progress.index]
    if (state.minimized) return

    if (state.revealing) {
      const mark = controlToReveal(step.id, scene)
      if (!mark || now > state.revealUntil) state.revealing = false
      else if (mark !== state.pressed) {
        const control = find(mark)
        if (control) {
          state.pressed = mark
          control.click()
        }
      }
    }

    const dialog = topDialog()
    const reachable = (element: HTMLElement | null): element is HTMLElement =>
      element !== null && (!dialog || dialog.contains(element))
    let target = find(step.target)
    let lost: TourMark | null = null
    if (reachable(target)) {
      state.lastSeen = now
      if (!state.found) {
        state.found = true
        state.glideUntil = now + GLIDE_MS
      }
    } else {
      // Keep the popup where it is while the app is still getting there.
      if (state.revealing || now - state.lastSeen < SETTLE_MS) return
      // Another dialog is in front. The tour comes back when it closes.
      if (dialog) return setGuide(null)
      lost = wayBack(step)
      target = find(lost)
    }
    if (!target) return setGuide(null)

    let box = boxOf(target)
    let area = visibleArea(target)
    if (state.scrollPending) {
      state.scrollPending = false
      if (box.top < area.top || box.top + box.height > area.bottom) {
        target.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' })
        box = boxOf(target)
        area = visibleArea(target)
      }
    }
    const scrolledAway = box.top + box.height <= area.top || box.top >= area.bottom
    const anchor = scrolledAway
      ? { ...box, height: 0, top: box.top >= area.bottom ? area.bottom : area.top }
      : box
    const popup = popupRef.current
    const panel = step.inDialog && !lost ? dialog?.firstElementChild : null
    const place = placePopup(
      anchor,
      { width: POPUP_WIDTH, height: popup?.offsetHeight ?? 180 },
      { width: window.innerWidth, height: window.innerHeight },
      lost ? FALLBACK_SIDES : step.sides,
      panel ? boxOf(panel) : undefined
    )
    const next: Guide = {
      alreadyDone: progress.alreadyDone,
      lost,
      losesAgent: scene.unsavedAgent && ['nav-skills', 'nav-mcps'].includes(lost ?? step.target),
      scrolledAway,
      highlight: scrolledAway ? null : box,
      place,
      glide: now < state.glideUntil
    }
    setGuide(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
  }, [exit, reduceMotion, startStep])

  useLayoutEffect(() => {
    let frame = 0
    const tick = (): void => {
      update()
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [update])

  const step = TOUR_STEPS[index]
  const shown = guide !== null && !minimized

  const makeRoom = Boolean(step.inDialog) && !minimized
  useLayoutEffect(() => {
    if (!makeRoom) return
    const root = document.documentElement
    root.style.setProperty('--dialog-side-room', DIALOG_ROOM)
    return () => {
      root.style.removeProperty('--dialog-side-room')
    }
  }, [makeRoom])

  // Focus moves here when the tour opens or comes back from its pill, never while the user works.
  const focusNext = useRef<'popup' | 'pill' | null>('popup')
  useEffect(() => {
    const element = focusNext.current === 'popup' ? popupRef.current : pillRef.current
    if (!focusNext.current || !element) return
    focusNext.current = null
    element.focus({ preventScroll: true })
  }, [shown, minimized])

  const changeMinimized = useCallback((next: boolean) => {
    run.current.minimized = next
    focusNext.current = next ? 'pill' : 'popup'
    if (next) setGuide(null)
    else if (run.current.progress) {
      startStep(goToStep(run.current.progress.index, readScene()))
      // Point the way instead of leaving a page the user may be working on.
      run.current.revealing = false
    }
    setMinimized(next)
  }, [startStep])

  useEffect(() => {
    if (!shown) return
    const handleKeyDown = (event: KeyboardEvent): void => {
      const popup = popupRef.current
      if (!popup) return
      const inPopup = popup.contains(document.activeElement)
      if (event.key === 'Escape' && inPopup && !topDialog()) {
        // App dialogs close on Escape, so it only belongs to the tour when none is open.
        changeMinimized(true)
      } else if (event.key === 'F6') {
        event.preventDefault()
        const target = find(TOUR_STEPS[index].target) ?? find(wayBack(TOUR_STEPS[index]))
        const control = target?.matches('button, input') ? target : target?.querySelector<HTMLElement>('button')
        if (inPopup) control?.focus()
        else popup.focus()
      }
    }
    // Choosing a page that is already open changes nothing, so the click itself counts.
    const handleClick = (event: MouseEvent): void => {
      const { progress } = run.current
      if (progress?.alreadyDone && event.target instanceof Node &&
        find(TOUR_STEPS[progress.index].target)?.contains(event.target)) move(1)
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('click', handleClick, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('click', handleClick, true)
    }
  }, [changeMinimized, index, move, shown])

  // The counts stay while the preview fades out.
  const lastPreview = useRef(props.preview)
  if (props.preview || step.id !== 'review') lastPreview.current = props.preview
  const { title, text, lostTitle, lostText } = describe(
    guide?.lost === 'nav-skills' ? 'new-skill' : step.id, { ...props, preview: lastPreview.current }
  )
  const last = index === TOUR_STEPS.length - 1
  const place = guide?.place
  const highlight = guide?.highlight
  const glide = guide?.glide && !reduceMotion
    ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), width 260ms cubic-bezier(0.22, 1, 0.36, 1), height 260ms cubic-bezier(0.22, 1, 0.36, 1)'
    : undefined

  return createPortal(
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {shown && highlight && (
          <motion.div
            key="highlight"
            data-tour-highlight=""
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[60] pointer-events-none overflow-hidden"
          >
            <div
              className={`absolute left-0 top-0 rounded-xl border-2 border-cyan-300 ${
                step.inDialog ? '' : 'shadow-[0_0_0_200vmax_rgba(3,5,10,0.5)]'
              }`}
              style={{
                width: highlight.width + HIGHLIGHT_PADDING * 2,
                height: highlight.height + HIGHLIGHT_PADDING * 2,
                transform: `translate(${highlight.left - HIGHLIGHT_PADDING}px, ${highlight.top - HIGHLIGHT_PADDING}px)`,
                transition: glide
              }}
            >
              <span className="absolute -inset-0.5 rounded-xl outline-2 outline-cyan-300 opacity-0 animate-[tour-pulse_1.8s_ease-out_infinite]" />
            </div>
          </motion.div>
        )}

        {shown && place && (
          <motion.div
            key="popup"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed left-0 top-0 z-[61] pointer-events-none"
          >
            <div
              ref={popupRef}
              role="dialog"
              aria-labelledby={titleId}
              aria-describedby={textId}
              tabIndex={-1}
              data-tour-popup={step.id}
              className="relative pointer-events-auto rounded-xl border border-cyan-400/40 bg-[#141b2a] text-slate-100 shadow-2xl shadow-black/60 focus:outline-none focus-visible:ring-1 focus-visible:ring-slate-300/50"
              style={{
                width: POPUP_WIDTH,
                transform: `translate(${place.left}px, ${place.top}px)`,
                transition: glide
              }}
            >
              {place.side && (
                <span
                  aria-hidden="true"
                  className={`absolute h-2.5 w-2.5 rotate-45 border-cyan-400/40 bg-[#141b2a] ${POINTER_CLASS[place.side]}`}
                  style={place.side === 'left' || place.side === 'right'
                    ? { top: place.pointer - 5 }
                    : { left: place.pointer - 5 }}
                />
              )}
              <div className="flex items-center justify-between gap-2 pl-4 pr-2 pt-2">
                <span className="text-[11px] font-medium tabular-nums text-cyan-200/90">
                  <span className="sr-only">Tour step </span>
                  {index + 1} of {TOUR_STEPS.length}
                </span>
                <div className="flex items-center gap-0.5">
                  <IconButton tooltip="Minimize tour" size="xs" onClick={() => changeMinimized(true)}>
                    <ChevronDownIcon size={14} />
                  </IconButton>
                  <IconButton tooltip="Skip tour" size="xs" onClick={() => exit('skipped')}>
                    <XIcon size={14} />
                  </IconButton>
                </div>
              </div>

              <div aria-live="polite" aria-atomic="true" className="px-4 pb-3 pt-0.5">
                <motion.div
                  key={`${step.id}-${guide.lost}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                >
                  <h2 id={titleId} className="flex items-center gap-1.5 text-sm font-semibold text-white">
                    {guide.lost ? lostTitle ?? title : title}
                    {guide.alreadyDone && (
                      <>
                        <CircleCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        <span className="sr-only">Done</span>
                      </>
                    )}
                  </h2>
                  <p id={textId} className="mt-1 text-xs leading-relaxed text-slate-300">
                    {guide.lost ? lostText ?? text : text}
                    {guide.losesAgent && ' Save your open agent first, or its changes are lost.'}
                  </p>
                </motion.div>
                {guide.scrolledAway && (
                  <button
                    type="button"
                    onClick={() => { run.current.scrollPending = true }}
                    className="mt-1.5 text-xs font-medium text-cyan-300 hover:underline cursor-pointer"
                  >
                    Show it
                  </button>
                )}
                <span className="sr-only">Press F6 to move between this guide and the highlighted control.</span>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-slate-700/50 px-3 py-2">
                <div className="flex items-center gap-1" aria-hidden="true">
                  {TOUR_STEPS.map(({ id }, position) => (
                    <span
                      key={id}
                      className={`h-1.5 rounded-full transition-all duration-200 ${
                        position === index ? 'w-4 bg-cyan-300' : position < index ? 'w-1.5 bg-emerald-400' : 'w-1.5 bg-slate-600'
                      }`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {index > 0 && (
                    <IconButton tooltip="Back" size="sm" onClick={() => move(-1)}>
                      <ArrowRightIcon size={14} className="rotate-180" />
                    </IconButton>
                  )}
                  <HoverActionButton
                    onClick={() => move(1)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
                  >
                    {last ? 'Finish' : 'Next'}
                    {last ? <CheckIcon size={14} /> : <ArrowRightIcon size={14} />}
                  </HoverActionButton>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {minimized && (
          <motion.div
            key="pill"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-x-0 bottom-3 z-[61] flex justify-center pointer-events-none"
          >
            <HoverActionButton
              ref={pillRef}
              onClick={() => changeMinimized(false)}
              className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-cyan-400/40 bg-[#141b2a] px-3.5 py-1.5 text-xs font-medium text-slate-100 shadow-xl shadow-black/50 transition-colors hover:border-cyan-300/70 focus:outline-none focus-visible:border-cyan-300 cursor-pointer"
            >
              <CompassIcon size={14} className="text-cyan-300" />
              Resume tour
              <span className="tabular-nums text-slate-400">{index + 1}/{TOUR_STEPS.length}</span>
            </HoverActionButton>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>,
    document.body
  )
}

