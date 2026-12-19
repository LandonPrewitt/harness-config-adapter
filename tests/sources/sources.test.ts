import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkRepositoryUpdates,
  cloneRepository,
  deriveRepoSlug,
  discoverSkillsInRepo,
  fetchAndPullRepository,
  parseSkillFrontmatter,
  setRepoSkillEnabled
} from '../../src/main/sources/gitSources'
import { gitEnv, runGitCommand } from '../../src/main/sources/gitUpdate'
import {
  createLocalSkill,
  deleteCanonicalMcp,
  deleteCentralSkill,
  ensureCentralRoot,
  listCentralSkills,
  readCanonicalMcps,
  readSkillFile,
  saveCanonicalMcp,
  saveSkillFile
} from '../../src/main/sources/localAssets'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-sources-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('gitSources helpers', () => {
  it('derives clean slugs from HTTPS and SSH git URLs', () => {
    expect(deriveRepoSlug('https://github.com/anthropics/skills.git')).toBe('anthropics-skills')
    expect(deriveRepoSlug('git@github.com:OpenAI/codex-skills.git')).toBe('openai-codex-skills')
    expect(deriveRepoSlug('https://gitlab.com/org/team/my-repo/')).toBe('team-my-repo')
  })

  it('parses YAML frontmatter from SKILL.md', () => {
    const md = `---
name: code-reviewer
description: "Reviews PRs for security and clarity"
---

# Instructions
`
    expect(parseSkillFrontmatter(md, 'fallback')).toEqual({
      displayName: 'code-reviewer',
      description: 'Reviews PRs for security and clarity'
    })
  })

  it('discovers nested skills in a repo and toggles linking into central skills/', async () => {
    const root = await makeTempDir()
    await ensureCentralRoot(root)

    const repoDir = path.join(root, '.sources', 'sample-repo')
    const skillDir = path.join(repoDir, 'skills', 'pr-helper')
    await fs.mkdir(skillDir, { recursive: true })
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: PR Helper\ndescription: Helps write PRs\n---\n\nBody\n',
      'utf8'
    )

    const initial = await discoverSkillsInRepo(root, repoDir, 'sample-repo')
    expect(initial).toHaveLength(1)
    expect(initial[0]).toMatchObject({
      skillName: 'pr-helper',
      displayName: 'PR Helper',
      enabled: false
    })

    const afterEnable = await setRepoSkillEnabled(root, 'sample-repo', 'skills/pr-helper', 'pr-helper', true)
    expect(afterEnable[0].enabled).toBe(true)

    const centralSkills = await listCentralSkills(root)
    expect(centralSkills).toHaveLength(1)
    expect(centralSkills[0].origin).toBe('repo')
    expect(centralSkills[0].repoSlug).toBe('sample-repo')

    const afterDisable = await setRepoSkillEnabled(root, 'sample-repo', 'skills/pr-helper', 'pr-helper', false)
    expect(afterDisable[0].enabled).toBe(false)
    expect(await listCentralSkills(root)).toHaveLength(0)
  })

  it('checks and pulls updates on a depth-1 shallow clone even after multiple upstream commits', async () => {
    const tmp = await makeTempDir()
    const bareDir = path.join(tmp, 'remote.git')
    const workDir = path.join(tmp, 'work')
    const centralRoot = path.join(tmp, 'central')
    await ensureCentralRoot(centralRoot)

    await runGitCommand(['init', '--bare', bareDir])
    await runGitCommand(['clone', bareDir, workDir])
    await runGitCommand(['config', 'user.email', 'test@example.com'], workDir)
    await runGitCommand(['config', 'user.name', 'Test User'], workDir)

    const skillFile = path.join(workDir, 'skills', 'demo', 'SKILL.md')
    await fs.mkdir(path.dirname(skillFile), { recursive: true })
    await fs.writeFile(skillFile, '---\nname: demo\ndescription: v1\n---\n\nBody v1\n', 'utf8')
    await runGitCommand(['add', '.'], workDir)
    await runGitCommand(['commit', '-m', 'initial'], workDir)
    await runGitCommand(['push', '-u', 'origin', 'HEAD'], workDir)

    // Use file:// URL so git creates a genuine --depth 1 shallow clone
    const fileUrl = `file:///${bareDir.replace(/\\/g, '/')}`
    const cloned = await cloneRepository(centralRoot, fileUrl, 'demo-repo')
    expect(cloned.skills[0].description).toBe('v1')

    // Push 3 more commits so a depth-1 fetch has no shared ancestor with the old shallow commit
    for (const version of ['v2', 'v3', 'v4']) {
      await fs.writeFile(
        skillFile,
        `---\nname: demo\ndescription: ${version}\n---\n\nBody ${version}\n`,
        'utf8'
      )
      await runGitCommand(['add', '.'], workDir)
      await runGitCommand(['commit', '-m', `update ${version}`], workDir)
    }
    await runGitCommand(['push', 'origin', 'HEAD'], workDir)

    const check = await checkRepositoryUpdates(centralRoot, 'demo-repo')
    expect(check.hasUpdates).toBe(true)

    const pull = await fetchAndPullRepository(centralRoot, 'demo-repo')
    expect(pull.updated).toBe(true)
    expect(pull.currentSha).toBe(check.remoteSha)
    expect(pull.skills[0].description).toBe('v4')

    const checkAfter = await checkRepositoryUpdates(centralRoot, 'demo-repo')
    expect(checkAfter.hasUpdates).toBe(false)
  })
})

describe('localAssets store', () => {
  it('creates, lists, and deletes local skills', async () => {
    const root = await makeTempDir()
    await ensureCentralRoot(root)

    const created = await createLocalSkill(root, {
      name: 'My Review Skill',
      description: 'Checks diffs carefully',
      instructions: '# Steps\n1. Check tests'
    })

    expect(created.id).toBe('my-review-skill')
    const listed = await listCentralSkills(root)
    expect(listed).toHaveLength(1)
    expect(listed[0].origin).toBe('local')

    await deleteCentralSkill(root, created.id)
    expect(await listCentralSkills(root)).toHaveLength(0)
  })

  it('saves, reads, and deletes canonical MCP servers', async () => {
    const root = await makeTempDir()
    await ensureCentralRoot(root)

    await saveCanonicalMcp(root, {
      id: 'github',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      env: { GITHUB_TOKEN: 'test' },
      enabled: true
    })

    const servers = await readCanonicalMcps(root)
    expect(servers).toHaveLength(1)
    expect(servers[0].id).toBe('github')
    expect(servers[0].command).toBe('npx')

    const afterDelete = await deleteCanonicalMcp(root, 'github')
    expect(afterDelete).toHaveLength(0)
  })

  it('parses multi-line YAML descriptions including folded scalars and newline-started values', () => {
    const folded = parseSkillFrontmatter(
      '---\nname: youtube-brief\ndescription: >-\n  Acquire a YouTube video title\n  and produce a concise brief.\n---\n# Body',
      'youtube-brief'
    )
    expect(folded.displayName).toBe('youtube-brief')
    expect(folded.description).toBe('Acquire a YouTube video title and produce a concise brief.')

    const newlineStarted = parseSkillFrontmatter(
      '---\nname: multi-line\ndescription:\n  Starts on the next line\n  and continues here.\n---\n',
      'multi-line'
    )
    expect(newlineStarted.description).toBe('Starts on the next line and continues here.')
  })

  it('lists supporting skill files and reads/saves them while blocking path traversal', async () => {
    const root = await makeTempDir()
    await ensureCentralRoot(root)

    const created = await createLocalSkill(root, {
      name: 'feature-workflow',
      description: 'Workflow with config',
      instructions: '# Workflow'
    })

    await fs.writeFile(path.join(created.skillPath, 'config.yaml'), 'mode: strict\n', 'utf8')
    await fs.mkdir(path.join(created.skillPath, 'scripts'), { recursive: true })
    await fs.writeFile(path.join(created.skillPath, 'scripts', 'run.py'), 'print("ok")\n', 'utf8')

    const listed = await listCentralSkills(root)
    const summaries = await listCentralSkills(root, false)
    expect(summaries).toEqual(listed.map(skill => ({ ...skill, files: undefined })))
    expect(listed[0].files?.map((f) => f.relativePath)).toEqual([
      'SKILL.md',
      'config.yaml',
      'scripts/run.py'
    ])

    expect(await readSkillFile(root, created.id, 'config.yaml')).toBe('mode: strict\n')
    await saveSkillFile(root, created.id, 'config.yaml', 'mode: relaxed\n')
    expect(await readSkillFile(root, created.id, 'config.yaml')).toBe('mode: relaxed\n')

    await expect(readSkillFile(root, created.id, '../mcps.json')).rejects.toThrow(
      /outside skill directory/i
    )
  })
})

describe('gitEnv', () => {
  it('returns input env untouched on win32', () => {
    const input: NodeJS.ProcessEnv = { PATH: 'C:\\Windows\\System32', CUSTOM: '1' }
    expect(gitEnv(input, 'win32')).toBe(input)
  })

  it('appends missing macOS git paths on darwin without duplicating existing entries', () => {
    const input: NodeJS.ProcessEnv = { PATH: '/custom/bin:/usr/bin', HOME: '/Users/test' }
    const result = gitEnv(input, 'darwin')
    expect(result).toEqual({
      PATH: '/custom/bin:/usr/bin:/opt/homebrew/bin:/usr/local/bin:/bin',
      HOME: '/Users/test'
    })
    expect(input.PATH).toBe('/custom/bin:/usr/bin')
  })
})
