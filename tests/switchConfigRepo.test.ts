import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { switchConfigRepo } from '../src/main/sources/configManifest'
import { runGitCommand } from '../src/main/sources/gitUpdate'
import { portableSync } from '../src/main/sources/portableSync'

let tmp: string, root: string, oldOrigin: string, newOrigin: string
const git = (cwd: string, ...args: string[]) => runGitCommand(args, cwd)
const exists = (file: string) => fs.access(file).then(() => true, () => false)

// Creates a bare repository whose default branch holds a single agent file.
async function origin(name: string, branch: string, agent: string) {
  const bare = path.join(tmp, name + '.git')
  const work = path.join(tmp, name + '-work')
  await git(tmp, 'init', '--bare', '-b', branch, bare)
  await git(tmp, 'init', '-b', branch, work)
  await git(work, 'config', 'user.name', 'Tester')
  await git(work, 'config', 'user.email', 'test@example.org')
  await fs.mkdir(path.join(work, 'agents'))
  await fs.writeFile(path.join(work, 'agents', agent), agent)
  await git(work, 'add', '-A')
  await git(work, 'commit', '-m', 'init')
  await git(work, 'remote', 'add', 'origin', bare)
  await git(work, 'push', 'origin', branch)
  return bare
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-switch-'))
  oldOrigin = await origin('old', 'main', 'old.md')
  newOrigin = await origin('new', 'trunk', 'new.md')
  root = path.join(tmp, 'central')
  await git(tmp, 'clone', oldOrigin, root)
  await fs.writeFile(path.join(root, '.adapter-state.json'), '{"keep":true}')
  await fs.writeFile(path.join(root, 'agents', 'local.md'), 'unsynced edit')
}, 30000)
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true, maxRetries: 3 })
})

describe('switchConfigRepo', () => {
  it('replaces the configuration with the new repository and keeps a backup', async () => {
    const result = await switchConfigRepo(root, newOrigin)
    expect(result.ok, result.message).toBe(true)
    expect(result.message).toMatch(/Switched/)

    expect(await fs.readFile(path.join(root, 'agents', 'new.md'), 'utf8')).toBe('new.md')
    expect(await exists(path.join(root, 'agents', 'old.md'))).toBe(false)
    expect(await git(root, 'config', '--get', 'remote.origin.url')).toBe(newOrigin)
    expect(await git(root, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('trunk')
    expect(await fs.readFile(path.join(root, '.adapter-state.json'), 'utf8')).toBe('{"keep":true}')

    const [backup] = await fs.readdir(path.join(root, '.backups'))
    expect(backup).toMatch(/^pre-switch-/)
    const saved = path.join(root, '.backups', backup)
    expect(await fs.readFile(path.join(saved, 'agents', 'local.md'), 'utf8')).toBe('unsynced edit')
    expect(await git(saved, 'config', '--get', 'remote.origin.url')).toBe(oldOrigin)

    // Future syncs talk to the new repository.
    const state = await portableSync(async () => ({
      centralRoot: root, isCustomCentralRoot: true, onboardingCompleted: true, customHarnesses: [],
      enabledHarnesses: {}
    }), { action: 'check' })
    expect(state.status, state.message).not.toBe('disconnected')
    expect(state.status).not.toBe('error')
    expect(state.remote).toEqual([])
  }, 60000)

  it('leaves the current configuration untouched when the clone fails', async () => {
    await expect(switchConfigRepo(root, path.join(tmp, 'missing.git'))).rejects.toThrow(/Could not clone/)
    expect(await git(root, 'config', '--get', 'remote.origin.url')).toBe(oldOrigin)
    expect(await fs.readFile(path.join(root, 'agents', 'old.md'), 'utf8')).toBe('old.md')
    expect(await fs.readFile(path.join(root, 'agents', 'local.md'), 'utf8')).toBe('unsynced edit')
    expect(await exists(path.join(root, '.backups'))).toBe(false)
  }, 30000)

  it('keeps linked worktrees attached to their original repository', async () => {
    const linked = path.join(tmp, 'linked')
    await git(root, 'worktree', 'add', '--detach', linked)
    await expect(switchConfigRepo(root, newOrigin)).rejects.toThrow(/cannot be backed up safely/)
    await expect(switchConfigRepo(linked, newOrigin)).rejects.toThrow(/cannot be backed up safely/)
    expect(await git(linked, 'config', '--get', 'remote.origin.url')).toBe(oldOrigin)
    expect(await fs.readFile(path.join(root, 'agents', 'local.md'), 'utf8')).toBe('unsynced edit')
    expect(await exists(path.join(root, '.backups'))).toBe(false)
  }, 30000)

  it('rejects empty input, the current repository, and an unconnected directory', async () => {
    await expect(switchConfigRepo(root, '   ')).rejects.toThrow(/Enter a Git clone address/)
    await expect(switchConfigRepo(root, oldOrigin + '/')).rejects.toThrow(/already connected/)
    const empty = path.join(tmp, 'empty')
    await fs.mkdir(empty)
    await expect(switchConfigRepo(empty, newOrigin)).rejects.toThrow(/No configuration repository/)
    expect(await exists(path.join(root, '.backups'))).toBe(false)
  }, 30000)
})
