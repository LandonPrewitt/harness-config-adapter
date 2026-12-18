import { GitBranch } from 'lucide-react'

interface ConfigOriginBadgeProps {
  asset: { enabled: boolean; origin: 'local' | 'repo'; repoSlug?: string }
  compact?: boolean
}

export function ConfigOriginBadge({ asset, compact }: ConfigOriginBadgeProps) {
  const { enabled, origin, repoSlug } = asset
  const isGitOrigin = enabled && origin === 'repo'
  return (
    <span
      className={`text-[10px] font-medium py-0.5 rounded-full shrink-0 ${compact ? 'px-1.5' : 'px-2'} ${
        !enabled
          ? 'bg-slate-800 text-slate-400'
          : isGitOrigin
            ? 'inline-flex items-center gap-1 bg-sky-500/15 text-sky-300 border border-sky-500/25'
            : 'bg-slate-800 text-slate-300'
      }`}
    >
      {isGitOrigin && <GitBranch size={10} className="shrink-0" aria-hidden="true" />}
      {!enabled ? 'disabled' : isGitOrigin ? (compact ? repoSlug : `repo: ${repoSlug}`) : 'local'}
    </span>
  )
}
