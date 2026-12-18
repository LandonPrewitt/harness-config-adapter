import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { PortableSyncRequest } from '../src/shared/ipc'
import { runGitCommand } from '../src/main/sources/gitUpdate'
import { portableSync } from '../src/main/sources/portableSync'
import { readCanonicalMcps, saveCanonicalMcp, setSkillEnabled } from '../src/main/sources/localAssets'
import { cloneConfigRepo, getConfigRepoStatus, switchConfigRepo } from '../src/main/sources/configManifest'
import { portableCheckoutPath } from '../src/main/sources/portableCheckout'

let tmp: string, a: string, b: string, origin: string
const git = (root: string, ...args: string[]) => runGitCommand(args, root)
const write = (root: string, name: string, content: string) => fs.writeFile(path.join(root, name), content)
const check = (centralRoot: string, request: PortableSyncRequest = { action: 'check' }, portableEnableState?: boolean) =>
  portableSync(async () => ({
    centralRoot, isCustomCentralRoot: true, onboardingCompleted: true, customHarnesses: [], enabledHarnesses: {},
    portableEnableState,
    assetGroups: { agents: { groups: [{ id: '1', name: 'Test', parentId: null }], assignments: {} } }
  }), request)
async function act(root: string, action: PortableSyncRequest['action'], portableEnableState?: boolean) {
  const state = await check(root, undefined, portableEnableState)
  expect(state.status, state.message).toBe(action)
  return check(root, { action, token: state.token }, portableEnableState)
}
async function identity(root: string) {
  await git(root, 'config', 'user.name', 'Tester')
  await git(root, 'config', 'user.email', 'test@example.org')
}
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'portable-'))
  a = path.join(tmp, 'a')
  b = path.join(tmp, 'b')
  origin = path.join(tmp, 'origin.git')
  await git(tmp, 'init', '--bare', '-b', 'main', origin)
  await git(tmp, 'clone', origin, a)
  await identity(a)
  await fs.mkdir(path.join(a, 'agents'))
  await write(a, 'agents/test.md', 'base')
}, 30000)
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true, maxRetries: 3 }) })
async function seed() {
  const state = await act(a, 'push')
  expect(state.status, state.message).toBe('current')
  await git(tmp, 'clone', origin, b)
  await identity(b)
}

const read = (root: string, name: string) => fs.readFile(path.join(root, name), 'utf8')
const mcp = (enabled: boolean, command = 'server') => JSON.stringify({
  version: 1, servers: { test: { transport: 'stdio', command, enabled } }
})

async function importManagedCheckout(root: string) {
  const imported = await cloneConfigRepo(root, origin, true, true)
  expect(imported.ok, imported.message).toBe(true)
  const checkout = portableCheckoutPath(await fs.realpath(root))
  await identity(checkout)
  return checkout
}

it('preserves local edits and enable states when two managed checkouts sync', async () => {
  const source = path.join(tmp, 'dev')
  await git(tmp, 'init', source)
  await identity(source)
  await write(source, 'SKILL.md', '---\nname: dev\ndescription: Test\n---\n# Skill')
  await git(source, 'add', 'SKILL.md')
  await git(source, 'commit', '-m', 'test: add skill')
  await fs.mkdir(path.join(a, '.sources'))
  await git(a, 'clone', source, path.join(a, '.sources/dev'))
  await fs.mkdir(path.join(a, 'skills'))
  await fs.symlink(path.join(a, '.sources/dev'), path.join(a, 'skills/dev'), 'junction')
  await write(a, 'mcps.json', mcp(false))
  expect((await act(a, 'push')).status).toBe('current')
  a = path.join(tmp, 'a-managed')
  const aCheckout = await importManagedCheckout(a)
  const bCheckout = await importManagedCheckout(b)
  await write(bCheckout, '.git/info/exclude', '.idea/\n')
  await fs.mkdir(path.join(bCheckout, '.idea'))
  await write(bCheckout, '.idea/workspace.xml', 'local IDE settings')
  await fs.unlink(path.join(b, 'skills/dev'))
  expect((await act(b, 'restore')).status).toBe('current')
  await write(a, 'agents/remote.md', 'remote advance')
  expect((await act(a, 'push')).status).toBe('current')
  await write(b, 'agents/local.md', 'still pending')
  await write(b, 'mcps.json', mcp(true))
  await setSkillEnabled(b, 'dev', false)
  const clean = async () => {
    expect(await git(aCheckout, 'status', '--porcelain', '--untracked-files=all', '--ignored')).toBe('')
    expect(await git(bCheckout, 'status', '--porcelain', '--untracked-files=all')).toBe('')
    expect(await read(bCheckout, '.idea/workspace.xml')).toBe('local IDE settings')
  }
  await clean()
  await expect(fs.lstat(path.join(b, '.git'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await getConfigRepoStatus(b)).toMatchObject({ checkout: bCheckout, branch: 'main', remoteUrl: origin })
  expect(await read(b, 'agents/local.md')).toBe('still pending')
  await expect(read(b, 'agents/remote.md')).rejects.toMatchObject({ code: 'ENOENT' })
  const generatedLink = path.join(b, '.disabled/skills/dev')
  expect(await fs.realpath(generatedLink)).toBe(await fs.realpath(path.join(b, '.sources/dev')))
  const preview = await check(b, undefined, false)
  expect(preview, preview.message).toMatchObject({ status: 'review', local: ['agents/local.md'], remote: ['agents/remote.md'] })
  await write(b, 'agents/local.md', 'review again')
  expect(await check(b, { action: 'review', token: preview.token }, false)).toMatchObject({ approvalExpired: true })
  const merged = await act(b, 'review', false)
  expect(merged.status, merged.message).toBe('current')
  expect(await read(b, 'agents/remote.md')).toBe('remote advance')
  expect(await git(origin, 'show', 'main:agents/local.md')).toBe('review again')
  expect(JSON.parse(await git(origin, 'show', 'main:mcps.json')).servers.test.enabled).toBe(false)
  expect(JSON.parse(await read(b, 'mcps.json')).servers.test.enabled).toBe(true)
  expect(await fs.realpath(generatedLink)).toBe(await fs.realpath(path.join(b, '.sources/dev')))
  expect((await act(a, 'pull', false)).status).toBe('current')
  expect((await check(b, undefined, false)).status).toBe('current')
  await clean()
  expect((await act(b, 'push', true)).status).toBe('current')
  expect((await act(a, 'pull', true)).status).toBe('current')
  expect(JSON.parse(await read(a, 'mcps.json')).servers.test.enabled).toBe(true)
  await clean()
}, 120000)

it('preserves ignored checkout files when an incoming commit tracks the same path', async () => {
  expect((await act(a, 'push')).status).toBe('current')
  const checkout = await importManagedCheckout(b)
  const head = await git(checkout, 'rev-parse', 'HEAD')
  await write(checkout, '.git/info/exclude', '.idea/\n')
  await fs.mkdir(path.join(checkout, '.idea'))
  await write(checkout, '.idea/workspace.xml', 'local IDE settings')
  await fs.mkdir(path.join(a, '.idea'))
  await write(a, '.idea/workspace.xml', 'shared IDE settings')
  await git(a, 'add', '-f', '.idea/workspace.xml')
  await git(a, 'commit', '-m', 'test: add shared IDE settings')
  await git(a, 'push', 'origin', 'main')

  expect((await act(b, 'pull')).status).toBe('error')
  expect(await read(checkout, '.idea/workspace.xml')).toBe('local IDE settings')
  expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(head)
  await expect(read(b, '.idea/workspace.xml')).rejects.toMatchObject({ code: 'ENOENT' })
}, 60000)

it.skipIf(process.platform === 'win32')('rolls back a managed ref update failure and retries the same live changes', async () => {
  const encoded = path.join('agents', 'encoded.md')
  const before = Buffer.from([0xe9, 0x0a])
  const after = Buffer.from([0xf1, 0x0a])
  await fs.writeFile(path.join(a, encoded), before)
  expect((await act(a, 'push')).status).toBe('current')
  const checkout = await importManagedCheckout(b)
  const head = await git(checkout, 'rev-parse', 'HEAD')
  await write(a, 'agents/test.md', 'remote edit')
  await fs.writeFile(path.join(a, encoded), after)
  expect((await act(a, 'push')).status).toBe('current')
  const hook = path.join(checkout, '.git/hooks/reference-transaction')
  await fs.writeFile(hook, '#!/bin/sh\nif [ "$1" = prepared ] && grep -q "refs/heads/main$"; then exit 1; fi\n', { mode: 0o755 })
  const failed = await act(b, 'pull')
  expect(failed.status, failed.message).toBe('error')
  expect(await git(checkout, 'rev-parse', 'HEAD')).toBe(head)
  expect(await git(checkout, 'status', '--porcelain')).toBe('')
  expect(await read(b, 'agents/test.md')).toBe('base')
  expect(await fs.readFile(path.join(b, encoded))).toEqual(before)
  await fs.unlink(hook)
  const retried = await act(b, 'pull')
  expect(retried.status, retried.message).toBe('current')
  expect(await read(b, 'agents/test.md')).toBe('remote edit')
  expect(await fs.readFile(path.join(b, encoded))).toEqual(after)
  expect(await git(checkout, 'status', '--porcelain')).toBe('')
}, 60000)

it('imports and switches managed checkouts while backing up the old live configuration and Git checkout', async () => {
  await write(a, 'mcps.json', mcp(false))
  await disableAgent(a)
  expect((await act(a, 'push')).status).toBe('current')
  expect((await cloneConfigRepo(b, origin, false, true)).ok).toBe(true)
  const checkout = (await getConfigRepoStatus(b)).checkout!
  expect(checkout).toBe(portableCheckoutPath(await fs.realpath(b)))
  expect(await read(b, 'agents/test.md')).toBe('base')
  expect(await git(checkout, 'status', '--porcelain')).toBe('')
  expect((await check(b, undefined, false)).status).toBe('current')
  const other = path.join(tmp, 'other.git')
  await git(tmp, 'clone', '--bare', origin, other)
  await write(b, 'agents/test.md', 'pending local edit')
  expect((await switchConfigRepo(b, other, false)).ok).toBe(true)
  expect(await getConfigRepoStatus(b)).toMatchObject({ checkout, remoteUrl: other })
  expect(await git(checkout, 'status', '--porcelain')).toBe('')
  expect(await read(b, 'agents/test.md')).toBe('base')
  await expect(fs.lstat(path.join(b, '.git'))).rejects.toMatchObject({ code: 'ENOENT' })
  const backups = path.join(b, '.backups')
  const [liveBackup, checkoutBackup] = (await fs.readdir(backups)).sort()
  expect(await read(path.join(backups, liveBackup), 'agents/test.md')).toBe('pending local edit')
  expect(await git(path.join(backups, checkoutBackup, 'checkout'), 'remote', 'get-url', 'origin')).toBe(origin)
}, 60000)
async function disableAgent(root: string) {
  await fs.mkdir(path.join(root, '.disabled', 'agents'), { recursive: true })
  await fs.rename(path.join(root, 'agents/test.md'), path.join(root, '.disabled/agents/test.md'))
}

it('previews Git additions, modifications, and removals with their exact paths', async () => {
  const added = process.platform === 'win32' ? 'agents/sp ace-é.md' : 'agents/\t sp\nace-é .md '
  expect((await check(a)).localChanges).toContainEqual({
    path: 'agents/test.md', status: 'added', localPath: 'agents/test.md'
  })
  expect((await check(a)).localChanges).toContainEqual({ path: 'sources.json', status: 'added' })
  await write(a, 'agents/removed.md', 'remove this')
  await seed()
  await write(a, added, 'new agent')
  await write(a, 'agents/test.md', 'updated')
  await fs.unlink(path.join(a, 'agents/removed.md'))

  const preview = await check(a)
  expect(preview.localChanges).toEqual([
    { path: added, status: 'added', localPath: added },
    { path: 'agents/removed.md', status: 'removed' },
    { path: 'agents/test.md', status: 'modified', localPath: 'agents/test.md' }
  ])
  expect((await check(a, { action: 'push', token: preview.token })).status).toBe('current')
  const incoming = await check(b)
  expect(incoming.status).toBe('pull')
  expect(incoming.remoteChanges).toEqual(preview.localChanges.map(({ path, status }) => ({ path, status })))
  expect((await check(b, { action: 'pull', token: incoming.token })).status).toBe('current')
  expect(await read(b, added)).toBe('new agent')
}, 60000)

it('omits local enable states from a new remote while leaving the local assets as they were', async () => {
  await disableAgent(a)
  await write(a, 'mcps.json', mcp(false))
  const result = await act(a, 'push', false)
  expect(result.status, result.message).toBe('current')
  expect(await git(origin, 'show', 'main:agents/test.md')).toBe('base')
  expect(await read(a, '.disabled/agents/test.md')).toBe('base')
  expect(JSON.parse(await git(origin, 'show', 'main:mcps.json')).servers.test).not.toHaveProperty('enabled')
  expect(JSON.parse(await read(a, 'mcps.json')).servers.test.enabled).toBe(false)
  expect((await check(a, undefined, true)).status).toBe('push')
}, 60000)

it('ignores state-only changes both ways and keeps local state on a download with content changes', async () => {
  await write(a, 'mcps.json', mcp(true))
  await seed()
  expect(await check(a, undefined, false)).toMatchObject({ status: 'current', hasLocalGitChanges: false })
  await fs.mkdir(path.join(a, '.backups'))
  await write(a, '.backups/notes', 'local backup')
  expect(await check(a, undefined, false)).toMatchObject({ status: 'current', hasLocalGitChanges: false })
  await write(a, 'notes', 'untracked local file')
  expect(await check(a, undefined, false)).toMatchObject({ status: 'current', hasLocalGitChanges: true })
  await fs.unlink(path.join(a, 'notes'))
  await disableAgent(a)
  const [server] = await readCanonicalMcps(a)
  await saveCanonicalMcp(a, { ...server, enabled: false })
  expect(await check(a, undefined, false)).toMatchObject({
    status: 'current', hasLocalGitChanges: true, localChanges: [], remoteChanges: []
  })
  const enabledPreview = await check(a, undefined, true)
  expect(enabledPreview.localChanges).toEqual([
    { path: '.disabled/agents/test.md', status: 'added', localPath: '.disabled/agents/test.md' },
    { path: 'agents/test.md', status: 'removed' },
    { path: 'mcps.json', status: 'modified', localPath: 'mcps.json' }
  ])
  const optedIn = await check(a, { action: 'push', token: enabledPreview.token }, true)
  expect(optedIn.status, optedIn.message).toBe('current')
  const off = await check(b, undefined, false)
  expect(off).toMatchObject({ status: 'current', localChanges: [], remoteChanges: [] })
  expect(await check(b, { action: 'pull', token: off.token }, false)).toMatchObject({ approvalExpired: true })
  expect((await check(b)).status).toBe('pull')
  await write(a, '.disabled/agents/test.md', 'incoming')
  await write(a, 'mcps.json', mcp(false, 'updated'))
  const contentPreview = await check(a, undefined, false)
  expect(contentPreview.status).toBe('push')
  expect(contentPreview).not.toHaveProperty('hasLocalGitChanges')
  expect(contentPreview.localChanges).toEqual([
    { path: 'agents/test.md', status: 'modified', localPath: '.disabled/agents/test.md' },
    { path: 'mcps.json', status: 'modified', localPath: 'mcps.json' }
  ])
  expect((await act(a, 'push')).status).toBe('current')
  expect((await check(b, undefined, false)).remoteChanges).toEqual([
    { path: 'agents/test.md', status: 'modified' },
    { path: 'mcps.json', status: 'modified' }
  ])
  const result = await act(b, 'pull', false)
  expect(result, result.message).toMatchObject({ status: 'current', applied: true })
  expect(await read(b, 'agents/test.md')).toBe('incoming')
  expect(JSON.parse(await read(b, 'mcps.json')).servers.test).toMatchObject({ enabled: true, command: 'updated' })
  expect((await check(b, undefined, true)).status).toBe('push')
  expect((await act(b, 'push', true)).status).toBe('current')
  expect((await act(a, 'pull', true)).status).toBe('current')
  expect(await read(a, 'agents/test.md')).toBe('incoming')
  expect(JSON.parse(await read(a, 'mcps.json')).servers.test.enabled).toBe(true)
}, 60000)

it('imports disabled remote assets enabled by default when opted out', async () => {
  await disableAgent(a)
  await write(a, 'mcps.json', mcp(false))
  expect((await act(a, 'push', true)).status).toBe('current')
  expect((await cloneConfigRepo(b, origin, false)).ok).toBe(true)
  expect(await read(b, 'agents/test.md')).toBe('base')
  expect(JSON.parse(await read(b, 'mcps.json')).servers.test.enabled).toBeUndefined()
  expect((await check(b, undefined, false)).status).toBe('current')
}, 60000)

it.each([false, true])('keeps unpublished enable states out of remote history (review: %s)', async (review) => {
  await write(a, 'mcps.json', mcp(false))
  await seed()
  const base = await git(b, 'rev-parse', 'HEAD')
  await write(b, 'mcps.json', mcp(true))
  await disableAgent(b)
  await git(b, 'add', '-A')
  await git(b, 'commit', '-m', 'test: change enable states')
  expect((await check(b, undefined, false)).status).toBe('current')
  await write(b, '.disabled/agents/test.md', 'local content')
  await git(b, 'commit', '-am', 'test: change asset content')
  const original = await git(b, 'rev-parse', 'HEAD')
  if (review) {
    await write(a, 'agents/new.md', 'remote content')
    expect((await act(a, 'push')).status).toBe('current')
  }
  const remoteBefore = await git(origin, 'rev-parse', 'main')
  const result = await act(b, review ? 'review' : 'push', false)
  expect(result.status, result.message).toBe('current')
  expect(await git(origin, 'log', '--format=%s', `${remoteBefore}..main`)).toBe('chore: update portable configuration')
  expect(await git(origin, 'rev-list', '--count', `${base}..main`)).toBe(review ? '2' : '1')
  expect(await git(b, 'for-each-ref', '--format=%(objectname)', 'refs/portable-backups')).toContain(original)
  expect(await git(origin, 'show', 'main:agents/test.md')).toBe('local content')
  expect(await read(b, '.disabled/agents/test.md')).toBe('local content')
  expect(JSON.parse(await git(origin, 'show', 'main:mcps.json')).servers.test.enabled).toBe(false)
  expect(JSON.parse(await read(b, 'mcps.json')).servers.test.enabled).toBe(true)
  if (review) expect(await read(b, 'agents/new.md')).toBe('remote content')
}, 60000)

it('preserves local repository link state and keeps a remote disabled link flag on upload', async () => {
  const source = path.join(tmp, 'dev')
  await git(tmp, 'init', source)
  await identity(source)
  await write(source, 'SKILL.md', '---\nname: dev\ndescription: Test\n---\n# Skill')
  await git(source, 'add', 'SKILL.md')
  await git(source, 'commit', '-m', 'test: add skill')
  await fs.mkdir(path.join(a, '.sources'))
  const checkout = path.join(a, '.sources/dev')
  await git(a, 'clone', source, checkout)
  await fs.mkdir(path.join(a, 'skills'))
  await fs.symlink(checkout, path.join(a, 'skills/dev'), 'junction')
  await write(a, 'mcps.json', mcp(true))
  await seed()
  expect((await act(b, 'restore')).status).toBe('current')
  expect(await git(b, 'status', '--porcelain', '--untracked-files=all')).toBe('?? .disabled/repo-unlinks.json')
  expect(await check(b, undefined, false)).toMatchObject({ status: 'current', hasLocalGitChanges: true })
  await setSkillEnabled(a, 'dev', false)
  expect(await check(a, undefined, false)).toMatchObject({ status: 'current', local: [] })
  expect((await act(a, 'push')).status).toBe('current')
  expect((await check(b, undefined, false)).status).toBe('current')
  await write(b, 'agents/test.md', 'also upload this')
  const result = await act(b, 'push', false)
  expect(result.status, result.message).toBe('current')
  const manifest = JSON.parse(await git(origin, 'show', 'main:sources.json'))
  expect(manifest.skillRepos[0].enabledSkills[0].disabled).toBe(true)
  expect((await fs.lstat(path.join(b, 'skills/dev'))).isSymbolicLink()).toBe(true)
}, 60000)

it('combines folder assignments without skipping a simultaneous text conflict', async () => {
  await seed()
  const file = 'asset-groups.json'
  for (const [root, name] of [[a, 'Work'], [b, 'Home']]) {
    const layout = JSON.parse(await fs.readFile(path.join(root, file), 'utf8'))
    layout.assetGroups.agents.groups.push({ id: name, name, parentId: '1' })
    layout.assetGroups.agents.assignments[name + '.md'] = name
    await write(root, file, JSON.stringify(layout, null, 2) + '\n')
    await write(root, 'agents/test.md', name)
  }
  expect((await act(a, 'push')).status).toBe('current')
  const pending = await act(b, 'review')
  expect(pending.status, pending.message).toBe('conflict')
  expect(pending.conflicts.map(item => item.path)).toEqual(['agents/test.md'])
  const result = await check(b, { action: 'resolve', token: pending.token,
    resolutions: { 'agents/test.md': { choice: 'local' } } })
  expect(result.status, result.message).toBe('current')
  const merged = JSON.parse(await git(origin, 'show', 'main:' + file)).assetGroups.agents
  expect(merged.assignments).toEqual({ 'Work.md': 'Work', 'Home.md': 'Home' })
  expect(merged.groups.filter((g: { parentId: string }) => g.parentId === '1')).toHaveLength(2)
  expect(await git(origin, 'show', 'main:agents/test.md')).toBe('Home')
}, 90000)

it('previews first export, pulls with backup, and rejects stale decisions', async () => {
  const first = await check(a)
  expect(first).toMatchObject({ status: 'push', message: '' })
  expect(first.local).toContain('asset-groups.json')
  expect(await fs.readdir(a)).not.toContain('sources.json')
  await seed()
  expect((await check(a)).lastSync).toBeGreaterThan(0)
  expect((await check(b)).lastSync).toBeNull()
  await write(a, 'agents/test.md', 'incoming')
  expect((await act(a, 'push')).status).toBe('current')
  const pending = await check(b)
  expect(pending.remote).toEqual(['agents/test.md'])
  const before = await git(b, 'rev-parse', 'HEAD')
  await write(b, 'agents/other.md', 'extra')
  const fresh = await check(b, { action: 'pull', token: pending.token })
  expect(fresh).toMatchObject({ status: 'review', approvalExpired: true, checkedAt: expect.any(Number),
    local: ['agents/other.md'], remote: ['agents/test.md'] })
  expect(fresh.token).not.toBe(pending.token)
  expect(await git(b, 'rev-parse', 'HEAD')).toBe(before)
  await fs.unlink(path.join(b, 'agents/other.md'))
  expect(await act(b, 'pull')).toMatchObject({ status: 'current', applied: true })
  expect(await git(b, 'for-each-ref', '--format=%(objectname)', 'refs/portable-backups')).toBe(before)
  expect(await git(b, 'show', 'HEAD:agents/test.md')).toBe('incoming')
}, 90000)

it('combines independent edits and resolves overlapping edits without touching live files during review', async () => {
  await seed()
  await write(a, 'agents/new.md', 'remote')
  await write(b, 'agents/test.md', 'local')
  await act(a, 'push')
  expect(await act(b, 'review')).toMatchObject({ status: 'current', applied: true })
  await act(a, 'pull')
  await write(a, 'agents/test.md', 'other')
  await write(b, 'agents/test.md', 'mine')
  await act(a, 'push')
  const conflict = await act(b, 'review')
  expect(conflict.conflicts).toEqual([{ path: 'agents/test.md', local: 'mine', remote: 'other', editable: true }])
  expect(await git(b, 'diff', '--cached', '--name-only')).toBe('')
  expect(await fs.readFile(path.join(b, 'agents/test.md'), 'utf8')).toBe('mine')
  const resolve = (content: string) => check(b, { action: 'resolve', token: conflict.token,
    resolutions: { 'agents/test.md': { choice: 'manual', content } } })
  await write(b, 'agents/test.md', 'changed')
  expect(await resolve('bad')).toMatchObject({ status: 'review', approvalExpired: true, conflicts: [] })
  expect(await fs.readFile(path.join(b, 'agents/test.md'), 'utf8')).toBe('changed')
  await write(b, 'agents/test.md', 'mine')
  expect(await resolve('both')).toMatchObject({ status: 'current', applied: true })
  expect(await git(origin, 'show', 'main:agents/test.md')).toBe('both')
}, 120000)

it('blocks staged work and secrets, hides remote errors and detects missing origin', async () => {
  await write(a, 'notes', 'private')
  await git(a, 'add', 'notes')
  expect((await check(a)).status).toBe('error')
  await git(a, 'rm', '--cached', 'notes')
  await write(a, 'mcps.json', JSON.stringify({ servers: { server: { env: { API_KEY: 'secret' } } } }))
  expect(await check(a)).toMatchObject({ status: 'error', message: expect.stringContaining('credentials') })
  expect(await git(a, 'diff', '--cached', '--name-only')).toBe('')
  await git(a, 'remote', 'set-url', 'origin', path.join(tmp, 'secret'))
  const failed = await check(a)
  expect(failed).toMatchObject({ status: 'error', message: expect.not.stringContaining('secret') })
  expect(failed.checkedAt).toBeUndefined()
  await git(a, 'remote', 'remove', 'origin')
  expect((await check(a)).status).toBe('disconnected')
}, 30000)

it('retries a rejected push, skips linked skills and accepts only an unchanged staged group export', async () => {
  const source = path.join(a, '.sources', 'dev')
  await git(a, 'init', source)
  await git(source, 'remote', 'add', 'origin', origin)
  await write(source, 'SKILL.md', '# Skill')
  await fs.mkdir(path.join(a, 'skills'))
  await fs.symlink(source, path.join(a, 'skills', 'dev'), 'junction')
  await write(a, 'asset-groups.json', JSON.stringify({ version: 1, assetGroups: {
    agents: { groups: [{ id: '1', name: 'Test', parentId: null }], assignments: {} }
  } }, null, 2) + '\n')
  await git(a, 'add', 'asset-groups.json')
  const hook = path.join(origin, 'hooks', 'pre-receive')
  await fs.writeFile(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  expect((await act(a, 'push')).status).toBe('error')
  const saved = await git(a, 'rev-parse', 'HEAD')
  await fs.unlink(hook)
  expect((await act(a, 'push')).status).toBe('current')
  expect(await git(origin, 'rev-parse', 'main')).toBe(saved)
  expect(await git(origin, 'ls-tree', '-r', '--name-only', 'main', 'skills')).toBe('')
}, 60000)

it('keeps a failed restore retryable and preserves the incoming manifest', async () => {
  await seed()
  const missing = path.join(tmp, 'missing.git')
  const manifest = JSON.stringify({ version: 1, skillRepos: [{ slug: 'dev', url: missing, enabledSkills: [] }], pluginRepos: [] })
  await write(a, 'sources.json', manifest)
  await git(a, 'commit', '-am', 'test: require missing source')
  await git(a, 'push', 'origin', 'main')
  const result = await act(b, 'pull')
  expect(result).toMatchObject({ status: 'restore', applied: true })
  expect(await fs.readFile(path.join(b, 'sources.json'), 'utf8')).toBe(manifest)
  await git(tmp, 'init', '--bare', missing)
  const restored = await check(b, { action: 'restore', token: result.token })
  expect(['current', 'push']).toContain(restored.status)
  expect(await fs.stat(path.join(b, '.sources', 'dev', '.git'))).toBeDefined()
}, 60000)
