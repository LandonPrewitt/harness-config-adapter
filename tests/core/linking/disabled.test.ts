import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fingerprint, linkSkill } from '@core/linking'
import { disabledIds, inspectRemoval, removeDisabled } from '@core/linking/disabled'

let root: string, active: string, disabled: string, target: string, manifest: string
const id = 'sample'
const timestamp = new Date().toISOString()
beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'disabled-'))
  active = join(root, 'skills', id)
  disabled = join(root, '.disabled', 'skills', id)
  target = join(root, 'harness', id)
  manifest = join(root, '.disabled', 'repo-unlinks.json')
  for (const dir of ['skills', '.disabled/skills', 'harness']) {
    await fs.mkdir(join(root, dir), { recursive: true })
  }
})
afterEach(async () => {
  vi.restoreAllMocks()
  await fs.rm(root, { recursive: true, force: true })
})

test('only explicit disablement counts and dangling active entries take precedence', async () => {
  expect(await disabledIds(root)).toEqual(new Set())
  await fs.mkdir(disabled)
  await fs.writeFile(manifest, JSON.stringify({ version: 1, skills: { repo: timestamp, sample: timestamp } }))
  expect(await disabledIds(root)).toEqual(new Set([id, 'repo']))
  await linkSkill(disabled, active)
  await fs.rename(disabled, join(root, 'other'))
  expect(await disabledIds(root)).toEqual(new Set(['repo']))
})

test.each([
  '{', JSON.stringify({ version: 2, skills: { sample: timestamp } }),
  JSON.stringify({ version: 1, skills: [timestamp] }),
  JSON.stringify({ version: 1, skills: { sample: timestamp, bad: 'yesterday' } }),
  JSON.stringify({ version: 1, skills: { '../sample': timestamp } })
])('ignores invalid repo intent %s', async raw => {
  await fs.writeFile(manifest, raw)
  expect(await disabledIds(root)).toEqual(new Set())
})

test('removes a dangling managed link and leaves the disabled original intact', async () => {
  await fs.mkdir(active)
  await fs.writeFile(join(active, 'SKILL.md'), 'original')
  const { fingerprint: managed } = await linkSkill(active, target)
  await fs.rename(active, disabled)
  expect(await inspectRemoval(target, managed)).toMatchObject({ action: 'remove', fingerprint: managed })
  await removeDisabled(root, id, target, managed)
  expect(await inspectRemoval(target, managed)).toBeUndefined()
  expect(await fs.readFile(join(disabled, 'SKILL.md'), 'utf8')).toBe('original')
})

test('rechecks intent and preserves edited copies before removing an exact copy', async () => {
  await fs.writeFile(disabled, 'original')
  await fs.copyFile(disabled, target)
  const managed = await fingerprint(target)
  expect((await inspectRemoval(target, managed))?.action).toBe('remove')
  await fs.writeFile(active, 'enabled')
  await expect(removeDisabled(root, id, target, managed)).rejects.toThrow('disabled')
  await fs.unlink(active)
  await fs.writeFile(target, 'edited')
  expect((await inspectRemoval(target, managed))?.action).toBe('skip')
  await expect(removeDisabled(root, id, target, managed)).rejects.toThrow('modified')
  expect(await fs.readFile(target, 'utf8')).toBe('edited')
  await fs.copyFile(disabled, target)
  await removeDisabled(root, id, target, managed)
  expect(await fingerprint(target)).toBe('missing')
})

test('never removes local directories even with an exact fingerprint', async () => {
  await fs.mkdir(target)
  const managed = await fingerprint(target)
  expect((await inspectRemoval(target, managed))?.action).toBe('skip')
})

test('restores a local replacement made during removal', async () => {
  await fs.mkdir(disabled)
  await fs.writeFile(target, 'original')
  const managed = await fingerprint(target)
  const rename = fs.rename
  vi.spyOn(fs, 'rename').mockImplementationOnce(async (from, to) => {
    await fs.writeFile(target, 'changed')
    await rename(from, to)
  })
  await expect(removeDisabled(root, id, target, managed)).rejects.toThrow('changed')
  expect(await fs.readFile(target, 'utf8')).toBe('changed')
})
