/** Marks the controls the tour points at: `data-tour="<name>"`. */
export type TourMark =
  | 'nav-skills'
  | 'nav-mcps'
  | 'nav-agent-builder'
  | 'new-skill'
  | 'skill-name'
  | 'skill-form-close'
  | 'agent-toolkit'
  | 'agent-unsaved'
  | 'preview-sync'
  | 'preview-summary'
  | 'preview-close'

/** What the app shows right now. */
export interface TourScene {
  tab: 'skills' | 'mcps' | 'agent-builder' | 'other'
  skillForm: boolean
  /** Agent Builder shows the toolkit of the open agent. */
  toolkit: boolean
  /** Agent Builder holds changes that are lost when the user leaves the page. */
  unsavedAgent: boolean
  preview: boolean
}

export type TourStepId =
  | 'skills' | 'new-skill' | 'skill-name' | 'mcps' | 'agent-builder' | 'agent-toolkit' | 'preview' | 'review'

export interface TourStep {
  id: TourStepId
  target: TourMark
  /** Where to send the user when the target is not on screen. */
  fallback: TourMark
  sides: TourSide[]
  /** The target sits in one of the app's dialogs, so the dialog makes room for the popup. */
  inDialog?: boolean
  /** The app shows what this step needs. Actions only count from then on. */
  ready: (scene: TourScene) => boolean
  /** The user did what the step asks for. */
  done: (scene: TourScene) => boolean
  /** Skip the step when its result is already on screen. */
  skipIfDone?: boolean
}

const noDialog = (scene: TourScene): boolean => !scene.skillForm && !scene.preview

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'skills',
    target: 'nav-skills',
    fallback: 'nav-skills',
    sides: ['right', 'bottom'],
    ready: noDialog,
    done: (scene) => scene.tab === 'skills',
    skipIfDone: true
  },
  {
    id: 'new-skill',
    target: 'new-skill',
    fallback: 'nav-skills',
    sides: ['bottom', 'left', 'right'],
    ready: (scene) => scene.tab === 'skills' && noDialog(scene),
    done: (scene) => scene.skillForm,
    skipIfDone: true
  },
  {
    id: 'skill-name',
    target: 'skill-name',
    fallback: 'new-skill',
    sides: ['right', 'left', 'bottom', 'top'],
    inDialog: true,
    ready: (scene) => scene.skillForm,
    done: (scene) => !scene.skillForm
  },
  {
    id: 'mcps',
    target: 'nav-mcps',
    fallback: 'nav-mcps',
    sides: ['right', 'bottom'],
    ready: noDialog,
    done: (scene) => scene.tab === 'mcps',
    skipIfDone: true
  },
  {
    id: 'agent-builder',
    target: 'nav-agent-builder',
    fallback: 'nav-agent-builder',
    sides: ['right', 'bottom'],
    ready: noDialog,
    done: (scene) => scene.tab === 'agent-builder',
    skipIfDone: true
  },
  {
    id: 'agent-toolkit',
    target: 'agent-toolkit',
    fallback: 'nav-agent-builder',
    sides: ['bottom', 'right', 'left'],
    ready: (scene) => scene.tab === 'agent-builder' && noDialog(scene),
    done: (scene) => scene.toolkit,
    skipIfDone: true
  },
  {
    id: 'preview',
    target: 'preview-sync',
    fallback: 'preview-sync',
    sides: ['right', 'top'],
    ready: noDialog,
    done: (scene) => scene.preview,
    skipIfDone: true
  },
  {
    id: 'review',
    target: 'preview-summary',
    fallback: 'preview-sync',
    sides: ['right', 'left', 'bottom', 'top'],
    inDialog: true,
    ready: (scene) => scene.preview,
    done: (scene) => !scene.preview
  }
]

export interface TourProgress {
  /** Equals `TOUR_STEPS.length` once the tour is finished. */
  index: number
  /** The app has shown what the step needs, so actions count. */
  ready: boolean
  /** The result was already on screen when the user came back to this step. */
  alreadyDone: boolean
}

/** Moves to a step. Going forward passes over steps whose result is already on screen. */
export function goToStep(index: number, scene: TourScene, forward = true): TourProgress {
  let next = index
  while (forward && TOUR_STEPS[next]?.skipIfDone && TOUR_STEPS[next].done(scene)) next++
  // Checked here as well as while following the app, so an action in the very next moment counts.
  const ready = TOUR_STEPS[next]?.ready(scene) ?? false
  return { index: next, ready, alreadyDone: ready && TOUR_STEPS[next].done(scene) }
}

/** Compares the app with the current step, and moves on when the user did what it asks for. */
export function followApp(progress: TourProgress, scene: TourScene): TourProgress {
  const step = TOUR_STEPS[progress.index]
  if (!step) return progress
  const done = step.done(scene)
  if (!progress.ready) {
    return step.ready(scene) ? { ...progress, ready: true, alreadyDone: done } : progress
  }
  if (progress.alreadyDone) return done ? progress : { ...progress, alreadyDone: false }
  return done ? goToStep(progress.index + 1, scene) : progress
}

/**
 * The app's own control to press so the step's target appears, or null when nothing is in the way.
 * None of these change saved data: they switch pages and open or close a form or the preview.
 * It never leaves an unsaved agent. The popup then points at the way there instead.
 */
export function controlToReveal(id: TourStepId, scene: TourScene): TourMark | null {
  if (scene.skillForm && id !== 'skill-name') return 'skill-form-close'
  if (scene.preview && id !== 'review') return 'preview-close'
  if (id === 'new-skill' || id === 'skill-name') {
    if (scene.tab !== 'skills') return scene.unsavedAgent ? null : 'nav-skills'
    if (id === 'skill-name' && !scene.skillForm) return 'new-skill'
  }
  if (id === 'agent-toolkit' && scene.tab !== 'agent-builder') return 'nav-agent-builder'
  if (id === 'review' && !scene.preview) return 'preview-sync'
  return null
}

export type TourSide = 'right' | 'left' | 'bottom' | 'top'

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

export interface PopupPlacement {
  left: number
  top: number
  /** The side of the target the popup is on, or null when it is not attached to one. */
  side: TourSide | null
  /** Distance of the pointer from the popup's top (left/right) or left (top/bottom) edge. */
  pointer: number
}

const GAP = 14
const MARGIN = 10
const POINTER_INSET = 18

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, max))

/**
 * Puts the popup beside the target on the first preferred side with room. `keepClear` is a larger
 * area around the target, such as its dialog, that the popup should not cover either.
 */
export function placePopup(
  target: Box,
  popup: { width: number; height: number },
  viewport: { width: number; height: number },
  sides: readonly TourSide[],
  keepClear: Box = target
): PopupPlacement {
  const centerX = target.left + target.width / 2
  const centerY = target.top + target.height / 2
  const left = clamp(centerX - popup.width / 2, MARGIN, viewport.width - popup.width - MARGIN)
  const top = clamp(centerY - popup.height / 2, MARGIN, viewport.height - popup.height - MARGIN)
  const pointerX = clamp(centerX - left, POINTER_INSET, popup.width - POINTER_INSET)
  const pointerY = clamp(centerY - top, POINTER_INSET, popup.height - POINTER_INSET)

  for (const area of keepClear === target ? [target] : [keepClear, target]) {
    const positions: Record<TourSide, PopupPlacement> = {
      right: { side: 'right', left: area.left + area.width + GAP, top, pointer: pointerY },
      left: { side: 'left', left: area.left - popup.width - GAP, top, pointer: pointerY },
      bottom: { side: 'bottom', left, top: area.top + area.height + GAP, pointer: pointerX },
      top: { side: 'top', left, top: area.top - popup.height - GAP, pointer: pointerX }
    }
    for (const side of sides) {
      const place = positions[side]
      if (
        place.left >= MARGIN && place.left + popup.width <= viewport.width - MARGIN &&
        place.top >= MARGIN && place.top + popup.height <= viewport.height - MARGIN
      ) return place
    }
  }
  return {
    left: viewport.width - popup.width - MARGIN,
    top: centerY > viewport.height / 2 ? MARGIN : viewport.height - popup.height - MARGIN,
    side: null,
    pointer: 0
  }
}
