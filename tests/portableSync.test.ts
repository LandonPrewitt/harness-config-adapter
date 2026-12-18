import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { PortableSyncRequest } from '../src/shared/ipc'
import { runGitCommand } from '../src/main/sources/gitUpdate'
import { portableSync } from '../src/main/sources/portableSync'

let tmp: string, a: string, b: string, origin: string
const git = (root: string, ...args: string[]) => runGitCommand(args, root)
const write = (root: string, name: string, content: string) => fs.writeFile(path.join(root, name), content)
const check = (centralRoot: string, request: PortableSyncRequest = { action: 'check' }) =>
  portableSync(async () => ({
    centralRoot, isCustomCentralRoot: true, onboardingCompleted: true, customHarnesses: [], enabledHarnesses: {},
    assetGroups: { agents: { groups: [{ id: '1', name: 'Test', parentId: null }], assignments: {} } }
  }), request)
async function act(root: string, action: PortableSyncRequest['action']) {
  const state = await check(root)
  expect(state.status, state.message).toBe(action)
  return check(root, { action, token: state.token })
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
  expect(first.local).toContain('asset-groups.json')
  expect(await fs.readdir(a)).not.toContain('sources.json')
  await seed()
  expect((await check(a)).lastSync).toBeGreaterThan(0)
  expect((await check(b)).lastSync).toBeNull()
  await write(a, 'agents/test.md', 'incoming')
  expect((await act(a, 'push')).status).toBe('current')
  const pending = await check(b)
  expect(pending.remote).toEqual(['agents/test.md'])
  await write(b, 'agents/other.md', 'extra')
  expect((await check(b, { action: 'pull', token: pending.token })).status).toBe('error')
  await fs.unlink(path.join(b, 'agents/other.md'))
  const before = await git(b, 'rev-parse', 'HEAD')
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
  expect((await resolve('bad')).status).toBe('error')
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
  expect(await check(a)).toMatchObject({ status: 'error', message: expect.not.stringContaining('secret') })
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
