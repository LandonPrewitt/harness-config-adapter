import { readAssetGroups, writeAssetGroups } from './assetGroupsStore'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
import { getDefaultCentralRoot } from './sources/localAssets'
import { autoAssignRepoAssetToGroup, unassignAssetFromGroups } from '../core/groups/autoGroup'
import type {
  AppearanceStyle,
  AppSettings,
  AssetGroupSection,
  CustomHarnessDefinition,
  SectionGroupsConfig,
  ViewDensity
} from '../shared/ipc'

const SETTINGS_FILENAME = 'adapter-settings.json'

type LocalSettings = Partial<AppSettings> & {
  viewDensity?: unknown
  appearanceStyle?: unknown
  /**
   * 'pending' from the moment setup is finished for the first time until the guided tour appears,
   * then 'shown'. Profiles that finished setup before the tour existed have neither, so the tour
   * never opens by itself for them.
   */
  onboardingTour?: unknown
}

let pendingWrite: Promise<void> | undefined

export function pendingLocalSettingsWrite(): Promise<void> | undefined {
  return pendingWrite
}

function queueSettingsWrite<T>(write: () => Promise<T>): Promise<T> {
  const result = (pendingWrite ?? Promise.resolve()).then(write)
  const settled = result.then(() => {}, () => {})
  pendingWrite = settled
  void settled.then(() => {
    if (pendingWrite === settled) pendingWrite = undefined
  })
  return result
}

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), SETTINGS_FILENAME)
}

async function readSettingsFile(): Promise<LocalSettings> {
  try {
    return (JSON.parse(await fs.readFile(getSettingsPath(), 'utf8')) as LocalSettings | null) ?? {}
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
}

async function writeSettingsFile(settings: LocalSettings): Promise<void> {
  const file = getSettingsPath()
  const temporary = `${file}.${randomUUID()}.tmp`
  await fs.mkdir(path.dirname(file), { recursive: true })
  try {
    await fs.writeFile(temporary, JSON.stringify(settings, null, 2) + '\n', { flag: 'wx', flush: true })
    await fs.rename(temporary, file)
  } finally {
    await fs.rm(temporary, { force: true })
  }
}

function parseViewDensity(value: unknown): ViewDensity | undefined {
  if (value === 'compact' || value === 'normal' || value === 'expanded') return value
}

export function getViewDensitySetting(legacyValue: unknown): Promise<ViewDensity> {
  return queueSettingsWrite(async () => {
    const settings = await readSettingsFile()
    const saved = parseViewDensity(settings.viewDensity)
    if (saved) return saved
    const legacy = parseViewDensity(legacyValue)
    if (legacy) await writeSettingsFile({ ...settings, viewDensity: legacy })
    return legacy ?? 'normal'
  })
}

export async function setViewDensitySetting(value: unknown): Promise<void> {
  const viewDensity = parseViewDensity(value)
  if (!viewDensity) throw new Error('Invalid view density.')
  return queueSettingsWrite(async () => {
    const settings = await readSettingsFile()
    if (settings.viewDensity !== viewDensity) await writeSettingsFile({ ...settings, viewDensity })
  })
}

function parseAppearanceStyle(value: unknown): AppearanceStyle | undefined {
  if (value === 'classic' || value === 'tabular') return value
}

export function getAppearanceStyleSetting(): Promise<AppearanceStyle> {
  return queueSettingsWrite(async () => {
    const settings = await readSettingsFile()
    return parseAppearanceStyle(settings.appearanceStyle) ?? 'classic'
  })
}

export async function setAppearanceStyleSetting(value: unknown): Promise<void> {
  const appearanceStyle = parseAppearanceStyle(value)
  if (!appearanceStyle) throw new Error('Invalid appearance style.')
  return queueSettingsWrite(async () => {
    const settings = await readSettingsFile()
    if (settings.appearanceStyle !== appearanceStyle) {
      await writeSettingsFile({ ...settings, appearanceStyle })
    }
  })
}

function parseOnboardingTour(value: unknown): 'pending' | 'shown' | undefined {
  if (value === 'pending' || value === 'shown') return value
}

export async function completeOnboardingSetting(): Promise<AppSettings> {
  const current = await loadSettings()
  await queueSettingsWrite(async () => {
    const settings = await readSettingsFile()
    if (settings.onboardingCompleted || parseOnboardingTour(settings.onboardingTour)) return
    await writeSettingsFile({ ...settings, onboardingTour: 'pending' })
  })
  return saveSettings({ ...current, onboardingCompleted: true })
}

/** Returns true once per profile, after saving that the tour appeared. */
export function claimOnboardingTourSetting(): Promise<boolean> {
  return queueSettingsWrite(async () => {
    const settings = await readSettingsFile()
    if (!settings.onboardingCompleted || settings.onboardingTour !== 'pending') return false
    await writeSettingsFile({ ...settings, onboardingTour: 'shown' })
    return true
  })
}

function defaultSettings(): AppSettings {
  return {
    centralRoot: getDefaultCentralRoot(),
    isCustomCentralRoot: false,
    onboardingCompleted: false,
    autoSyncOnToggle: true,
    portableEnableState: true,
    enabledHarnesses: {},
    customHarnesses: [],
    ignoredDiscoveredIds: [],
    assetGroups: {}
  }
}

async function loadLocalSettings(): Promise<AppSettings> {
  try {
    const parsed = await readSettingsFile()
    const defaultRoot = getDefaultCentralRoot()
    const centralRoot = parsed.centralRoot?.trim() || defaultRoot
    return {
      centralRoot,
      isCustomCentralRoot:
        path.resolve(centralRoot).toLowerCase() !== path.resolve(defaultRoot).toLowerCase(),
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
      autoSyncOnToggle: parsed.autoSyncOnToggle ?? true,
      portableEnableState: parsed.portableEnableState !== false,
      enabledHarnesses: parsed.enabledHarnesses ?? {},
      customHarnesses: parsed.customHarnesses ?? [],
      ignoredDiscoveredIds: Array.isArray(parsed.ignoredDiscoveredIds)
        ? parsed.ignoredDiscoveredIds
        : [],
      assetGroups:
        parsed.assetGroups && typeof parsed.assetGroups === 'object'
          ? parsed.assetGroups
          : {}
    }
  } catch {
    return defaultSettings()
  }
}

export async function loadSettings(): Promise<AppSettings> {
  const settings = await loadLocalSettings()
  const assetGroups = await readAssetGroups(settings.centralRoot)
  return assetGroups ? { ...settings, assetGroups } : settings
}

async function saveGroups(settings: AppSettings): Promise<AppSettings> {
  await writeAssetGroups(settings)
  return saveSettings(settings)
}

export function saveSettings(settings: AppSettings): Promise<AppSettings> {
  return queueSettingsWrite(async () => {
    const current = await readSettingsFile()
    await writeSettingsFile({
      ...settings,
      viewDensity: parseViewDensity(current.viewDensity),
      appearanceStyle: parseAppearanceStyle(current.appearanceStyle),
      onboardingTour: parseOnboardingTour(current.onboardingTour)
    })
    return settings
  })
}

export async function updateCentralRootSetting(newRoot: string | null): Promise<AppSettings> {
  const current = await loadLocalSettings()
  const defaultRoot = getDefaultCentralRoot()
  const resolved = newRoot?.trim() ? path.resolve(newRoot.trim()) : defaultRoot
  const next: AppSettings = {
    ...current,
    centralRoot: resolved,
    isCustomCentralRoot:
      path.resolve(resolved).toLowerCase() !== path.resolve(defaultRoot).toLowerCase()
  }
  await saveSettings(next)
  return loadSettings()
}

export async function setAutoSyncOnToggleSetting(enabled: boolean): Promise<AppSettings> {
  const current = await loadSettings()
  return saveSettings({ ...current, autoSyncOnToggle: enabled })
}
export async function setPortableEnableStateSetting(enabled: boolean): Promise<AppSettings> {
  const current = await loadLocalSettings()
  await saveSettings({ ...current, portableEnableState: enabled })
  return loadSettings()
}

export async function setDiscoveredIgnoredSetting(
  assetId: string,
  ignored: boolean
): Promise<AppSettings> {
  return setDiscoveredIgnoredBatchSetting([assetId], ignored)
}

export async function setDiscoveredIgnoredBatchSetting(
  assetIds: string[],
  ignored: boolean
): Promise<AppSettings> {
  const current = await loadSettings()
  const existing = new Set(current.ignoredDiscoveredIds ?? [])
  for (const assetId of assetIds) {
    if (ignored) existing.add(assetId)
    else existing.delete(assetId)
  }
  return saveSettings({
    ...current,
    ignoredDiscoveredIds: Array.from(existing)
  })
}

export async function saveSectionGroupsSetting(
  section: AssetGroupSection,
  config: SectionGroupsConfig
): Promise<AppSettings> {
  const current = await loadSettings()
  return saveGroups({
    ...current,
    assetGroups: {
      ...(current.assetGroups ?? {}),
      [section]: {
        groups: Array.isArray(config.groups) ? config.groups : [],
        assignments:
          config.assignments && typeof config.assignments === 'object'
            ? config.assignments
            : {}
      }
    }
  })
}

export async function autoAssignRepoAssetSetting(
  section: AssetGroupSection,
  repoSlug: string,
  assetId: string,
  siblingAssetIds: readonly string[] = []
): Promise<AppSettings> {
  const current = await loadSettings()
  const nextSection = autoAssignRepoAssetToGroup(
    current.assetGroups?.[section],
    repoSlug,
    assetId,
    siblingAssetIds
  )
  return saveGroups({
    ...current,
    assetGroups: {
      ...(current.assetGroups ?? {}),
      [section]: nextSection
    }
  })
}

export async function unassignRepoAssetSetting(
  section: AssetGroupSection,
  assetId: string
): Promise<AppSettings> {
  const current = await loadSettings()
  const nextSection = unassignAssetFromGroups(current.assetGroups?.[section], assetId)
  return saveGroups({
    ...current,
    assetGroups: {
      ...(current.assetGroups ?? {}),
      [section]: nextSection
    }
  })
}

export async function setHarnessEnabledSetting(
  harnessId: string,
  enabled: boolean
): Promise<AppSettings> {
  const current = await loadSettings()
  return saveSettings({
    ...current,
    enabledHarnesses: {
      ...current.enabledHarnesses,
      [harnessId]: enabled
    }
  })
}

export async function addCustomHarnessSetting(
  def: Omit<CustomHarnessDefinition, 'id'>
): Promise<AppSettings> {
  const current = await loadSettings()
  const slug = def.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const id = `custom-${slug || Date.now()}`
  const entry: CustomHarnessDefinition = {
    id,
    name: def.name.trim(),
    skillsPath: path.resolve(def.skillsPath.trim()),
    mcpConfigPath: def.mcpConfigPath?.trim() ? path.resolve(def.mcpConfigPath.trim()) : undefined,
    mcpFormat: def.mcpFormat ?? (def.mcpConfigPath?.trim() ? 'mcpServers-json' : 'none'),
    instructionsPath: def.instructionsPath?.trim()
      ? path.resolve(def.instructionsPath.trim())
      : undefined,
    agentsPath: def.agentsPath?.trim() ? path.resolve(def.agentsPath.trim()) : undefined,
    pluginsPath: def.pluginsPath?.trim() ? path.resolve(def.pluginsPath.trim()) : undefined
  }
  const filtered = current.customHarnesses.filter((h) => h.id !== id)
  return saveSettings({
    ...current,
    customHarnesses: [...filtered, entry],
    enabledHarnesses: {
      ...current.enabledHarnesses,
      [id]: true
    }
  })
}

export async function removeCustomHarnessSetting(harnessId: string): Promise<AppSettings> {
  const current = await loadSettings()
  const nextEnabled = { ...current.enabledHarnesses }
  delete nextEnabled[harnessId]
  return saveSettings({
    ...current,
    customHarnesses: current.customHarnesses.filter((h) => h.id !== harnessId),
    enabledHarnesses: nextEnabled
  })
}
