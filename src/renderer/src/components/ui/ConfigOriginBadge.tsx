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
      {isGitOrigin && (
        <svg
          width="10"
          height="10"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="shrink-0"
          aria-hidden="true"
        >
          <circle cx="4" cy="3" r="2" />
          <circle cx="12" cy="5" r="2" />
          <path d="M4 5v9M12 7c0 3.5-3 5.5-8 5.5" />
        </svg>
      )}
      {!enabled ? 'disabled' : isGitOrigin ? (compact ? repoSlug : `repo: ${repoSlug}`) : 'local'}
    </span>
  )
}
