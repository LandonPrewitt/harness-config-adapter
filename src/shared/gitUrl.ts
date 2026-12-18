/** Keeps the clone address while removing embedded credentials before display or copying. */
export function redactGitRemoteCredentials(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  const scheme = /^(git\+)?(?:https?:|[a-z][a-z\d+.-]*:\/\/)/i.exec(trimmed)
  if (!scheme) return trimmed

  const gitPrefix = scheme[1] ?? ''
  try {
    const url = new URL(trimmed.slice(gitPrefix.length))
    // A username alone is part of the SSH address; it isn't a password or HTTP token.
    if (!url.password && (url.protocol === 'ssh:' || !url.username)) return trimmed
    url.username = ''
    url.password = ''
    return gitPrefix + url.href
  } catch {
    return ''
  }
}

/**
 * Normalizes a Git remote URL (HTTPS, HTTP, git+https, or SSH) into a safe
 * browser-openable http(s) URL. Returns null if the input cannot be resolved
 * to a valid http: or https: URL.
 */
export function normalizeGitRepoWebUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  let candidate = trimmed

  // Handle git+https:// or git+http://
  if (/^git\+https?:\/\//i.test(candidate)) {
    candidate = candidate.slice(4)
  } else if (/^ssh:\/\//i.test(candidate)) {
    // Handle ssh://[user@]host[:port]/path
    try {
      const parsedSsh = new URL(candidate)
      if (!parsedSsh.hostname) return null
      const cleanPath = parsedSsh.pathname.replace(/\.git$/i, '')
      candidate = `https://${parsedSsh.hostname}${cleanPath}`
    } catch {
      return null
    }
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    // Handle SCP-like SSH syntax: git@github.com:owner/repo.git
    const scpMatch = candidate.match(/^(?:[a-zA-Z0-9._-]+@)([a-zA-Z0-9.-]+):(.+)$/)
    if (!scpMatch) return null
    const [, host, repoPath] = scpMatch
    const cleanPath = repoPath.replace(/^\/+/, '').replace(/\.git$/i, '')
    if (!cleanPath) return null
    candidate = `https://${host}/${cleanPath}`
  }

  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
    if (!parsed.hostname) {
      return null
    }
    // Strip trailing .git from pathname for cleaner web URLs
    if (/\.git$/i.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/\.git$/i, '')
    }
    // Strip embedded credentials if any
    parsed.username = ''
    parsed.password = ''
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Reduces a clone address or local repository path to a comparable form so the
 * same repository written as HTTPS, SSH, or with a trailing ".git" matches.
 */
export function repositoryKey(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
  const web = normalizeGitRepoWebUrl(trimmed)
  const key = web ? web.replace(/^https?:\/\//i, '') : trimmed.replace(/^file:\/\//i, '')
  return key.replace(/\/+$/, '').toLowerCase()
}

export function sameRepository(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a?.trim() && !!b?.trim() && repositoryKey(a) === repositoryKey(b)
}

/** Returns a message explaining why a new configuration repository address can't be used, or null. */
export function repositoryInputError(input: string, current?: string | null): string | null {
  if (!input.trim()) return 'Enter a Git clone address or a local repository path.'
  if (sameRepository(input, current)) return 'This repository is already connected.'
  return null
}
