import { expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { loadSettings, saveSectionGroupsSetting, setPortableEnableStateSetting, updateCentralRootSetting } from '../../src/main/settingsStore'

let userData: string
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

it('defaults to syncing enable states and stores the preference only on this device', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'portable-settings-'))
  try {
    const root = path.join(tmp, 'repo')
    userData = path.join(tmp, 'first')
    await updateCentralRootSetting(root)
    expect((await loadSettings()).portableEnableState).toBe(true)
    await setPortableEnableStateSetting(false)
    expect((await loadSettings()).portableEnableState).toBe(false)
    userData = path.join(tmp, 'second')
    await updateCentralRootSetting(root)
    expect((await loadSettings()).portableEnableState).toBe(true)
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})

it('shares nested folders and assignments across machines without local settings', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'groups-'))
  try {
    userData = path.join(tmp, 'first')
    const root = path.join(tmp, 'repo')
    await updateCentralRootSetting(root)
    const agents = {
      groups: [
        { id: 'a', name: 'Work', parentId: null },
        { id: 'b', name: 'Review', parentId: 'a' }
      ],
      assignments: { 'review.md': 'b' }
    }
    await saveSectionGroupsSetting('agents', agents)
    const shared = path.join(root, 'asset-groups.json')
    expect(JSON.parse(await fs.readFile(shared, 'utf8'))).toEqual({
      version: 1, assetGroups: { agents }
    })
    userData = path.join(tmp, 'second')
    const clone = path.join(tmp, 'clone')
    await updateCentralRootSetting(clone)
    expect((await loadSettings()).assetGroups).toEqual({})
    await fs.cp(root, clone, { recursive: true })
    expect((await loadSettings()).assetGroups).toEqual({ agents })
    const invalid = { groups: [{ id: 'a', name: 'Loop', parentId: 'a' }], assignments: {} }
    await fs.writeFile(path.join(clone, 'asset-groups.json'),
      JSON.stringify({ version: 1, assetGroups: { agents: invalid } }))
    expect((await loadSettings()).assetGroups).toEqual({})
    userData = path.join(tmp, 'first')
    await fs.unlink(shared)
    expect((await loadSettings()).assetGroups).toEqual({ agents })
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
})
