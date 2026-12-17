import { describe, expect, it } from 'vitest'
import { normalizeGitRepoWebUrl } from '../../src/shared/gitUrl'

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
