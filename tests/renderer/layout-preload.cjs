const { contextBridge } = require('electron')

const longName = 'a'.repeat(200)
let portableEnableState = true
let finishSave
let uploaded = false
const syncRequests = []
const getSettings = async () => ({
  onboardingCompleted: true, centralRoot: 'C:/fixture/' + longName, portableEnableState
})
contextBridge.exposeInMainWorld('api', {
  platform: 'win32',
  getSettings,
  getViewDensity: async () => 'normal',
  setPortableEnableState: enabled => new Promise((resolve, reject) => {
    finishSave = ok => {
      if (!ok) return reject(new Error('Could not save options.'))
      portableEnableState = enabled
      resolve(getSettings())
    }
  }),
  finishPortableEnableStateSave: ok => finishSave(ok),
  scan: async () => ({ harnesses: [], skills: [], repos: [], mcps: [], conflicts: [] }),
  getUpdateState: async () => ({ currentVersion: '1.0.0', status: 'idle' }),
  onUpdateStateChanged: () => {},
  getConfigRepoStatus: async () => ({
    remoteUrl: 'https://example.org/' + longName,
    missingSkillRepos: [], missingPluginRepos: [], missingSkillLinks: [], missingPluginLinks: []
  }),
  getPortableSyncRequests: () => syncRequests,
  portableSync: async request => {
    syncRequests.push(request)
    if (request.action === 'push') uploaded = true
    return {
      status: uploaded ? 'current' : 'push',
      token: 'upload-snapshot',
      lastSync: null,
      local: uploaded ? [] : ['skills/removed/SKILL.md', ...(portableEnableState ? ['asset-groups.json'] : [])],
      remote: [],
      conflicts: []
    }
  }
})
