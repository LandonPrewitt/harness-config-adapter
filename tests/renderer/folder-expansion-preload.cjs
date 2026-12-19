const { contextBridge } = require('electron')

let appearanceStyle = 'classic'
let viewDensity = 'compact'

const assetGroups = Object.fromEntries(
  ['skills', 'instructions', 'agents', 'mcps', 'plugins'].map(section => [section, {
    groups: [
      { id: 'root', name: `${section} root`, parentId: null },
      { id: 'nested', name: `${section} nested`, parentId: 'root' },
      { id: 'deep', name: `${section} deep`, parentId: 'nested' },
      { id: 'other', name: `${section} other`, parentId: null }
    ],
    assignments: section === 'skills' ? { 'fixture-skill': 'nested' } : {}
  }])
)
const getSettings = async () => ({ onboardingCompleted: true, centralRoot: '/fixture', assetGroups })

contextBridge.exposeInMainWorld('api', {
  platform: 'darwin',
  getSettings,
  getViewDensity: async () => viewDensity,
  setViewDensity: async (next) => {
    viewDensity = next
  },
  getAppearanceStyle: async () => appearanceStyle,
  setAppearanceStyle: async (next) => {
    appearanceStyle = next
  },
  getUpdateState: async () => ({ currentVersion: '1.0.0', status: 'idle' }),
  onUpdateStateChanged: () => {},
  getConfigRepoStatus: async () => null,
  saveSectionGroups: async (section, config) => {
    assetGroups[section] = config
    return getSettings()
  },
  scan: async () => ({
    harnesses: [], repos: [], mcps: [], conflicts: [],
    plugins: [{
      id: 'fixture-plugin',
      displayName: 'Fixture plugin',
      description: 'Fixture plugin description',
      origin: 'local',
      format: 'opencode',
      pluginPath: '/fixture/plugins/fixture-plugin',
      contents: {
        skills: [{ name: 'bundled-skill', detail: 'Bundled skill detail' }],
        agents: [{ name: 'bundled-agent', detail: 'Bundled agent detail' }]
      }
    }],
    skills: [
      {
        id: 'fixture-skill',
        displayName: 'Fixture skill',
        description: '',
        skillPath: '/fixture/skills/fixture-skill',
        origin: 'local',
        files: [{ name: 'SKILL.md', relativePath: 'SKILL.md', sizeBytes: 100 }]
      },
      {
        id: 'draggable-skill',
        displayName: 'Draggable skill',
        description: '',
        skillPath: '/fixture/skills/draggable-skill',
        origin: 'local',
        files: [
          { name: 'SKILL.md', relativePath: 'SKILL.md', sizeBytes: 100 },
          { name: 'notes.md', relativePath: 'notes.md', sizeBytes: 50 }
        ]
      }
    ]
  })
})
