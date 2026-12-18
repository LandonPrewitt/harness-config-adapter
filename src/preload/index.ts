import { contextBridge, ipcRenderer } from 'electron'
import type {
  AdapterApi,
  AppUpdateState,
  AssetGroupSection,
  CanonicalMcpEntry,
  ConflictResolutionAction,
  CustomHarnessDefinition,
  ScanOptions,
  SectionGroupsConfig,
  TransferMode
} from '../shared/ipc'

const api: AdapterApi = {
  platform: process.platform,
  whenStartupWindowShown: () => ipcRenderer.invoke('startup:window-shown'),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  getViewDensity: (legacyValue) => ipcRenderer.invoke('settings:getViewDensity', legacyValue),
  setViewDensity: (density) => ipcRenderer.invoke('settings:setViewDensity', density),
  getAppearanceStyle: () => ipcRenderer.invoke('settings:getAppearanceStyle'),
  setAppearanceStyle: (style) => ipcRenderer.invoke('settings:setAppearanceStyle', style),
  updateCentralRoot: (newRoot: string | null) =>
    ipcRenderer.invoke('settings:updateCentralRoot', newRoot),
  pickDirectory: () => ipcRenderer.invoke('settings:pickDirectory'),
  completeOnboarding: () => ipcRenderer.invoke('settings:completeOnboarding'),
  setAutoSyncOnToggle: (enabled: boolean) =>
    ipcRenderer.invoke('settings:setAutoSyncOnToggle', enabled),
  setPortableEnableState: (enabled) => ipcRenderer.invoke('settings:setPortableEnableState', enabled),
  setDiscoveredIgnored: (assetId: string, ignored: boolean) =>
    ipcRenderer.invoke('settings:setDiscoveredIgnored', assetId, ignored),
  setDiscoveredIgnoredBatch: (assetIds: string[], ignored: boolean) =>
    ipcRenderer.invoke('settings:setDiscoveredIgnoredBatch', assetIds, ignored),
  saveSectionGroups: (section: AssetGroupSection, config: SectionGroupsConfig) =>
    ipcRenderer.invoke('settings:saveSectionGroups', section, config),
  setHarnessEnabled: (harnessId: string, enabled: boolean) =>
    ipcRenderer.invoke('settings:setHarnessEnabled', harnessId, enabled),
  addCustomHarness: (def: Omit<CustomHarnessDefinition, 'id'>) =>
    ipcRenderer.invoke('settings:addCustomHarness', def),
  removeCustomHarness: (harnessId: string) =>
    ipcRenderer.invoke('settings:removeCustomHarness', harnessId),
  openPathInExplorer: (targetPath: string) =>
    ipcRenderer.invoke('system:openPath', targetPath),
  openExternalUrl: (url: string, kind?: 'git' | 'web') => ipcRenderer.invoke('shell:openExternalUrl', url, kind),

  scan: (options?: ScanOptions) => ipcRenderer.invoke('sync:scan', options),
  planSync: () => ipcRenderer.invoke('sync:plan'),
  applySync: (planId: string) => ipcRenderer.invoke('sync:apply', planId),
  resolveConflict: (conflictId: string, action: ConflictResolutionAction) =>
    ipcRenderer.invoke('sync:resolveConflict', conflictId, action),

  importDiscoveredAsset: (assetId: string, mode?: TransferMode) =>
    ipcRenderer.invoke('assets:importDiscovered', assetId, mode),
  deleteDiscoveredAsset: (assetId, token) => ipcRenderer.invoke('assets:deleteDiscovered', assetId, token),
  replaceDuplicateAsset: (assetId: string) =>
    ipcRenderer.invoke('assets:replaceDuplicate', assetId),
  createSkill: (input) => ipcRenderer.invoke('skills:create', input),
  readSkill: (skillId: string) => ipcRenderer.invoke('skills:read', skillId),
  saveSkill: (skillId: string, content: string) =>
    ipcRenderer.invoke('skills:save', skillId, content),
  readSkillFile: (skillId: string, relativePath: string) =>
    ipcRenderer.invoke('skills:readFile', skillId, relativePath),
  saveSkillFile: (skillId: string, relativePath: string, content: string) =>
    ipcRenderer.invoke('skills:saveFile', skillId, relativePath, content),
  setSkillEnabled: (skillId: string, enabled: boolean) =>
    ipcRenderer.invoke('skills:setEnabled', skillId, enabled),
  deleteSkill: (skillId: string) => ipcRenderer.invoke('skills:delete', skillId),
  createInstruction: (input) => ipcRenderer.invoke('instructions:create', input),
  readInstruction: (instructionId: string) =>
    ipcRenderer.invoke('instructions:read', instructionId),
  saveInstruction: (instructionId: string, content: string) =>
    ipcRenderer.invoke('instructions:save', instructionId, content),
  setInstructionEnabled: (instructionId: string, enabled: boolean) =>
    ipcRenderer.invoke('instructions:setEnabled', instructionId, enabled),
  deleteInstruction: (instructionId: string) =>
    ipcRenderer.invoke('instructions:delete', instructionId),
  createAgent: (input) => ipcRenderer.invoke('agents:create', input),
  readAgent: (agentId: string) => ipcRenderer.invoke('agents:read', agentId),
  saveAgent: (agentId: string, content: string) =>
    ipcRenderer.invoke('agents:save', agentId, content),
  setAgentEnabled: (agentId: string, enabled: boolean) =>
    ipcRenderer.invoke('agents:setEnabled', agentId, enabled),
  deleteAgent: (agentId: string) => ipcRenderer.invoke('agents:delete', agentId),
  saveMcp: (entry: CanonicalMcpEntry) => ipcRenderer.invoke('mcps:save', entry),
  deleteMcp: (serverId: string) => ipcRenderer.invoke('mcps:delete', serverId),

  listRepos: () => ipcRenderer.invoke('repos:list'),
  cloneRepo: (repoUrl: string, customSlug?: string) =>
    ipcRenderer.invoke('repos:clone', repoUrl, customSlug),
  checkRepoUpdates: (slug: string) => ipcRenderer.invoke('repos:checkUpdates', slug),
  pullRepo: (slug: string) => ipcRenderer.invoke('repos:pull', slug),
  setRepoSkillEnabled: (slug, relativePath, skillName, enabled) =>
    ipcRenderer.invoke('repos:setSkillEnabled', slug, relativePath, skillName, enabled),
  removeRepo: (slug: string) => ipcRenderer.invoke('repos:remove', slug),

  listPluginRepos: () => ipcRenderer.invoke('pluginRepos:list'),
  clonePluginRepo: (repoUrl: string, customSlug?: string) =>
    ipcRenderer.invoke('pluginRepos:clone', repoUrl, customSlug),
  checkPluginRepoUpdates: (slug: string) => ipcRenderer.invoke('pluginRepos:checkUpdates', slug),
  pullPluginRepo: (slug: string) => ipcRenderer.invoke('pluginRepos:pull', slug),
  setRepoPluginEnabled: (slug, relativePath, pluginName, enabled) =>
    ipcRenderer.invoke('pluginRepos:setPluginEnabled', slug, relativePath, pluginName, enabled),
  removePluginRepo: (slug: string) => ipcRenderer.invoke('pluginRepos:remove', slug),
  setPluginEnabled: (pluginId: string, enabled: boolean) =>
    ipcRenderer.invoke('plugins:setEnabled', pluginId, enabled),
  deletePlugin: (pluginId: string) => ipcRenderer.invoke('plugins:delete', pluginId),

  getConfigRepoStatus: () => ipcRenderer.invoke('configRepo:status'),
  portableSync: (request) => ipcRenderer.invoke('configRepo:portableSync', request),
  portableCheckoutMigration: (token) => ipcRenderer.invoke('configRepo:portableCheckoutMigration', token),
  publishConfig: () => ipcRenderer.invoke('configRepo:publish'),
  syncConfigManifest: () => ipcRenderer.invoke('configRepo:syncManifest'),
  restoreConfigSources: () => ipcRenderer.invoke('configRepo:restore'),
  cloneConfigRepo: (repoUrl: string) => ipcRenderer.invoke('configRepo:clone', repoUrl),
  switchConfigRepo: (repoUrl: string) => ipcRenderer.invoke('configRepo:switch', repoUrl),
  pullConfigRepo: () => ipcRenderer.invoke('configRepo:pull'),

  getUpdateState: () => ipcRenderer.invoke('update:getState'),
  checkForAppUpdates: () => ipcRenderer.invoke('update:check'),
  downloadAppUpdate: () => ipcRenderer.invoke('update:download'),
  installAppUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStateChanged: (callback: (state: AppUpdateState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppUpdateState): void => {
      callback(state)
    }
    ipcRenderer.on('update:state', listener)
    return () => {
      ipcRenderer.removeListener('update:state', listener)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
