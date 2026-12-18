import type { HarnessCompatibilityNote } from '@shared/ipc'

export function CompatibilityNotes({ notes }: { notes: HarnessCompatibilityNote[] }) {
  if (!notes.length) return null
  return (
    <ul className="space-y-1 text-[11px] text-amber-300">
      {notes.map(({ harnessId, harnessName, reason }) => (
        <li key={harnessId}><span className="font-medium">{harnessName}:</span> {reason}</li>
      ))}
    </ul>
  )
}
