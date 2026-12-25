const { contextBridge } = require('electron')

const longName = 'a'.repeat(200)
let portableEnableState = true
let finishSave
let rejectHarnessSave
let uploaded = false
let incoming = false
let portableMode = null
let discoveredAssets = []
let scanConflicts = []
const syncRequests = []
const appliedPlanIds = []
const openedUrls = []
let mockSyncPlan = null
let nextPlanAfterPull = null
let planSyncCallCount = 0
let deferPlanSync = false
let pendingPlanSyncResolver = null
const resolvedConflicts = []
let skillRepos = []
let finishRepoSkillToggle
let repoSkillToggleCalls = 0
const harnesses = [
  ['zulu', 'Zulu Active', 'ide', true, true],
  ['bravo', 'Bravo Disabled', 'cli', true, false],
  ['delta', 'Delta Inactive', 'ide', false, false],
  ['charlie', 'Charlie Active', 'cli', true, true],
  ['alpha', 'Alpha Undetected', 'cli', false, true]
].map(([id, name, category, detected, enabled]) => ({
  id, name, category, detected, enabled,
  skillsPath: `/fixture/harnesses/${id}/skills`, mcpFormat: 'none', usesNativeAgentsDir: false,
  existingSkillCount: 0, existingMcpCount: 0, syncedSkillCount: 0, conflictCount: 0
}))
const pluginRepos = [
  ['source', 'https://fixture-user:fixture-secret@example.org/team/plugin.git'],
  ['ssh', 'git@example.org:team/ssh.git'],
  ['local-origin', '/fixture/repositories/plugin'],
  ['no-remote', '']
].map(([slug, remoteUrl]) => ({ slug, remoteUrl, branch: 'main', plugins: [] }))
const plugins = [
  ['Source plugin', 'repo', 'source'],
  ['SSH plugin', 'repo', 'ssh'],
  ['Local origin plugin', 'repo', 'local-origin'],
  ['Missing repo plugin', 'repo', 'missing-repo'],
  ['No remote plugin', 'repo', 'no-remote'],
  ['Manual plugin', 'local', 'source']
].map(([displayName, origin, repoSlug]) => ({
  id: repoSlug + '-' + origin,
  displayName, origin, repoSlug,
  format: displayName === 'Source plugin' ? 'claude-code' : 'opencode',
  enabled: displayName === 'Source plugin',
  pluginPath: `/fixture/plugins/${repoSlug}`
}))
const disabledPlugins = [
  {
    id: 'disabled-plugin-local',
    displayName: 'Disabled plugin',
    origin: 'local',
    format: 'opencode',
    enabled: false,
    pluginPath: '/fixture/.disabled/plugins/disabled-plugin'
  }
]
let appearanceStyle = 'classic'
const skills = [
  {
    id: 'taste-skill-fixture',
    displayName: 'design-taste-frontend',
    description: 'Design, build or critique distinctive websites, product pages, and dashboards.',
    origin: 'repo',
    repoSlug: 'leonxlnx-taste-skill-very-long-origin-name',
    skillPath: '/fixture/skills/taste-skill-fixture',
    files: Array.from({ length: 200 }, (_, i) => ({
      name: i === 0 ? 'SKILL.md' : `file-${i}.md`,
      relativePath: i === 0 ? 'SKILL.md' : `file-${i}.md`,
      sizeBytes: 120
    }))
  }
]
if (process.argv.includes('--large-library')) {
  for (let i = 1; i <= 1000; i++) {
    skills.push({ ...skills[0], id: 'task-' + i, displayName: 'Task ' + i,
      skillPath: '/fixture/skills/task-' + i, files: skills[0].files.slice(0, i <= 120 ? 200 : 1) })
  }
}
const agents = [
  { id: 'agent-on.md', filename: 'agent-on.md', name: 'Enabled agent', description: 'Active agent', enabled: true, filePath: '/fixture/agents/agent-on.md' },
  { id: 'agent-off.md', filename: 'agent-off.md', name: 'Disabled agent', description: 'Inactive agent', enabled: false, filePath: '/fixture/.disabled/agents/agent-off.md' }
]
const instructions = [
  { id: 'inst-on.md', filename: 'inst-on.md', title: 'Enabled instruction', enabled: true, filePath: '/fixture/instructions/inst-on.md' },
  { id: 'inst-off.md', filename: 'inst-off.md', title: 'Disabled instruction', enabled: false, filePath: '/fixture/.disabled/instructions/inst-off.md' }
]
const mcps = [
  { id: 'mcp-on', transport: 'stdio', command: 'npx', args: ['server-on'], enabled: true },
  { id: 'mcp-off', transport: 'stdio', command: 'npx', args: ['server-off'], enabled: false }
]
const getSettings = async () => ({
  onboardingCompleted: true, centralRoot: 'C:/fixture/' + longName, portableEnableState
})
contextBridge.exposeInMainWorld('api', {
  platform: 'win32',
  getSettings,
  getViewDensity: async () => 'normal',
  setViewDensity: async () => {},
  getAppearanceStyle: async () => appearanceStyle,
  setAppearanceStyle: async style => { appearanceStyle = style },
  openExternalUrl: async url => { openedUrls.push(url) },
  getOpenedUrls: () => openedUrls,
  setPortableEnableState: enabled => new Promise((resolve, reject) => {
    finishSave = ok => {
      if (!ok) return reject(new Error('Could not save options.'))
      portableEnableState = enabled
      resolve(getSettings())
    }
  }),
  finishPortableEnableStateSave: ok => finishSave(ok),
  scan: async () => ({ harnesses, skills, agents, instructions, repos: skillRepos, mcps, conflicts: scanConflicts, discoveredAssets, plugins, disabledPlugins, pluginRepos }),
  setSkillRepos: next => {
    skillRepos = next
    repoSkillToggleCalls = 0
  },
  getRepoSkillToggleCalls: () => repoSkillToggleCalls,
  setRepoSkillEnabled: (slug, relativePath, _skillName, enabled) => {
    repoSkillToggleCalls += 1
    return new Promise((resolve, reject) => {
      finishRepoSkillToggle = ok => {
        if (ok) {
          skillRepos = skillRepos.map(repo =>
            repo.slug !== slug
              ? repo
              : {
                  ...repo,
                  skills: repo.skills.map(skill =>
                    skill.relativePath === relativePath ? { ...skill, enabled } : skill
                  )
                }
          )
          resolve()
        } else {
          reject(new Error('Could not toggle repo skill.'))
        }
      }
    })
  },
  finishRepoSkillToggle: ok => finishRepoSkillToggle(ok),
  setScanConflicts: next => {
    scanConflicts = next
  },
  setHarnessEnabled: () => new Promise((_resolve, reject) => { rejectHarnessSave = reject }),
  rejectHarnessSave: () => rejectHarnessSave(new Error('Could not save harness.')),
  setDiscoveredKinds: kinds => {
    discoveredAssets = kinds.map((kind, index) => ({
      id: `${kind}-${index}`,
      harnessId: 'claude-code',
      harnessName: 'Claude Code',
      kind,
      assetId: `${kind}-${index}`,
      displayName: `Local ${kind} ${index}`,
      description: '',
      sourcePath: `C:/fixture/${kind}-${index}`,
      alreadyInCentral: false,
      isSymlink: false,
      canImport: true
    }))
  },
  getUpdateState: async () => ({ currentVersion: '1.0.0', status: 'idle' }),
  onUpdateStateChanged: () => {},
  getConfigRepoStatus: async () => ({
    remoteUrl: 'https://example.org/' + longName,
    missingSkillRepos: [], missingPluginRepos: [], missingSkillLinks: [], missingPluginLinks: []
  }),
  getPortableSyncRequests: () => syncRequests,
  showIncomingPortableChanges: () => { incoming = true },
  setPortableMode: (mode, afterPullPlan = null) => {
    portableMode = mode
    nextPlanAfterPull = afterPullPlan
  },
  getAppliedPlanIds: () => appliedPlanIds,
  clearAppliedPlanIds: () => { appliedPlanIds.length = 0 },
  setSyncPlan: plan => {
    mockSyncPlan = plan
    resolvedConflicts.length = 0
  },
  getPlanSyncCallCount: () => planSyncCallCount,
  resetPlanSyncCallCount: () => { planSyncCallCount = 0 },
  deferNextPlanSync: () => { deferPlanSync = true },
  hasPendingPlanSync: () => Boolean(pendingPlanSyncResolver),
  resolveDeferredPlanSync: plan => {
    if (!pendingPlanSyncResolver) throw new Error('No pending planSync call to resolve')
    const resolve = pendingPlanSyncResolver
    pendingPlanSyncResolver = null
    if (plan !== undefined) mockSyncPlan = plan
    resolve(mockSyncPlan)
  },
  getResolvedConflicts: () => resolvedConflicts,
  planSync: async () => {
    planSyncCallCount += 1
    if (deferPlanSync) {
      deferPlanSync = false
      return new Promise(resolve => {
        pendingPlanSyncResolver = resolve
      })
    }
    return mockSyncPlan
  },
  applySync: async planId => {
    appliedPlanIds.push(planId)
    return {
      planId,
      applied: mockSyncPlan ? mockSyncPlan.summary.toCreate + mockSyncPlan.summary.toUpdate : 0,
      unchanged: mockSyncPlan ? mockSyncPlan.summary.unchanged : 0,
      conflicts: [],
      errors: [],
      warnings: []
    }
  },
  resolveConflict: async (conflictId, action) => {
    resolvedConflicts.push({ conflictId, action })
    scanConflicts = scanConflicts.filter(conflict => conflict.id !== conflictId)
    if (mockSyncPlan) {
      const items = mockSyncPlan.items.filter(item => item.id !== conflictId)
      const conflicts = mockSyncPlan.conflicts.filter(conflict => conflict.id !== conflictId)
      mockSyncPlan = {
        ...mockSyncPlan,
        items,
        conflicts,
        summary: {
          toCreate: items.filter(i => i.action === 'create').length,
          toUpdate: items.filter(i => i.action === 'update' || i.action === 'remove').length,
          unchanged: items.filter(i => i.action === 'unchanged').length,
          conflicts: conflicts.length
        }
      }
    }
    return { ok: true, message: 'Kept the local version.' }
  },
  portableSync: async request => {
    syncRequests.push(request)
    if (portableMode) {
      if (request.action === 'push' && portableMode === 'push') {
        portableMode = 'current'
        return {
          status: 'current',
          token: 'mode-pushed',
          lastSync: Date.now(),
          checkedAt: Date.now(),
          message: '',
          local: [],
          remote: [],
          localChanges: [],
          remoteChanges: [],
          conflicts: []
        }
      }
      if ((request.action === 'pull' && portableMode === 'pull') || (request.action === 'restore' && portableMode === 'restore')) {
        const appliedAction = request.action
        portableMode = 'current'
        if (nextPlanAfterPull) {
          mockSyncPlan = nextPlanAfterPull
          nextPlanAfterPull = null
        }
        return {
          status: 'current',
          token: `mode-${appliedAction}ed`,
          lastSync: Date.now(),
          checkedAt: Date.now(),
          applied: true,
          message: '',
          local: [],
          remote: [],
          localChanges: [],
          remoteChanges: [],
          conflicts: []
        }
      }
      const modeLocal = portableMode === 'push' || portableMode === 'review'
        ? [{ path: 'mcps.json', status: 'modified', localPath: 'mcps.json' }]
        : []
      const modeRemote = portableMode === 'pull' || portableMode === 'review'
        ? [{ path: 'skills/remote-skill/SKILL.md', status: 'added' }]
        : []
      const modeConflicts = portableMode === 'conflict'
        ? [{ path: 'mcps.json', local: '{"a":1}', remote: '{"a":2}', editable: true }]
        : []
      return {
        status: portableMode,
        token: `mode-${portableMode}`,
        lastSync: Date.now(),
        checkedAt: portableMode === 'error' ? undefined : Date.now(),
        message: portableMode === 'error' ? 'Network unreachable' : '',
        local: modeLocal.map(f => f.path),
        remote: modeRemote.map(f => f.path),
        localChanges: modeLocal,
        remoteChanges: modeRemote,
        conflicts: modeConflicts
      }
    }
    if (request.action === 'push') uploaded = true
    const localChanges = uploaded ? [] : [
      { path: 'skills/tips/SKILL.md', status: 'modified', localPath: 'skills/tips/SKILL.md' },
      { path: '.disabled/agents/help.md', status: 'added', localPath: '.disabled/agents/help.md' },
      { path: 'skills/tips/references/example.md', status: 'added', localPath: 'skills/tips/references/example.md' },
      { path: 'skills/removed/SKILL.md', status: 'removed' },
      { path: '.disabled/instructions/team.md', status: 'removed' },
      { path: 'mcps.json', status: 'modified', localPath: 'mcps.json' },
      ...(portableEnableState ? [{ path: 'asset-groups.json', status: 'modified' }] : [])
    ]
    const remoteChanges = incoming ? [{ path: '.disabled/plugins/example/index.js', status: 'added' }] : []
    return {
      status: incoming ? 'pull' : uploaded ? 'current' : 'push',
      token: 'upload-snapshot',
      lastSync: null,
      local: localChanges.map(file => file.path),
      remote: remoteChanges.map(file => file.path),
      localChanges,
      remoteChanges,
      conflicts: []
    }
  }
})
