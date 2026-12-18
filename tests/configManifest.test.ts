import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  cloneConfigRepo,
  getConfigRepoStatus,
  GITIGNORE_BEGIN_MARKER,
  GITIGNORE_END_MARKER,
  pullConfigRepo,
  readConfigManifest,
  restoreFromManifest,
  syncConfigManifest,
  type ConfigSourcesManifest
} from '../src/main/sources/configManifest'
import {
  cloneRepository,
  fetchAndPullRepository,
  removeRepository,
  setRepoSkillEnabled
} from '../src/main/sources/gitSources'
import { runGitCommand } from '../src/main/sources/gitUpdate'
import {
  ensureCentralRoot,
  listCentralSkills,
  listDisabledSkills,
  setSkillEnabled
} from '../src/main/sources/localAssets'
import {
  clonePluginRepo,
  listCentralPlugins,
  listDisabledPlugins,
  setCentralPluginEnabled,
  setRepoPluginEnabled
} from '../src/main/sources/pluginsStore'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-manifest-test-'))
  tempDirs.push(dir)
  return dir
}

function toFileUrl(dirPath: string): string {
  const normalized = dirPath.replace(/\\/g, '/')
  return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`
}

async function initBareAndWorkRepo(
  baseDir: string,
  name: string
): Promise<{ bareDir: string; workDir: string; fileUrl: string }> {
  const bareDir = path.join(baseDir, `${name}.git`)
  const workDir = path.join(baseDir, `${name}-work`)
  await runGitCommand(['init', '--bare', bareDir])
  await runGitCommand(['clone', bareDir, workDir])
  await runGitCommand(['config', 'user.email', 'test@example.com'], workDir)
  await runGitCommand(['config', 'user.name', 'Test User'], workDir)
  return { bareDir, workDir, fileUrl: toFileUrl(bareDir) }
}

async function commitAndPush(workDir: string, message: string): Promise<string> {
  await runGitCommand(['add', '.'], workDir)
  await runGitCommand(['commit', '-m', message], workDir)
  await runGitCommand(['push', '-u', 'origin', 'HEAD'], workDir)
  return runGitCommand(['rev-parse', 'HEAD'], workDir)
}

async function createSkillRemote(baseDir: string, name: string, skillNames: string[]) {
  const repo = await initBareAndWorkRepo(baseDir, name)
  for (const skillName of skillNames) {
    const skillFile = path.join(repo.workDir, 'skills', skillName, 'SKILL.md')
    await fs.mkdir(path.dirname(skillFile), { recursive: true })
    await fs.writeFile(
      skillFile,
      `---\nname: ${skillName}\ndescription: Skill ${skillName} v1\n---\n\n# ${skillName} v1\n`,
      'utf8'
    )
  }
  const firstSha = await commitAndPush(repo.workDir, 'initial skills')
  return { ...repo, firstSha }
}

async function createPluginRemote(baseDir: string, name: string, pluginNames: string[]) {
  const repo = await initBareAndWorkRepo(baseDir, name)
  for (const pluginName of pluginNames) {
    const manifestPath = path.join(
      repo.workDir,
      'plugins',
      pluginName,
      '.claude-plugin',
      'plugin.json'
    )
    await fs.mkdir(path.dirname(manifestPath), { recursive: true })
    await fs.writeFile(
      manifestPath,
      JSON.stringify({ name: pluginName, description: `Plugin ${pluginName}`, version: '1.0.0' }, null, 2),
      'utf8'
    )
  }
  const firstSha = await commitAndPush(repo.workDir, 'initial plugins')
  return { ...repo, firstSha }
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
  }
})

describe('configManifest', () => {
  it('returns null from readConfigManifest when missing or invalid', async () => {
    const root = await makeTempDir()
    expect(await readConfigManifest(root)).toBeNull()

    await fs.writeFile(path.join(root, 'sources.json'), '{not valid json', 'utf8')
    expect(await readConfigManifest(root)).toBeNull()

    await fs.writeFile(path.join(root, 'sources.json'), JSON.stringify({ version: 2 }), 'utf8')
    expect(await readConfigManifest(root)).toBeNull()
  })

  it(
    'generates deterministic sources.json and managed .gitignore while preserving user lines',
    async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, 'central')
    await ensureCentralRoot(centralRoot)

    // Pre-populate .gitignore with user content above and below an existing managed block
    const gitignorePath = path.join(centralRoot, '.gitignore')
    await fs.writeFile(
      gitignorePath,
      [
        '# My personal ignores',
        '.DS_Store',
        '',
        GITIGNORE_BEGIN_MARKER,
        'stale-entry/',
        GITIGNORE_END_MARKER,
        '',
        '# Keep secrets out',
        '*.secret'
      ].join('\n') + '\n',
      'utf8'
    )

    const skillRemote = await createSkillRemote(tmp, 'skills-remote', ['zeta-skill', 'alpha-skill'])
    const pluginRemote = await createPluginRemote(tmp, 'plugins-remote', ['beta-plug', 'alpha-plug'])

    await cloneRepository(centralRoot, skillRemote.fileUrl, 'skills-repo')
    await setRepoSkillEnabled(centralRoot, 'skills-repo', 'skills/zeta-skill', 'zeta-skill', true)
    await setRepoSkillEnabled(centralRoot, 'skills-repo', 'skills/alpha-skill', 'alpha-skill', true)
    // Disable alpha-skill in central so its link lives under .disabled/skills/
    await setSkillEnabled(centralRoot, 'alpha-skill', false)

    await clonePluginRepo(centralRoot, pluginRemote.fileUrl, 'plugins-repo')
    await setRepoPluginEnabled(centralRoot, 'plugins-repo', 'plugins/beta-plug', 'beta-plug', true)
    await setRepoPluginEnabled(centralRoot, 'plugins-repo', 'plugins/alpha-plug', 'alpha-plug', true)
    // Disable alpha-plug in central so its link lives under .disabled/plugins/
    await setCentralPluginEnabled(centralRoot, 'alpha-plug', false)

    const manifest = await readConfigManifest(centralRoot)
    expect(manifest).not.toBeNull()
    expect(manifest).toEqual({
      version: 1,
      skillRepos: [
        {
          slug: 'skills-repo',
          url: skillRemote.fileUrl,
          enabledSkills: [
            { skillName: 'alpha-skill', relativePath: 'skills/alpha-skill', disabled: true },
            { skillName: 'zeta-skill', relativePath: 'skills/zeta-skill' }
          ]
        }
      ],
      pluginRepos: [
        {
          slug: 'plugins-repo',
          url: pluginRemote.fileUrl,
          enabledPlugins: [
            { pluginName: 'alpha-plug', relativePath: 'plugins/alpha-plug', disabled: true },
            { pluginName: 'beta-plug', relativePath: 'plugins/beta-plug' }
          ]
        }
      ]
    })

    // Pulling newer upstream commits into a cloned repo must not cause sources.json churn
    const beforePullRaw = await fs.readFile(path.join(centralRoot, 'sources.json'), 'utf8')
    await fs.writeFile(
      path.join(skillRemote.workDir, 'skills', 'zeta-skill', 'SKILL.md'),
      '---\nname: zeta-skill\ndescription: Skill zeta-skill v2\n---\n\n# zeta-skill v2\n',
      'utf8'
    )
    await commitAndPush(skillRemote.workDir, 'update zeta-skill')
    const pulled = await fetchAndPullRepository(centralRoot, 'skills-repo')
    expect(pulled.updated).toBe(true)
    await syncConfigManifest(centralRoot)
    expect(await fs.readFile(path.join(centralRoot, 'sources.json'), 'utf8')).toBe(beforePullRaw)

    const gitignore = await fs.readFile(gitignorePath, 'utf8')
    const gitignoreLines = gitignore.split('\n')
    expect(gitignore).toContain('# My personal ignores\n.DS_Store')
    expect(gitignore).toContain('# Keep secrets out\n*.secret')
    expect(gitignore).not.toContain('stale-entry/')
    expect(gitignoreLines).toContain('.backups/')
    expect(gitignoreLines).toContain('.adapter-state.json')
    expect(gitignoreLines).toContain('.sources/')
    expect(gitignoreLines).toContain('.plugin-sources/')
    expect(gitignoreLines).toContain('skills/alpha-skill')
    expect(gitignoreLines).toContain('.disabled/skills/alpha-skill')
    expect(gitignoreLines).toContain('skills/zeta-skill')
    expect(gitignoreLines).toContain('.disabled/skills/zeta-skill')
    expect(gitignoreLines).toContain('plugins/alpha-plug')
    expect(gitignoreLines).toContain('.disabled/plugins/alpha-plug')
    expect(gitignoreLines).toContain('plugins/beta-plug')
    expect(gitignoreLines).toContain('.disabled/plugins/beta-plug')
    expect(gitignoreLines).not.toContain('skills/alpha-skill/')
    expect(gitignoreLines).not.toContain('plugins/alpha-plug/')

    // Removing skill repo updates sources.json and removes its links from .gitignore
    await removeRepository(centralRoot, 'skills-repo')
    const afterRemove = await readConfigManifest(centralRoot)
    expect(afterRemove?.skillRepos).toEqual([])
    const gitignoreAfter = await fs.readFile(gitignorePath, 'utf8')
    expect(gitignoreAfter).not.toContain('skills/alpha-skill')
    expect(gitignoreAfter).toContain('# Keep secrets out\n*.secret')
  }, 20_000)

  it('detects missing repos and missing links via getConfigRepoStatus', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, 'central')
    await ensureCentralRoot(centralRoot)

    const skillRemote = await createSkillRemote(tmp, 'status-skills', ['my-skill'])
    const pluginRemote = await createPluginRemote(tmp, 'status-plugins', ['my-plugin'])

    const manifest: ConfigSourcesManifest = {
      version: 1,
      skillRepos: [
        {
          slug: 'status-skills',
          url: skillRemote.fileUrl,
          commitSha: skillRemote.firstSha,
          enabledSkills: [{ skillName: 'my-skill', relativePath: 'skills/my-skill' }]
        }
      ],
      pluginRepos: [
        {
          slug: 'status-plugins',
          url: pluginRemote.fileUrl,
          commitSha: pluginRemote.firstSha,
          enabledPlugins: [{ pluginName: 'my-plugin', relativePath: 'plugins/my-plugin' }]
        }
      ]
    }
    await fs.writeFile(
      path.join(centralRoot, 'sources.json'),
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8'
    )

    const initialStatus = await getConfigRepoStatus(centralRoot)
    expect(initialStatus.isGitRepo).toBe(false)
    expect(initialStatus.hasManifest).toBe(true)
    expect(initialStatus.totalSkillRepos).toBe(1)
    expect(initialStatus.totalPluginRepos).toBe(1)
    expect(initialStatus.missingSkillRepos).toHaveLength(1)
    expect(initialStatus.missingPluginRepos).toHaveLength(1)
    expect(initialStatus.missingSkillLinks).toHaveLength(1)
    expect(initialStatus.missingPluginLinks).toHaveLength(1)
    expect(initialStatus.needsRestore).toBe(true)

    await restoreFromManifest(centralRoot)
    const afterRestore = await getConfigRepoStatus(centralRoot)
    expect(afterRestore.missingSkillRepos).toEqual([])
    expect(afterRestore.missingPluginRepos).toEqual([])
    expect(afterRestore.missingSkillLinks).toEqual([])
    expect(afterRestore.missingPluginLinks).toEqual([])
    expect(afterRestore.needsRestore).toBe(false)

    // Unlink just the skill symlink (repo still present) -> detects missing link only
    await fs.unlink(path.join(centralRoot, 'skills', 'my-skill'))
    const missingLinkOnly = await getConfigRepoStatus(centralRoot)
    expect(missingLinkOnly.missingSkillRepos).toEqual([])
    expect(missingLinkOnly.missingSkillLinks).toEqual([
      { slug: 'status-skills', skillName: 'my-skill', relativePath: 'skills/my-skill' }
    ])
    expect(missingLinkOnly.needsRestore).toBe(true)
  }, 20_000)

  it('restores missing skill & plugin repos, checks out pinned commits, recreates links, and collects errors without clobbering sources.json', async () => {
    const tmp = await makeTempDir()
    const centralRoot = path.join(tmp, 'central')
    await ensureCentralRoot(centralRoot)

    const skillRemote = await createSkillRemote(tmp, 'pinned-skills', ['pinned-skill', 'disabled-skill'])
    // Push a second commit to advance HEAD past firstSha
    await fs.writeFile(
      path.join(skillRemote.workDir, 'skills', 'pinned-skill', 'SKILL.md'),
      '---\nname: pinned-skill\ndescription: Skill pinned-skill v2\n---\n\n# pinned-skill v2\n',
      'utf8'
    )
    const secondSha = await commitAndPush(skillRemote.workDir, 'bump to v2')
    expect(secondSha).not.toBe(skillRemote.firstSha)

    const pluginRemote = await createPluginRemote(tmp, 'restore-plugins', ['active-p', 'disabled-p'])

    const manifest: ConfigSourcesManifest = {
      version: 1,
      skillRepos: [
        {
          slug: 'pinned-skills',
          url: skillRemote.fileUrl,
          commitSha: skillRemote.firstSha,
          enabledSkills: [
            { skillName: 'pinned-skill', relativePath: 'skills/pinned-skill' },
            { skillName: 'disabled-skill', relativePath: 'skills/disabled-skill', disabled: true }
          ]
        },
        {
          slug: 'broken-repo',
          url: toFileUrl(path.join(tmp, 'does-not-exist.git')),
          enabledSkills: [{ skillName: 'ghost', relativePath: 'skills/ghost' }]
        }
      ],
      pluginRepos: [
        {
          slug: 'restore-plugins',
          url: pluginRemote.fileUrl,
          commitSha: pluginRemote.firstSha,
          enabledPlugins: [
            { pluginName: 'active-p', relativePath: 'plugins/active-p' },
            { pluginName: 'disabled-p', relativePath: 'plugins/disabled-p', disabled: true }
          ]
        }
      ]
    }

    const originalManifestRaw = JSON.stringify(manifest, null, 2) + '\n'
    await fs.writeFile(path.join(centralRoot, 'sources.json'), originalManifestRaw, 'utf8')

    const result = await restoreFromManifest(centralRoot)
    expect(result.clonedSkillRepos).toEqual(['pinned-skills'])
    expect(result.clonedPluginRepos).toEqual(['restore-plugins'])
    expect(result.restoredSkillLinks).toEqual(['pinned-skill', 'disabled-skill'])
    expect(result.restoredPluginLinks).toEqual(['active-p', 'disabled-p'])
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0].target).toBe('broken-repo')

    // Verify pinned commit was checked out (v1, not v2)
    const checkedOutSha = await runGitCommand(
      ['rev-parse', 'HEAD'],
      path.join(centralRoot, '.sources', 'pinned-skills')
    )
    expect(checkedOutSha).toBe(skillRemote.firstSha)

    const skills = await listCentralSkills(centralRoot)
    expect(skills.map((s) => ({ id: s.id, description: s.description }))).toEqual([
      { id: 'pinned-skill', description: 'Skill pinned-skill v1' }
    ])

    const disabledSkills = await listDisabledSkills(centralRoot)
    expect(disabledSkills.map((s) => ({ id: s.id, origin: s.origin, repoSlug: s.repoSlug }))).toEqual([
      { id: 'disabled-skill', origin: 'repo', repoSlug: 'pinned-skills' }
    ])

    const activePlugins = await listCentralPlugins(centralRoot)
    expect(activePlugins.map((p) => p.id)).toEqual(['active-p'])

    const disabledPlugins = await listDisabledPlugins(centralRoot)
    expect(disabledPlugins.map((p) => p.id)).toEqual(['disabled-p'])

    // sources.json must NOT be clobbered even though broken-repo failed to clone
    const manifestAfter = await fs.readFile(path.join(centralRoot, 'sources.json'), 'utf8')
    expect(manifestAfter).toBe(originalManifestRaw)

    // .gitignore should be updated with managed entries
    const gitignoreLines = (await fs.readFile(path.join(centralRoot, '.gitignore'), 'utf8')).split('\n')
    expect(gitignoreLines).toContain('skills/pinned-skill')
    expect(gitignoreLines).toContain('.disabled/skills/disabled-skill')
    expect(gitignoreLines).toContain('plugins/active-p')
    expect(gitignoreLines).toContain('.disabled/plugins/disabled-p')
  }, 20_000)

  it('clones a config repo onto a fresh machine, preserves local state, backs up existing content, and pulls updates', async () => {
    const tmp = await makeTempDir()

    // 1. Set up upstream skill & plugin remotes
    const skillRemote1 = await createSkillRemote(tmp, 'team-skills', ['code-review'])
    const skillRemote2 = await createSkillRemote(tmp, 'extra-skills', ['docs-writer'])
    const pluginRemote = await createPluginRemote(tmp, 'team-plugins', ['lint-pack'])

    // 2. Build a portable config repo on Machine A and push to a bare remote
    const configRemote = await initBareAndWorkRepo(tmp, 'my-agents-config')
    await ensureCentralRoot(configRemote.workDir)
    await fs.writeFile(
      path.join(configRemote.workDir, 'instructions', 'global.md'),
      '# Global Instructions\n',
      'utf8'
    )
    await cloneRepository(configRemote.workDir, skillRemote1.fileUrl, 'team-skills')
    await setRepoSkillEnabled(
      configRemote.workDir,
      'team-skills',
      'skills/code-review',
      'code-review',
      true
    )
    await clonePluginRepo(configRemote.workDir, pluginRemote.fileUrl, 'team-plugins')
    await setRepoPluginEnabled(
      configRemote.workDir,
      'team-plugins',
      'plugins/lint-pack',
      'lint-pack',
      true
    )
    await syncConfigManifest(configRemote.workDir)
    await commitAndPush(configRemote.workDir, 'initial portable config')
    const committedFiles = (await runGitCommand(['ls-tree', '-r', '--name-only', 'HEAD'], configRemote.workDir)).split('\n')
    expect(committedFiles).not.toContain('skills/code-review')
    expect(committedFiles).not.toContain('plugins/lint-pack')

    // 3. Machine B: existing centralRoot with .adapter-state.json + existing local file to verify backup
    const machineBRoot = path.join(tmp, 'machine-b-agents')
    await ensureCentralRoot(machineBRoot)
    await fs.writeFile(
      path.join(machineBRoot, '.adapter-state.json'),
      JSON.stringify({ version: 1, marker: 'keep-me' }),
      'utf8'
    )
    await fs.writeFile(
      path.join(machineBRoot, 'instructions', 'old-local.md'),
      '# Old local instruction\n',
      'utf8'
    )

    const cloneResult = await cloneConfigRepo(machineBRoot, configRemote.fileUrl)
    expect(cloneResult.ok).toBe(true)
    expect(cloneResult.restore?.clonedSkillRepos).toEqual(['team-skills'])
    expect(cloneResult.restore?.clonedPluginRepos).toEqual(['team-plugins'])
    expect(cloneResult.restore?.restoredSkillLinks).toEqual(['code-review'])
    expect(cloneResult.restore?.restoredPluginLinks).toEqual(['lint-pack'])

    // Local adapter state preserved
    const stateRaw = await fs.readFile(path.join(machineBRoot, '.adapter-state.json'), 'utf8')
    expect(JSON.parse(stateRaw)).toEqual({ version: 1, marker: 'keep-me' })

    // Old user content backed up under .backups/pre-clone-*
    const backupEntries = await fs.readdir(path.join(machineBRoot, '.backups'))
    const preCloneBackup = backupEntries.find((e) => e.startsWith('pre-clone-'))
    expect(preCloneBackup).toBeDefined()
    const backedUpInstruction = await fs.readFile(
      path.join(machineBRoot, '.backups', preCloneBackup!, 'instructions', 'old-local.md'),
      'utf8'
    )
    expect(backedUpInstruction).toBe('# Old local instruction\n')

    // Status on Machine B reports clean Git repo with nothing missing
    const statusAfterClone = await getConfigRepoStatus(machineBRoot)
    expect(statusAfterClone.isGitRepo).toBe(true)
    expect(statusAfterClone.remoteUrl).toBe(configRemote.fileUrl)
    expect(statusAfterClone.branch).toBeTruthy()
    expect(statusAfterClone.needsRestore).toBe(false)

    // Trying to clone again into an existing Git repo fails cleanly
    await expect(cloneConfigRepo(machineBRoot, configRemote.fileUrl)).rejects.toThrow(
      /already a Git repository/i
    )

    // 4. Machine A adds another skill repo and pushes
    await cloneRepository(configRemote.workDir, skillRemote2.fileUrl, 'extra-skills')
    await setRepoSkillEnabled(
      configRemote.workDir,
      'extra-skills',
      'skills/docs-writer',
      'docs-writer',
      true
    )
    await commitAndPush(configRemote.workDir, 'add extra-skills')

    // 5. Machine B pulls and automatically restores the newly added skill repo & link
    const pullResult = await pullConfigRepo(machineBRoot)
    expect(pullResult.ok).toBe(true)
    expect(pullResult.restore?.clonedSkillRepos).toEqual(['extra-skills'])
    expect(pullResult.restore?.restoredSkillLinks).toEqual(['docs-writer'])

    const finalSkills = await listCentralSkills(machineBRoot)
    expect(finalSkills.map((s) => s.id)).toEqual(['code-review', 'docs-writer'])

    const finalStatus = await getConfigRepoStatus(machineBRoot)
    expect(finalStatus.needsRestore).toBe(false)
  }, 30_000)
})
