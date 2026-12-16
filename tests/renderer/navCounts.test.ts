import { describe, expect, it } from 'vitest'
import {
  computeSidebarNavCounts,
  formatNavFraction,
  type SidebarNavCountSource
} from '../../src/renderer/src/utils/navCounts'

function makeScanSource(overrides: Partial<SidebarNavCountSource> = {}): SidebarNavCountSource {
  return {
    harnesses: [],
    skills: [],
    disabledSkills: [],
    instructions: [],
    agents: [],
    mcps: [],
    plugins: [],
    disabledPlugins: [],
    ...overrides
  }
}

describe('computeSidebarNavCounts', () => {
  it('computes enabled/total counts for all six sidebar sections', () => {
    const counts = computeSidebarNavCounts(
      makeScanSource({
        harnesses: [
          { enabled: true },
          { enabled: true },
          { enabled: false }
        ] as SidebarNavCountSource['harnesses'],
        skills: [{ id: 's1' }, { id: 's2' }] as SidebarNavCountSource['skills'],
        disabledSkills: [{ id: 's3' }] as SidebarNavCountSource['disabledSkills'],
        instructions: [
          { enabled: true },
          { enabled: false },
          { enabled: true }
        ] as SidebarNavCountSource['instructions'],
        agents: [{ enabled: false }, { enabled: true }] as SidebarNavCountSource['agents'],
        mcps: [
          { enabled: true },
          { enabled: false },
          { enabled: false }
        ] as SidebarNavCountSource['mcps'],
        plugins: [{ id: 'p1' }] as SidebarNavCountSource['plugins'],
        disabledPlugins: [{ id: 'p2' }, { id: 'p3' }] as SidebarNavCountSource['disabledPlugins']
      })
    )

    expect(counts).toEqual({
      harnesses: { enabled: 2, total: 3 },
      skills: { enabled: 2, total: 3 },
      instructions: { enabled: 2, total: 3 },
      agents: { enabled: 1, total: 2 },
      mcps: { enabled: 1, total: 3 },
      plugins: { enabled: 1, total: 3 }
    })
  })

  it('handles empty arrays and omitted optional scan fields as 0/0', () => {
    const counts = computeSidebarNavCounts({
      harnesses: [],
      skills: [],
      mcps: []
    })

    expect(counts).toEqual({
      harnesses: { enabled: 0, total: 0 },
      skills: { enabled: 0, total: 0 },
      instructions: { enabled: 0, total: 0 },
      agents: { enabled: 0, total: 0 },
      mcps: { enabled: 0, total: 0 },
      plugins: { enabled: 0, total: 0 }
    })
  })
})

describe('formatNavFraction', () => {
  it('formats enabled and total as enabled/total', () => {
    expect(formatNavFraction({ enabled: 6, total: 22 })).toBe('6/22')
    expect(formatNavFraction({ enabled: 0, total: 0 })).toBe('0/0')
  })
})
