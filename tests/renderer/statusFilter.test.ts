import { describe, expect, it } from 'vitest'
import { filterByEnabledStatus } from '../../src/renderer/src/utils/statusFilter'

interface SampleItem {
  id: string
  enabled: boolean
}

const SAMPLE_ITEMS: SampleItem[] = [
  { id: 'alpha', enabled: true },
  { id: 'beta', enabled: false },
  { id: 'gamma', enabled: true },
  { id: 'delta', enabled: false }
]

describe('filterByEnabledStatus', () => {
  it('returns all items when filter is "all"', () => {
    const result = filterByEnabledStatus(SAMPLE_ITEMS, 'all', (item) => item.enabled)
    expect(result.map((item) => item.id)).toEqual(['alpha', 'beta', 'gamma', 'delta'])
  })

  it('returns only enabled items when filter is "enabled"', () => {
    const result = filterByEnabledStatus(SAMPLE_ITEMS, 'enabled', (item) => item.enabled)
    expect(result.map((item) => item.id)).toEqual(['alpha', 'gamma'])
  })

  it('returns only disabled items when filter is "disabled"', () => {
    const result = filterByEnabledStatus(SAMPLE_ITEMS, 'disabled', (item) => item.enabled)
    expect(result.map((item) => item.id)).toEqual(['beta', 'delta'])
  })

  it('returns an empty list when no items match the selected status', () => {
    const allEnabled: SampleItem[] = [
      { id: 'one', enabled: true },
      { id: 'two', enabled: true }
    ]
    expect(filterByEnabledStatus(allEnabled, 'disabled', (item) => item.enabled)).toEqual([])
    expect(filterByEnabledStatus([], 'enabled', (item: SampleItem) => item.enabled)).toEqual([])
  })
})
