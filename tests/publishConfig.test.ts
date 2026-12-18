import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { getConfigRepoStatus } from '../src/main/sources/configManifest'
import { runGitCommand } from '../src/main/sources/gitUpdate'
import { exportConfig, publishConfig } from '../src/main/sources/publishConfig'

let tmp: string
let root: string
let remote: string
const agents = {
  groups: [
    { id: 'a', name: 'Work', parentId: null },
    { id: 'b', name: 'Review', parentId: 'a' }
  ],
  assignments: { 'review.md': 'b' }
}
const settings = () => ({
  centralRoot: root,
  assetGroups: { agents },
  isCustomCentralRoot: true,
  onboardingCompleted: true,
  enabledHarnesses: {},
  customHarnesses: []
})
const publish = () => publishConfig(settings())
const git = (...args: string[]) => runGitCommand(args, root)
const origin = (...args: string[]) => runGitCommand(args, remote)

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'publish-'))
  root = path.join(tmp, 'config')
  remote = path.join(tmp, 'origin.git')
  await runGitCommand(['init', '--bare', remote], tmp)
  await runGitCommand(['init', '-b', 'test-config', root], tmp)
  await git('config', 'user.name', 'Test')
  await git('config', 'user.email', 'tester@example.org')
  await git('config', 'commit.gpgsign', 'false')
  await git('remote', 'add', 'origin', remote)
})

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true, maxRetries: 3 })
})

it('publishes nested assignments and portable changes only, including deletions', async () => {
  await fs.mkdir(path.join(root, 'agents'))
  await fs.mkdir(path.join(root, '.backups'))
  for (const name of ['agents/review.md', 'agents/.env', '.backups/key', '.adapter-state.json', 'notes']) {
    await fs.writeFile(path.join(root, name), 'test')
  }
  expect(await publish()).toMatchObject({ ok: true })
  expect((await origin('ls-tree', '-r', '--name-only', 'test-config')).split('\n')).toEqual([
    '.gitignore', 'agents/review.md', 'asset-groups.json', 'sources.json'
  ])
  expect(JSON.parse(await origin('show', 'test-config:asset-groups.json')).assetGroups.agents).toEqual(agents)
  expect(await publish()).toMatchObject({ ok: true, message: expect.stringContaining('up to date') })
  await fs.unlink(path.join(root, 'agents/review.md'))
  expect(await publish()).toMatchObject({ ok: true })
  expect(await origin('rev-list', '--count', 'test-config')).toBe('2')
  expect(await origin('ls-tree', '-r', '--name-only', 'test-config')).not.toContain('review.md')
})

it('publishes literal filenames alongside an ignored enabled skill and retries staged groups', async () => {
  const source = path.join(root, '.sources', 'dev')
  await git('init', source)
  await runGitCommand(['remote', 'add', 'origin', remote], source)
  await fs.writeFile(path.join(source, 'SKILL.md'), '# Dev')
  await fs.mkdir(path.join(root, 'skills'))
  await fs.symlink(source, path.join(root, 'skills', 'dev'), 'junction')
  const file = 'skills/local [x].md'
  await fs.writeFile(path.join(root, file), 'local')
  const manifest = await exportConfig(settings())
  expect(manifest.skillRepos[0].enabledSkills[0].skillName).toBe('dev')
  expect((await fs.readFile(path.join(root, '.gitignore'), 'utf8')).split('\n')).toContain('skills/dev')
  expect(await publish()).toMatchObject({ ok: true })
  expect((await origin('ls-tree', '-r', '--name-only', 'test-config', 'skills')).split('\n')).toEqual([file])

  await git('rm', 'asset-groups.json')
  await git('commit', '-m', 'test: simulate repository before group export')
  await exportConfig(settings())
  await git('add', 'asset-groups.json')
  await fs.unlink(path.join(root, file))
  expect(await publish()).toMatchObject({ ok: true })
  expect(JSON.parse(await origin('show', 'test-config:asset-groups.json')).assetGroups.agents).toEqual(agents)
  expect(await origin('ls-tree', '-r', '--name-only', 'test-config', 'skills')).toBe('')
})

it('preserves manually staged, partially staged and mixed group edits', async () => {
  const file = path.join(root, 'asset-groups.json')
  const refusal = { ok: false, message: expect.stringContaining('unstage') }
  await fs.writeFile(file, '{}')
  await git('add', 'asset-groups.json')
  expect(await publish()).toMatchObject(refusal)
  await exportConfig(settings())
  expect(await publish()).toMatchObject(refusal)
  expect(await git('show', ':asset-groups.json')).toBe('{}')
  await fs.writeFile(path.join(root, 'notes'), 'private')
  await git('add', 'asset-groups.json', 'notes')
  expect(await publish()).toMatchObject(refusal)
  expect(await git('diff', '--cached', '--name-only')).toBe('asset-groups.json\nnotes')
})

it('keeps staged work intact and refuses detached HEAD or missing origin', async () => {
  await fs.writeFile(path.join(root, 'notes'), 'private')
  await git('add', 'notes')
  expect(await publish()).toMatchObject({ ok: false })
  expect(await git('diff', '--cached', '--name-only')).toBe('notes')
  await git('commit', '-m', 'test: seed branch')
  await git('checkout', '--detach')
  expect(await publish()).toMatchObject({ ok: false })
  await git('checkout', 'test-config')
  await git('remote', 'remove', 'origin')
  expect(await publish()).toMatchObject({ ok: false })
  expect(await origin('branch', '--list')).toBe('')
})

it('retries a saved commit without exposing Git errors or duplicating commits', async () => {
  await git('remote', 'set-url', 'origin', path.join(tmp, 'secret-missing.git'))
  const result = await publish()
  expect(result.ok).toBe(false)
  expect(result.message).not.toContain('secret')
  const head = await git('rev-parse', 'HEAD')
  await git('remote', 'set-url', 'origin', remote)
  expect(await publish()).toMatchObject({ ok: true })
  expect(await origin('rev-parse', 'test-config')).toBe(head)
})

it('strips credentials from the displayed origin', async () => {
  await git('remote', 'set-url', 'origin', 'https://user:secret@example.org/config?token=secret')
  expect((await getConfigRepoStatus(root)).remoteUrl).toBe('https://example.org/config')
})

it('blocks literal MCP credentials before staging', async () => {
  const servers = { local: { env: { API_KEY: 'secret' } } }
  await fs.writeFile(path.join(root, 'mcps.json'), JSON.stringify({ servers }))
  expect(await publish()).toMatchObject({ ok: false, message: expect.stringContaining('mcps.json') })
  expect(await git('diff', '--cached', '--name-only')).toBe('')
})

it('refuses to overwrite a newer remote branch', async () => {
  expect(await publish()).toMatchObject({ ok: true })
  const first = await git('rev-parse', 'HEAD')
  await git('commit', '--allow-empty', '-m', 'test: advance remote')
  const newer = await git('rev-parse', 'HEAD')
  await git('push', 'origin', 'test-config')
  await git('checkout', '-b', 'local', first)
  await git('branch', '-f', 'test-config', first)
  await git('checkout', 'test-config')
  expect(await publish()).toMatchObject({ ok: false })
  expect(await origin('rev-parse', 'test-config')).toBe(newer)
})
