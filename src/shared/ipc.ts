import type { AgentBuilderConfig } from './agentBuilder'
import type {
  ConfigRepoStatus,
  ConfigRepoSyncResult,
  ConfigRestoreResult,
  ConfigSourcesManifest
} from '../main/sources/configManifest'
import type {
  ClonedSourceRepo,
  DiscoveredRepoSkill,
  RepoPullResult,
  RepoUpdateCheckResult
} from '../main/sources/gitSources'
import type {
  CanonicalMcpEntry,
  CentralSkillSummary,
  SkillFileEntry
} from '../main/sources/localAssets'
import type {
  CentralPluginSummary,
  ClonedPluginRepo,
  DiscoveredRepoPlugin,
  PluginFormat,
  PluginRepoPullResult
} from '../main/sources/pluginsStore'

export type {
  AgentBuilderConfig,
  ConfigRepoStatus,
  ConfigRepoSyncResult,
  ConfigRestoreResult,
  ConfigSourcesManifest,
  ClonedSourceRepo,
  DiscoveredRepoSkill,
  RepoPullResult,
  RepoUpdateCheckResult,
  CanonicalMcpEntry,
  CentralSkillSummary,
  SkillFileEntry,
  CentralPluginSummary,
  ClonedPluginRepo,
  DiscoveredRepoPlugin,
  PluginFormat,
  PluginRepoPullResult
}

export type PluginFormatKind = PluginFormat | 'none'

export type HarnessCategory = 'cli' | 'ide' | 'extension' | 'custom'
export type McpFormatKind =
  | 'mcpServers-json'
  | 'vscode-servers-json'
  | 'opencode-mcp-json'
  | 'zed-context-servers-json'
  | 'codex-toml'
  | 'goose-yaml'
  | 'kilo-jsonc'
  | 'none'

export interface CustomHarnessDefinition {
  id: string
  name: string
  skillsPath: string
  mcpConfigPath?: string
  mcpFormat?: McpFormatKind
  instructionsPath?: string
  agentsPath?: string
  pluginsPath?: string
  pluginFormat?: PluginFormatKind
}

export type AssetGroupSection = 'skills' | 'instructions' | 'agents' | 'mcps' | 'plugins'

export interface AssetGroup {
  id: string
  name: string
  parentId: string | null
}

export interface SectionGroupsConfig {
  groups: AssetGroup[]
  assignments: Record<string, string>
}

export interface AppSettings {
  centralRoot: string
  isCustomCentralRoot: boolean
  onboardingCompleted: boolean
  autoSyncOnToggle?: boolean
  portableEnableState?: boolean
  enabledHarnesses: Record<string, boolean>
  customHarnesses: CustomHarnessDefinition[]
  ignoredDiscoveredIds?: string[]
  assetGroups?: Partial<Record<AssetGroupSection, SectionGroupsConfig>>
}

export type HarnessVersionStatus =
  | 'supported'
  | 'older'
  | 'much-older'
  | 'newer'
  | 'much-newer'
  | 'unknown'

export interface HarnessVersionInfo {
  installedVersion?: string
  supportedRange?: string
  status: HarnessVersionStatus
  message?: string
  detectedVia?: 'cli' | 'app-metadata' | 'extension'
  checkedAt: string
}

export interface HarnessStatus {
  id: string
  name: string
  category: HarnessCategory
  detected: boolean
  enabled: boolean
  configRootPath?: string
  skillsPath: string
  mcpConfigPath?: string
  mcpFormat: McpFormatKind
  instructionsPath?: string
  agentsPath?: string
  pluginsPath?: string
  pluginFormat?: PluginFormatKind
  usesNativeAgentsDir: boolean
  copySkills?: boolean
  existingSkillCount: number
  existingMcpCount: number
  syncedSkillCount: number
  conflictCount: number
  isCustom?: boolean
  versionInfo?: HarnessVersionInfo
}

export type SyncItemKind = 'skill' | 'mcp' | 'instruction' | 'agent' | 'plugin'
export type DiscoveredAssetKind = 'skill' | 'mcp' | 'instruction' | 'agent' | 'plugin'
export type SyncItemAction = 'create' | 'update' | 'unchanged' | 'conflict' | 'remove' | 'skip'
export type ConflictResolutionAction = 'backup-and-replace' | 'adopt' | 'ignore'
export type TransferMode = 'move-and-link' | 'copy-keep-original'

export interface InstructionFileSummary {
  id: string
  filename: string
  title: string
  enabled: boolean
  filePath: string
}

export interface AgentFileSummary {
  id: string
  filename: string
  name: string
  description: string
  enabled: boolean
  filePath: string
  builder?: AgentBuilderConfig
}

export interface DiscoveredHarnessAsset {
  id: string
  harnessId: string
  harnessName: string
  kind: DiscoveredAssetKind
  assetId: string
  displayName: string
  description: string
  sourcePath: string
  alreadyInCentral: boolean
  isSymlink: boolean
  detail?: string
  canImport: boolean
  canReplace?: boolean
  deletionToken?: string
  conflictId?: string
  duplicateHarnesses?: string[]
  isBuiltIn?: boolean
  builtInReason?: string
  ignored?: boolean
}

export interface SyncPlanItem {
  id: string
  harnessId: string
  harnessName: string
  kind: SyncItemKind
  assetId: string
  action: SyncItemAction
  reason: string
  targetPath: string
  sourcePath?: string
}

export interface ConflictItem {
  id: string
  harnessId: string
  harnessName: string
  kind: SyncItemKind
  assetId: string
  targetPath: string
  reason: string
}

export interface HarnessCompatibilityNote {
  harnessId: string
  harnessName: string
  status: 'unsupported'
  reason: string
}

export type PluginHarnessConfigState = HarnessCompatibilityNote | (
  Omit<HarnessCompatibilityNote, 'status'> & {
    status: 'configured' | 'needs-setup' | 'outdated' | 'conflict' | 'skipped' | 'cleanup'
  }
)

export interface ScanResult {
  centralRoot: string
  platform: NodeJS.Platform
  harnesses: HarnessStatus[]
  skills: CentralSkillSummary[]
  disabledSkills?: CentralSkillSummary[]
  instructions?: InstructionFileSummary[]
  agents?: AgentFileSummary[]
  mcps: CanonicalMcpEntry[]
  mcpCompatibility?: Array<HarnessCompatibilityNote & { assetId: string }>
  repos: ClonedSourceRepo[]
  plugins?: CentralPluginSummary[]
  disabledPlugins?: CentralPluginSummary[]
  pluginRepos?: ClonedPluginRepo[]
  conflicts: ConflictItem[]
  discoveredAssets?: DiscoveredHarnessAsset[]
  scannedAt: string
}

export interface SyncPlanPreview {
  planId: string
  createdAt: string
  items: SyncPlanItem[]
  conflicts: ConflictItem[]
  summary: {
    toCreate: number
    toUpdate: number
    unchanged: number
    conflicts: number
  }
}

export interface SyncApplyResult {
  planId: string
  applied: number
  unchanged: number
  conflicts: ConflictItem[]
  errors: Array<{ itemId: string; message: string }>
  warnings: string[]
}

export interface ScanOptions {
  refreshVersions?: boolean
}

export type ViewDensity = 'compact' | 'normal' | 'expanded'
export type AppearanceStyle = 'classic' | 'tabular'

export interface AdapterApi {
  platform: NodeJS.Platform
  whenStartupWindowShown: () => Promise<void>

  // Settings & onboarding
  getSettings: () => Promise<AppSettings>
  getViewDensity: (legacyValue: string | null) => Promise<ViewDensity>
  setViewDensity: (density: ViewDensity) => Promise<void>
  getAppearanceStyle: () => Promise<AppearanceStyle>
  setAppearanceStyle: (style: AppearanceStyle) => Promise<void>
  updateCentralRoot: (newRoot: string | null) => Promise<AppSettings>
  pickDirectory: () => Promise<string | null>
  completeOnboarding: () => Promise<AppSettings>
  /** True only the first time, right after setup. Saves that the guided tour appeared. */
  claimOnboardingTour: () => Promise<boolean>
  setAutoSyncOnToggle: (enabled: boolean) => Promise<AppSettings>
  setPortableEnableState: (enabled: boolean) => Promise<AppSettings>
  setDiscoveredIgnored: (assetId: string, ignored: boolean) => Promise<AppSettings>
  setDiscoveredIgnoredBatch: (assetIds: string[], ignored: boolean) => Promise<AppSettings>
  saveSectionGroups: (
    section: AssetGroupSection,
    config: SectionGroupsConfig
  ) => Promise<AppSettings>
  setHarnessEnabled: (harnessId: string, enabled: boolean) => Promise<AppSettings>
  addCustomHarness: (def: Omit<CustomHarnessDefinition, 'id'>) => Promise<AppSettings>
  removeCustomHarness: (harnessId: string) => Promise<AppSettings>
  openPathInExplorer: (targetPath: string) => Promise<void>
  openExternalUrl: (url: string, kind?: 'git' | 'web') => Promise<void>

  // Core sync engine (aligned with Astra's IPC contract)
  scan: (options?: ScanOptions) => Promise<ScanResult>
  planSync: () => Promise<SyncPlanPreview>
  applySync: (planId: string) => Promise<SyncApplyResult>
  resolveConflict: (
    conflictId: string,
    action: ConflictResolutionAction
  ) => Promise<{ ok: boolean; message: string; backupPath?: string }>

  // Local skills & canonical MCPs
  importDiscoveredAsset: (
    assetId: string,
    mode?: TransferMode
  ) => Promise<{ ok: boolean; message: string }>
  deleteDiscoveredAsset: (assetId: string, token: string) => Promise<{ message: string; backupPath: string }>
  replaceDuplicateAsset: (
    assetId: string
  ) => Promise<{ ok: boolean; message: string; backupPath?: string }>
  createSkill: (input: {
    name: string
    description: string
    instructions: string
  }) => Promise<CentralSkillSummary>
  readSkill: (skillId: string) => Promise<string>
  saveSkill: (skillId: string, content: string) => Promise<void>
  readSkillFile: (skillId: string, relativePath: string) => Promise<string>
  saveSkillFile: (skillId: string, relativePath: string, content: string) => Promise<void>
  setSkillEnabled: (skillId: string, enabled: boolean) => Promise<void>
  deleteSkill: (skillId: string) => Promise<void>
  createInstruction: (input: { name: string; content: string }) => Promise<InstructionFileSummary>
  readInstruction: (instructionId: string) => Promise<string>
  saveInstruction: (instructionId: string, content: string) => Promise<void>
  setInstructionEnabled: (instructionId: string, enabled: boolean) => Promise<void>
  deleteInstruction: (instructionId: string) => Promise<void>
  createAgent: (input: {
    name: string
    description: string
    content: string
    builder?: AgentBuilderConfig
  }) => Promise<AgentFileSummary>
  readAgent: (agentId: string) => Promise<string>
  saveAgent: (agentId: string, content: string) => Promise<void>
  setAgentEnabled: (agentId: string, enabled: boolean) => Promise<void>
  deleteAgent: (agentId: string) => Promise<void>
  saveMcp: (entry: CanonicalMcpEntry) => Promise<CanonicalMcpEntry[]>
  deleteMcp: (serverId: string) => Promise<CanonicalMcpEntry[]>

  // Git .sources/ repo manager
  listRepos: () => Promise<ClonedSourceRepo[]>
  cloneRepo: (repoUrl: string, customSlug?: string) => Promise<ClonedSourceRepo>
  checkRepoUpdates: (slug: string) => Promise<RepoUpdateCheckResult>
  pullRepo: (slug: string) => Promise<RepoPullResult>
  setRepoSkillEnabled: (
    slug: string,
    relativePath: string,
    skillName: string,
    enabled: boolean
  ) => Promise<DiscoveredRepoSkill[]>
  removeRepo: (slug: string) => Promise<void>

  // Central plugins & Git .plugin-sources/ repo manager
  listPluginRepos: () => Promise<ClonedPluginRepo[]>
  clonePluginRepo: (repoUrl: string, customSlug?: string) => Promise<ClonedPluginRepo>
  checkPluginRepoUpdates: (slug: string) => Promise<RepoUpdateCheckResult>
  pullPluginRepo: (slug: string) => Promise<PluginRepoPullResult>
  setRepoPluginEnabled: (
    slug: string,
    relativePath: string,
    pluginName: string,
    enabled: boolean
  ) => Promise<DiscoveredRepoPlugin[]>
  removePluginRepo: (slug: string) => Promise<void>
  setPluginEnabled: (pluginId: string, enabled: boolean) => Promise<void>
  deletePlugin: (pluginId: string) => Promise<void>

  // Portable config manifest & Git repo sync
  getConfigRepoStatus: () => Promise<ConfigRepoStatus>
  portableSync: (request: PortableSyncRequest) => Promise<PortableSyncState>
  publishConfig: () => Promise<{ ok: boolean; message: string }>
  syncConfigManifest: () => Promise<{ ok: boolean; message: string }>
  restoreConfigSources: () => Promise<ConfigRepoSyncResult>
  cloneConfigRepo: (repoUrl: string) => Promise<ConfigRepoSyncResult>
  /** Replaces the connected configuration repository, backing up the current one first. */
  switchConfigRepo: (repoUrl: string) => Promise<ConfigRepoSyncResult>
  pullConfigRepo: () => Promise<ConfigRepoSyncResult>

  // In-app auto-updater
  getUpdateState: () => Promise<AppUpdateState>
  checkForAppUpdates: () => Promise<AppUpdateState>
  downloadAppUpdate: () => Promise<AppUpdateState>
  installAppUpdate: () => Promise<void>
  onUpdateStateChanged: (callback: (state: AppUpdateState) => void) => () => void
}

export type AppUpdateStatus =
  | 'idle'
  | 'unsupported'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface AppUpdateState {
  status: AppUpdateStatus
  currentVersion: string
  availableVersion?: string
  releaseNotes?: string
  downloadPercent?: number
  message?: string
  isPackaged: boolean
}

export type PortableFileChange = {
  path: string
  status: 'added' | 'modified' | 'removed'
  localPath?: string
}


export type PortableSyncState = {
  status: 'disconnected' | 'current' | 'push' | 'pull' | 'review' | 'conflict' | 'restore' | 'error'
  message: string
  lastSync: number | null
  checkedAt?: number
  hasLocalGitChanges?: boolean
  approvalExpired?: true
  local: string[]
  remote: string[]
  localChanges: PortableFileChange[]
  remoteChanges: PortableFileChange[]
  conflicts: Array<{ path: string; local: string | null; remote: string | null; editable: boolean }>
  token: string
  applied?: boolean
}

export type PortableSyncRequest = {
  action: 'check' | 'push' | 'pull' | 'review' | 'resolve' | 'restore'
  token?: string
  resolutions?: Record<string, { choice: 'local' | 'remote' | 'manual'; content?: string }>
}
