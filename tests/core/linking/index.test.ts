import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { inspectSkill, linkSkill, resolveSkill } from '@core/linking'

let root: string, source: string, target: string, backup: string
beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'skill-'))
  source = join(root, 'central')
  target = join(root, 'local')
  backup = join(root, 'backups', 'original')
})
afterEach(async () => {
  vi.restoreAllMocks()
  await fs.rm(root, { recursive: true, force: true })
})

test('creates a live directory link and retargets only a managed link', async () => {
  await fs.mkdir(source)
  expect((await inspectSkill(source, target)).action).toBe('create')
  const { fingerprint } = await linkSkill(source, target)
  expect(await inspectSkill(source, target)).toMatchObject({ action: 'unchanged', fingerprint })
  await fs.writeFile(join(source, 'SKILL.md'), 'live')
  expect(await fs.readFile(join(target, 'SKILL.md'), 'utf8')).toBe('live')
  const next = join(root, 'next')
  await fs.mkdir(next)
  await fs.rm(source, { recursive: true })
  expect((await inspectSkill(next, target)).action).toBe('conflict')
  expect((await inspectSkill(next, target, fingerprint)).action).toBe('update')
  await linkSkill(next, target, fingerprint)
  expect(await fs.realpath(target)).toBe(await fs.realpath(next))
})

test('never overwrites a file that appeared after preview or replaced a link', async () => {
  await fs.writeFile(source, 'central')
  const preview = await inspectSkill(source, target)
  await fs.writeFile(target, 'central')
  await expect(linkSkill(source, target, preview.fingerprint)).rejects.toThrow()
  await fs.unlink(target)
  const result = await linkSkill(source, target)
  await fs.unlink(target)
  await fs.writeFile(target, 'local')
  await expect(linkSkill(source, target, result.fingerprint)).rejects.toThrow()
  expect(await fs.readFile(target, 'utf8')).toBe('local')
})

test.each(['adopt', 'backup-and-replace'] as const)('%s preserves both directories', async action => {
  for (const path of [source, target]) {
    await fs.mkdir(path)
    await fs.writeFile(join(path, 'SKILL.md'), path)
  }
  const result = await resolveSkill(source, target, backup, action)
  const read = (path: string) => fs.readFile(join(path, 'SKILL.md'), 'utf8')
  expect(await read(backup)).toBe(action === 'adopt' ? source : target)
  expect(await read(target)).toBe(action === 'adopt' ? target : source)
  expect(await inspectSkill(source, target)).toMatchObject({ ...result, action: 'unchanged' })
})

test.each(['adopt', 'backup-and-replace'] as const)('%s rolls back link failures', async action => {
  await fs.writeFile(source, 'central')
  await fs.writeFile(target, 'local')
  vi.spyOn(fs, 'symlink').mockRejectedValueOnce(new Error('failed'))
  await expect(resolveSkill(source, target, backup, action)).rejects.toThrow('failed')
  expect(await fs.readFile(source, 'utf8')).toBe('central')
  expect(await fs.readFile(target, 'utf8')).toBe('local')
})

test.runIf(process.platform === 'win32')('syncs fallback copies until a local edit', async () => {
  vi.spyOn(fs, 'symlink').mockRejectedValue(Object.assign(new Error(), { code: 'EPERM' }))
  await fs.writeFile(source, 'v1')
  const first = await linkSkill(source, target)
  expect(first.warning).toContain('Developer Mode')
  expect((await inspectSkill(source, target, first.fingerprint)).action).toBe('unchanged')
  await fs.writeFile(source, 'v2')
  const next = await linkSkill(source, target, first.fingerprint)
  expect(await fs.readFile(target, 'utf8')).toBe('v2')
  await fs.writeFile(target, 'edited')
  await expect(linkSkill(source, target, next.fingerprint)).rejects.toThrow()
})

test('rejects overlapping paths and occupied backups before replacing anything', async () => {
  await fs.mkdir(source)
  await expect(linkSkill(source, join(source, 'nested'))).rejects.toThrow('overlap')
  await fs.writeFile(target, 'local')
  await fs.mkdir(join(root, 'backups'))
  await fs.writeFile(backup, 'prior')
  await expect(resolveSkill(source, target, backup, 'backup-and-replace')).rejects.toThrow('exists')
  expect(await fs.readFile(backup, 'utf8')).toBe('prior')
  expect(await fs.readFile(target, 'utf8')).toBe('local')
})
