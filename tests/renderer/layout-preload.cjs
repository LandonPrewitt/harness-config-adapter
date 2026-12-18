const { contextBridge } = require('electron')

const longName = 'a'.repeat(200)
contextBridge.exposeInMainWorld('api', {
  platform: 'win32',
  getSettings: async () => ({ onboardingCompleted: true, centralRoot: 'C:/fixture/' + longName }),
  scan: async () => ({ harnesses: [], skills: [], repos: [], mcps: [], conflicts: [] }),
  getUpdateState: async () => ({ currentVersion: '1.0.0', status: 'idle' }),
  onUpdateStateChanged: () => {},
  getConfigRepoStatus: async () => ({
    remoteUrl: 'https://example.org/' + longName,
    missingSkillRepos: [], missingPluginRepos: [], missingSkillLinks: [], missingPluginLinks: []
  }),
  portableSync: async () => ({ status: 'current' })
})
