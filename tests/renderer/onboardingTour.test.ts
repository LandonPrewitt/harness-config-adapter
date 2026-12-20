import { describe, expect, it } from 'vitest'
import {
  controlToReveal,
  followApp,
  goToStep,
  placePopup,
  TOUR_STEPS,
  type Box,
  type TourScene
} from '../../src/renderer/src/utils/onboardingTour'

const overview: TourScene = { tab: 'other', skillForm: false, toolkit: false, unsavedAgent: false, preview: false }
const skills: TourScene = { ...overview, tab: 'skills' }
const form: TourScene = { ...skills, skillForm: true }
const mcps: TourScene = { ...overview, tab: 'mcps' }
const builder: TourScene = { ...overview, tab: 'agent-builder' }
const toolkit: TourScene = { ...builder, toolkit: true }
const preview: TourScene = { ...toolkit, preview: true }
const at = (index: number): string | undefined => TOUR_STEPS[index]?.id

describe('tour progress', () => {
  it('moves on as the user does what each step asks for', () => {
    let progress = goToStep(0, overview)
    const seen = [at(progress.index)]
    for (const scene of [skills, form, skills, mcps, builder, toolkit, preview, toolkit]) {
      progress = followApp(followApp(progress, scene), scene)
      seen.push(at(progress.index))
    }
    expect(seen).toEqual([
      'skills', 'new-skill', 'skill-name', 'mcps', 'agent-builder', 'agent-toolkit', 'preview', 'review', undefined
    ])
  })

  it('counts an action that follows a step immediately', () => {
    expect(at(followApp(goToStep(0, skills), form).index)).toBe('skill-name')
  })

  it('skips steps whose result is already on screen, but only going forward', () => {
    expect(at(goToStep(0, skills).index)).toBe('new-skill')
    expect(at(goToStep(0, form).index)).toBe('skill-name')
    expect(at(goToStep(3, mcps).index)).toBe('agent-builder')
    expect(at(goToStep(4, builder).index)).toBe('agent-toolkit')
    expect(at(goToStep(4, toolkit).index)).toBe('preview')

    const back = goToStep(0, skills, false)
    expect(back).toEqual({ index: 0, ready: true, alreadyDone: true })
    expect(followApp(back, skills)).toBe(back)
    // Leaving and opening Skills again is a new action.
    expect(at(followApp(followApp(back, overview), skills).index)).toBe('new-skill')
  })

  it('waits for the form or preview to open before treating it as closed', () => {
    const naming = goToStep(2, skills)
    expect(naming.ready).toBe(false)
    expect(followApp(naming, skills)).toBe(naming)
    expect(at(followApp(followApp(naming, form), skills).index)).toBe('mcps')

    // Going back to the Preview & Sync step closes the preview first.
    const closing = goToStep(6, preview, false)
    expect(followApp(closing, preview)).toBe(closing)
    expect(at(followApp(followApp(closing, mcps), preview).index)).toBe('review')
  })

  it('opens what a step needs and closes what is in its way', () => {
    expect(controlToReveal('skills', overview)).toBeNull()
    expect(controlToReveal('new-skill', mcps)).toBe('nav-skills')
    expect(controlToReveal('skill-name', mcps)).toBe('nav-skills')
    expect(controlToReveal('skill-name', skills)).toBe('new-skill')
    expect(controlToReveal('skill-name', form)).toBeNull()
    expect(controlToReveal('mcps', form)).toBe('skill-form-close')
    expect(controlToReveal('agent-builder', mcps)).toBeNull()
    expect(controlToReveal('agent-toolkit', mcps)).toBe('nav-agent-builder')
    expect(controlToReveal('agent-toolkit', builder)).toBeNull()
    expect(controlToReveal('agent-toolkit', preview)).toBe('preview-close')
    expect(controlToReveal('review', mcps)).toBe('preview-sync')
    expect(controlToReveal('preview', preview)).toBe('preview-close')
  })

  it('never leaves an unsaved agent', () => {
    for (const { id } of TOUR_STEPS) {
      const mark = controlToReveal(id, { ...toolkit, unsavedAgent: true })
      expect([null, 'preview-sync']).toContain(mark)
    }
  })
})

describe('popup placement', () => {
  const popup = { width: 288, height: 180 }
  const minimum = { width: 944, height: 601 }
  const overlaps = (a: Box, b: Box): boolean =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

  it('sits beside the target and points at its middle', () => {
    const target = { left: 16, top: 300, width: 207, height: 34 }
    const place = placePopup(target, popup, minimum, ['right'])
    expect(place).toMatchObject({ side: 'right', left: 16 + 207 + 14 })
    expect(place.top + place.pointer).toBe(317)
  })

  it('stays on screen and off the target near every edge', () => {
    for (const left of [0, 400, 900]) {
      for (const top of [0, 280, 565]) {
        const target = { left, top, width: 40, height: 34 }
        const place = placePopup(target, popup, minimum, ['right', 'left', 'bottom', 'top'])
        const box = { ...popup, left: place.left, top: place.top }
        expect(place.side).not.toBeNull()
        expect(overlaps(box, target)).toBe(false)
        expect(box.left).toBeGreaterThanOrEqual(0)
        expect(box.top).toBeGreaterThanOrEqual(0)
        expect(box.left + box.width).toBeLessThanOrEqual(minimum.width)
        expect(box.top + box.height).toBeLessThanOrEqual(minimum.height)
      }
    }
  })

  it('keeps clear of the dialog around the target while there is room', () => {
    const target = { left: 40, top: 200, width: 400, height: 34 }
    const dialog = { left: 20, top: 60, width: 440, height: 480 }
    expect(placePopup(target, popup, minimum, ['right'], dialog)).toMatchObject({ side: 'right', left: 474 })
    const wide = { left: 20, top: 60, width: 900, height: 480 }
    expect(placePopup(target, popup, minimum, ['right'], wide)).toMatchObject({ side: 'right', left: 454 })
  })

  it('uses a free corner when no side has room', () => {
    const target = { left: 0, top: 0, width: 944, height: 300 }
    const place = placePopup(target, popup, minimum, ['right', 'left'])
    expect(place.side).toBeNull()
    expect(overlaps({ ...popup, left: place.left, top: place.top }, target)).toBe(false)
  })
})
