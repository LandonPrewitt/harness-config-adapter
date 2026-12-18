import { readAssetGroups, writeAssetGroups } from './assetGroupsStore'
import fs from 'node:fs/promises'
import path from 'node:path'
import { app } from 'electron'
import { getDefaultCentralRoot } from './sources/localAssets'
import { autoAssignRepoAssetToGroup, unassignAssetFromGroups } from '../core/groups/autoGroup'
import type {
  AppSettings,
  AssetGroupSection,
  CustomHarnessDefinition,
  SectionGroupsConfig
} from '../shared/ipc'

const SETTINGS_FILENAME = 'adapter-settings.json'

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), SETTINGS_FILENAME)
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
  const settingsPath = getSettingsPath()
  try {
    const raw = await fs.readFile(settingsPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<AppSettings>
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

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const settingsPath = getSettingsPath()
  await fs.mkdir(path.dirname(settingsPath), { recursive: true })
  await fs.writeFile(settingsPath, JSON.stringify(settings, null, 2) + '\n', 'utf8')
  return settings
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
