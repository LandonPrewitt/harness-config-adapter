import type { HarnessStatus } from '@shared/ipc'

export function setupHarnesses(
  harnesses: HarnessStatus[],
  pending: ReadonlyMap<string, boolean>
) {
  const rows = harnesses
    .filter((h) => h.detected)
    .map((h) => ({ ...h, enabled: pending.get(h.id) ?? h.enabled }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  const heading = rows.length
    ? `${rows.length} Harness${rows.length === 1 ? '' : 'es'} Detected`
    : 'No Harnesses Detected'
  return { heading, rows }
}
