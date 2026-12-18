import { describe, expect, it } from 'vitest'
import { normalizeGitRepoWebUrl, redactGitRemoteCredentials, repositoryInputError, sameRepository } from '../../src/shared/gitUrl'

describe('redactGitRemoteCredentials', () => {
  it('removes user information while keeping the clone address', () => {
    expect(redactGitRemoteCredentials('git+https://user:token@example.org:8443/team/repo.git')).toBe(
      'git+https://example.org:8443/team/repo.git'
    )
    expect(redactGitRemoteCredentials('https://token@example.org/team/repo.git')).toBe(
      'https://example.org/team/repo.git'
    )
    expect(redactGitRemoteCredentials('ssh://git:token@example.org:2222/team/repo.git')).toBe(
      'ssh://example.org:2222/team/repo.git'
    )
  })

  it.each([
    'https://example.org/team/repo.git',
    'ssh://git@example.org:2222/team/repo.git',
    'git@example.org:team/repo.git',
    'file:///local/repo.git',
    'C:\\repos\\plugin'
  ])('keeps %s intact', (origin) => {
    expect(redactGitRemoteCredentials(origin)).toBe(origin)
  })
})

describe('normalizeGitRepoWebUrl', () => {
  it('normalizes https and http Git URLs and strips trailing .git', () => {
    expect(normalizeGitRepoWebUrl('https://github.com/owner/repo.git')).toBe(
      'https://github.com/owner/repo'
    )
    expect(normalizeGitRepoWebUrl('https://github.com/owner/repo')).toBe(
      'https://github.com/owner/repo'
    )
    expect(normalizeGitRepoWebUrl('http://git.example.com/team/project.git')).toBe(
      'http://git.example.com/team/project'
    )
  })

  it('normalizes SCP-style SSH Git URLs to https', () => {
    expect(normalizeGitRepoWebUrl('git@github.com:owner/repo.git')).toBe(
      'https://github.com/owner/repo'
    )
    expect(normalizeGitRepoWebUrl('git@gitlab.com:group/subgroup/repo.git')).toBe(
      'https://gitlab.com/group/subgroup/repo'
    )
  })

  it('normalizes ssh:// and git+https:// Git URLs', () => {
    expect(normalizeGitRepoWebUrl('ssh://git@github.com/owner/repo.git')).toBe(
      'https://github.com/owner/repo'
    )
    expect(normalizeGitRepoWebUrl('git+https://github.com/owner/repo.git')).toBe(
      'https://github.com/owner/repo'
    )
  })

  it('strips embedded credentials from URLs', () => {
    expect(normalizeGitRepoWebUrl('https://token@github.com/owner/private.git')).toBe(
      'https://github.com/owner/private'
    )
  })

  it('rejects unsafe protocols, local paths, and empty strings', () => {
    expect(normalizeGitRepoWebUrl('')).toBeNull()
    expect(normalizeGitRepoWebUrl('   ')).toBeNull()
    expect(normalizeGitRepoWebUrl('javascript:alert(1)')).toBeNull()
    expect(normalizeGitRepoWebUrl('file:///etc/passwd')).toBeNull()
    expect(normalizeGitRepoWebUrl('data:text/html,hello')).toBeNull()
    expect(normalizeGitRepoWebUrl('C:\\Users\\lando\\repo')).toBeNull()
    expect(normalizeGitRepoWebUrl('/local/path/to/repo')).toBeNull()
  })
})

describe('sameRepository', () => {
  it('matches one repository written in different forms', () => {
    expect(sameRepository('https://github.com/Owner/Repo.git', 'git@github.com:owner/repo')).toBe(true)
    expect(sameRepository('https://github.com/owner/repo/', 'http://github.com/owner/repo.git')).toBe(true)
    expect(sameRepository('C:\\repos\\config\\', 'C:/repos/config.git')).toBe(true)
  })

  it('distinguishes different or missing repositories', () => {
    expect(sameRepository('https://github.com/owner/repo', 'https://github.com/owner/other')).toBe(false)
    expect(sameRepository('', '')).toBe(false)
    expect(sameRepository('https://github.com/owner/repo', null)).toBe(false)
  })
})

describe('repositoryInputError', () => {
  it('requires a new, non-empty address', () => {
    expect(repositoryInputError('  ', 'https://github.com/a/b')).toMatch(/Enter/)
    expect(repositoryInputError('https://github.com/a/b.git', 'https://github.com/a/b')).toMatch(/already/)
    expect(repositoryInputError('https://github.com/a/c', 'https://github.com/a/b')).toBeNull()
  })
})
