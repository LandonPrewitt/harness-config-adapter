import { expect, it } from 'vitest'
import { mergeAssetGroups as merge } from '../src/main/sources/mergeAssetGroups'
import type { AssetGroup } from '../src/shared/ipc'

const a = { id: 'a', name: 'Alpha', parentId: null }
const b = { id: 'b', name: 'Beta', parentId: null }
const c = { id: 'c', name: 'Child', parentId: 'a' }
const renamed = { ...a, name: 'New name' }

function section(groups: AssetGroup[], assignments: Record<string, string> = {}) {
  return { groups, assignments }
}

function file(assetGroups: object) {
  return JSON.stringify({ version: 1, assetGroups }, null, 2) + '\n'
}

function skills(groups: AssetGroup[], assignments?: Record<string, string>) {
  return file({ skills: section(groups, assignments) })
}

it('combines new sections and nested folders without a common file in canonical format', () => {
  const local = file({ agents: section([a]), skills: section([a, c], { x: 'c' }) })
  const remote = file({ skills: section([b], { y: 'b' }), plugins: section([b]) })
  expect(merge(null, local, remote)).toBe(file({
    skills: section([a, c, b], { x: 'c', y: 'b' }),
    agents: section([a]),
    plugins: section([b])
  }))
})

it('keeps a rename, a move and independent assignment edits', () => {
  const moved = { ...c, parentId: 'b' }
  expect(merge(
    skills([a, b, c], { x: 'a', y: 'b' }),
    skills([renamed, b, c], { x: 'c', y: 'b' }),
    skills([a, b, moved], { x: 'a' })
  )).toBe(skills([renamed, b, moved], { x: 'c' }))
})

it('retains insertions and accepts identical changes once', () => {
  const d = { ...b, id: 'd' }
  expect(merge(skills([a, b]), skills([renamed, c, b]), skills([d, renamed, b])))
    .toBe(skills([d, renamed, c, b]))
  expect(merge(null, skills([a]), skills([a]))).toBe(skills([a]))
})

it('preserves a one-sided reorder and rejects competing orders', () => {
  const base = skills([a, b, c])
  const reordered = skills([b, a, c])
  expect(merge(base, skills([renamed, b, c]), reordered)).toBe(skills([b, renamed, c]))
  expect(merge(base, reordered, skills([a, c, b]))).toBeNull()
})

it('accepts folder and section deletions unless the other side edited them', () => {
  const base = file({ skills: section([a, b]), agents: section([a]) })
  const local = skills([a])
  expect(merge(base, local, file({ skills: section([renamed, b]), agents: section([a]) })))
    .toBe(skills([renamed]))
  expect(merge(base, local, file({ skills: section([a, b]), agents: section([renamed]) }))).toBeNull()
  expect(merge(skills([a]), skills([]), skills([renamed]))).toBeNull()
})

it('rejects competing edits to a folder or assignment', () => {
  expect(merge(null, skills([a]), skills([renamed]))).toBeNull()
  expect(merge(skills([a, b]), skills([renamed, b]), skills([{ ...a, parentId: 'b' }, b]))).toBeNull()
  expect(merge(skills([a, b]), skills([a, b], { x: 'a' }), skills([a, b], { x: 'b' }))).toBeNull()
  expect(merge(skills([a, b], { x: 'a' }), skills([a, b]), skills([a, b], { x: 'b' }))).toBeNull()
})

it('rejects valid edits that together create cycles or dangling references', () => {
  const base = skills([a, b])
  expect(merge(base, skills([{ ...a, parentId: 'b' }, b]), skills([a, { ...b, parentId: 'a' }]))).toBeNull()
  expect(merge(base, skills([b]), skills([a, b, c]))).toBeNull()
  expect(merge(base, skills([a, b], { x: 'b' }), skills([a]))).toBeNull()
})

it.each([
  '{', 'null', '{"version":2,"assetGroups":{}}', file({}), file({ unknown: section([a]) }),
  skills([a, a]), skills([c]), skills([a], { x: 'missing' }), skills([a], { constructor: 'a' }),
  skills([{ ...a, name: ' ' }]), skills([{ ...a, parentId: 'a' }])
])('rejects invalid file %# in any position', invalid => {
  const valid = skills([a])
  expect(merge(invalid, valid, valid)).toBeNull()
  expect(merge(valid, invalid, valid)).toBeNull()
  expect(merge(valid, valid, invalid)).toBeNull()
})
