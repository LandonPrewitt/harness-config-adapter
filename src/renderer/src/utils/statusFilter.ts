export type EnabledStatusFilter = 'all' | 'enabled' | 'disabled'

export interface StatusFilterCounts {
  all: number
  enabled: number
  disabled: number
}

export function filterByEnabledStatus<T>(
  items: T[],
  filter: EnabledStatusFilter,
  isEnabled: (item: T) => boolean
): T[] {
  if (filter === 'all') return items
  if (filter === 'enabled') return items.filter(isEnabled)
  return items.filter((item) => !isEnabled(item))
}
