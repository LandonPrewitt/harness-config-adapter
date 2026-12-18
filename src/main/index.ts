import { exclusive, portableSync, syncRunning } from './sources/portableSync'
import { isManagedCheckout, portableCheckoutMigration, portableRepository } from './sources/portableCheckout'
import { exportConfig, publishConfig } from './sources/publishConfig'
import { locateInFileManager } from './fileManager'
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { normalizeGitRepoWebUrl } from '../shared/gitUrl'
import {
  addCustomHarnessSetting,
  autoAssignRepoAssetSetting,
  getAppearanceStyleSetting,
  getViewDensitySetting,
  loadSettings,
  pendingLocalSettingsWrite,
  removeCustomHarnessSetting,
  saveSectionGroupsSetting,
  saveSettings,
  setAppearanceStyleSetting,
  setAutoSyncOnToggleSetting,
  setDiscoveredIgnoredBatchSetting,
  setDiscoveredIgnoredSetting,
  setHarnessEnabledSetting,
  setPortableEnableStateSetting,
  setViewDensitySetting,
  unassignRepoAssetSetting,
  updateCentralRootSetting
} from './settingsStore'
import {
  runApplySync,
  runPlanSync,
  runResolveConflict,
  runScanAnd,
  withFreshScan
} from './syncBridge'
import {
  cloneConfigRepo,
  getConfigRepoStatus,
  portableRemote,
  pullConfigRepo,
  restoreFromManifest,
  switchConfigRepo
} from './sources/configManifest'
import {
  deleteDiscoveredAsset,
  discoverExternalAssets,
  importDiscoveredAsset,
  replaceDuplicateAsset
} from './sources/discoveredAssets'
import {
  checkRepositoryUpdates,
  cloneRepository,
  fetchAndPullRepository,
  listRepositories,
  removeRepository,
  setRepoSkillEnabled
} from './sources/gitSources'
import {
  createAgent,
  deleteAgent,
  listAgents,
  readAgent,
  saveAgent,
  setAgentEnabled
} from './sources/agentsStore'
import {
  createInstruction,
  deleteInstruction,
  listInstructions,
  readInstruction,
  saveInstruction,
  setInstructionEnabled
} from './sources/instructionsStore'
import {
  createLocalSkill,
  deleteCanonicalMcp,
  deleteCentralSkill,
  ensureCentralRoot,
  listDisabledSkills,
  readSkillFile,
  readSkillMarkdown,
  saveCanonicalMcp,
  saveSkillFile,
  saveSkillMarkdown,
  setSkillEnabled
} from './sources/localAssets'
import {
  checkPluginRepoUpdates,
  clonePluginRepo,
  deleteCentralPlugin,
  listDisabledPlugins,
  listPluginRepos,
  pullPluginRepo,
  removePluginRepo,
  setCentralPluginEnabled,
  setRepoPluginEnabled
} from './sources/pluginsStore'
import {
  checkForAppUpdates,
  downloadAppUpdate,
  getAppUpdateState,
  initAppUpdater,
  installAppUpdate
} from './updater'
import type {
  AssetGroupSection,
  CanonicalMcpEntry,
  ConflictResolutionAction,
  CustomHarnessDefinition,
  ScanOptions,
  SectionGroupsConfig,
  TransferMode
} from '../shared/ipc'

function createWindow(): void {
  const win = new BrowserWindow({
    show: false,
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0b0e14',
    icon: path.join(__dirname, '../../assets/icon.png'),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 14 } : undefined,
    title: 'Harness Config Adapter',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  const firstShow = new Promise<void>(resolve => win.once('show', () => resolve()))
  win.webContents.ipc.handle('startup:window-shown', () => firstShow)
  win.once('ready-to-show', () => win.show())

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function registerIpcHandlers(): void {
  // Settings & onboarding
  ipcMain.handle('settings:get', async () => loadSettings())
  ipcMain.handle('settings:getViewDensity', (_e, legacyValue: unknown) =>
    getViewDensitySetting(legacyValue)
  )
  ipcMain.handle('settings:setViewDensity', (_e, value: unknown) => setViewDensitySetting(value))
  ipcMain.handle('settings:getAppearanceStyle', () => getAppearanceStyleSetting())
  ipcMain.handle('settings:setAppearanceStyle', (_e, value: unknown) =>
    setAppearanceStyleSetting(value)
  )

  ipcMain.handle('settings:updateCentralRoot', async (_e, newRoot: string | null) => {
    const updated = await exclusive(async () => {
      if (newRoot?.trim() && await isManagedCheckout(newRoot.trim())) {
        throw new Error('Choose a live configuration directory instead of the managed Git checkout.')
      }
      const settings = await updateCentralRootSetting(newRoot)
      await ensureCentralRoot(settings.centralRoot)
      return settings
    }, null)
    if (!updated) throw new Error(syncRunning)
    return updated
  })

  ipcMain.handle('settings:pickDirectory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle('settings:completeOnboarding', async () => {
    const current = await loadSettings()
    await ensureCentralRoot(current.centralRoot)
    return saveSettings({ ...current, onboardingCompleted: true })
  })

  ipcMain.handle('settings:setAutoSyncOnToggle', async (_e, enabled: boolean) => {
    return setAutoSyncOnToggleSetting(enabled)
  })
  ipcMain.handle('settings:setPortableEnableState', async (_e, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw new Error('Choose whether to sync enable states.')
    const saved = await exclusive(() => setPortableEnableStateSetting(enabled), null)
    if (!saved) throw new Error(syncRunning)
    return saved
  })

  ipcMain.handle('settings:setDiscoveredIgnored', async (_e, assetId: string, ignored: boolean) => {
    return setDiscoveredIgnoredSetting(assetId, ignored)
  })

  ipcMain.handle(
    'settings:setDiscoveredIgnoredBatch',
    async (_e, assetIds: string[], ignored: boolean) => {
      return setDiscoveredIgnoredBatchSetting(assetIds, ignored)
    }
  )

  ipcMain.handle(
    'settings:saveSectionGroups',
    async (_e, section: AssetGroupSection, config: SectionGroupsConfig) => {
      return saveSectionGroupsSetting(section, config)
    }
  )

  ipcMain.handle('settings:setHarnessEnabled', async (_e, harnessId: string, enabled: boolean) => {
    return setHarnessEnabledSetting(harnessId, enabled)
  })

  ipcMain.handle(
    'settings:addCustomHarness',
    async (_e, def: Omit<CustomHarnessDefinition, 'id'>) => {
      return addCustomHarnessSetting(def)
    }
  )

  ipcMain.handle('settings:removeCustomHarness', async (_e, harnessId: string) => {
    return removeCustomHarnessSetting(harnessId)
  })

  ipcMain.handle('system:openPath', async (_e, targetPath: string) => {
    const location = await locateInFileManager(targetPath)
    if (location.select) return shell.showItemInFolder(location.path)
    const error = await shell.openPath(location.path)
    if (error) throw new Error(error)
  })

  ipcMain.handle('shell:openExternalUrl', async (_e, rawUrl: string, kind = 'git') => {
    if (kind === 'web') {
      const url = new URL(rawUrl)
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Unsupported URL')
      url.username = ''
      url.password = ''
      return shell.openExternal(url.href)
    }
    if (typeof rawUrl !== 'string') return
    const safeUrl = normalizeGitRepoWebUrl(rawUrl)
    if (!safeUrl) return
    await shell.openExternal(safeUrl)
  })

  // Core sync engine
  ipcMain.handle('sync:scan', async (_e, options?: ScanOptions) => {
    const settings = await loadSettings()
    return runScanAnd(settings, options, async scan => {
      const [discoveredAssets, disabledSkills, instructions, agents, disabledPlugins, pluginRepos] =
        await Promise.all([
          discoverExternalAssets(scan, settings.ignoredDiscoveredIds ?? []),
          listDisabledSkills(settings.centralRoot),
          listInstructions(settings.centralRoot),
          listAgents(settings.centralRoot),
          listDisabledPlugins(settings.centralRoot),
          listPluginRepos(settings.centralRoot)
        ])
      return { ...scan, discoveredAssets, disabledSkills, instructions, agents, disabledPlugins, pluginRepos }
    })
  })

  ipcMain.handle('sync:plan', async () => {
    const settings = await loadSettings()
    return runPlanSync(settings)
  })

  ipcMain.handle('sync:apply', async (_e, planId: string) => {
    const settings = await loadSettings()
    return runApplySync(settings, planId)
  })

  ipcMain.handle(
    'sync:resolveConflict',
    async (_e, conflictId: string, action: ConflictResolutionAction) => {
      const settings = await loadSettings()
      return runResolveConflict(settings, conflictId, action)
    }
  )

  // Local skills & canonical MCPs
  let pendingDiscoveryMutation = Promise.resolve()
  function mutateDiscovered<T>(operation: () => Promise<T>): Promise<T> {
    const result = pendingDiscoveryMutation.then(operation)
    pendingDiscoveryMutation = result.then(() => {}, () => {})
    return result
  }

  ipcMain.handle('assets:importDiscovered', (_e, assetId: string, mode?: TransferMode) =>
    mutateDiscovered(async () => importDiscoveredAsset((await loadSettings()).centralRoot, assetId, mode)))

  ipcMain.handle('assets:deleteDiscovered', (_e, assetId: string, token: string) =>
    mutateDiscovered(() => withFreshScan(loadSettings, scan => deleteDiscoveredAsset(scan, assetId, token))))

  ipcMain.handle('assets:replaceDuplicate', (_e, assetId: string) =>
    mutateDiscovered(async () => replaceDuplicateAsset(await loadSettings(), assetId)))

  ipcMain.handle(
    'skills:create',
    async (_e, input: { name: string; description: string; instructions: string }) => {
      const settings = await loadSettings()
      return createLocalSkill(settings.centralRoot, input)
    }
  )

  ipcMain.handle('skills:read', async (_e, skillId: string) => {
    const settings = await loadSettings()
    return readSkillMarkdown(settings.centralRoot, skillId)
  })

  ipcMain.handle('skills:save', async (_e, skillId: string, content: string) => {
    const settings = await loadSettings()
    return saveSkillMarkdown(settings.centralRoot, skillId, content)
  })

  ipcMain.handle('skills:readFile', async (_e, skillId: string, relativePath: string) => {
    const settings = await loadSettings()
    return readSkillFile(settings.centralRoot, skillId, relativePath)
  })

  ipcMain.handle(
    'skills:saveFile',
    async (_e, skillId: string, relativePath: string, content: string) => {
      const settings = await loadSettings()
      return saveSkillFile(settings.centralRoot, skillId, relativePath, content)
    }
  )

  ipcMain.handle('skills:setEnabled', async (_e, skillId: string, enabled: boolean) => {
    const settings = await loadSettings()
    return setSkillEnabled(settings.centralRoot, skillId, enabled)
  })

  ipcMain.handle('skills:delete', async (_e, skillId: string) => {
    const settings = await loadSettings()
    return deleteCentralSkill(settings.centralRoot, skillId)
  })

  // Modular global instructions
  ipcMain.handle('instructions:create', async (_e, input: { name: string; content: string }) => {
    const settings = await loadSettings()
    return createInstruction(settings.centralRoot, input)
  })

  ipcMain.handle('instructions:read', async (_e, instructionId: string) => {
    const settings = await loadSettings()
    return readInstruction(settings.centralRoot, instructionId)
  })

  ipcMain.handle('instructions:save', async (_e, instructionId: string, content: string) => {
    const settings = await loadSettings()
    return saveInstruction(settings.centralRoot, instructionId, content)
  })

  ipcMain.handle('instructions:setEnabled', async (_e, instructionId: string, enabled: boolean) => {
    const settings = await loadSettings()
    return setInstructionEnabled(settings.centralRoot, instructionId, enabled)
  })

  ipcMain.handle('instructions:delete', async (_e, instructionId: string) => {
    const settings = await loadSettings()
    return deleteInstruction(settings.centralRoot, instructionId)
  })

  // Agent configurations
  ipcMain.handle(
    'agents:create',
    async (_e, input: { name: string; description: string; content: string }) => {
      const settings = await loadSettings()
      return createAgent(settings.centralRoot, input)
    }
  )

  ipcMain.handle('agents:read', async (_e, agentId: string) => {
    const settings = await loadSettings()
    return readAgent(settings.centralRoot, agentId)
  })

  ipcMain.handle('agents:save', async (_e, agentId: string, content: string) => {
    const settings = await loadSettings()
    return saveAgent(settings.centralRoot, agentId, content)
  })

  ipcMain.handle('agents:setEnabled', async (_e, agentId: string, enabled: boolean) => {
    const settings = await loadSettings()
    return setAgentEnabled(settings.centralRoot, agentId, enabled)
  })

  ipcMain.handle('agents:delete', async (_e, agentId: string) => {
    const settings = await loadSettings()
    return deleteAgent(settings.centralRoot, agentId)
  })

  ipcMain.handle('mcps:save', async (_e, entry: CanonicalMcpEntry) => {
    const settings = await loadSettings()
    return saveCanonicalMcp(settings.centralRoot, entry)
  })

  ipcMain.handle('mcps:delete', async (_e, serverId: string) => {
    const settings = await loadSettings()
    return deleteCanonicalMcp(settings.centralRoot, serverId)
  })

  // Git .sources/ repo manager
  ipcMain.handle('repos:list', async () => {
    const settings = await loadSettings()
    return listRepositories(settings.centralRoot)
  })

  ipcMain.handle('repos:clone', async (_e, repoUrl: string, customSlug?: string) => {
    const settings = await loadSettings()
    return cloneRepository(settings.centralRoot, repoUrl, customSlug)
  })

  ipcMain.handle('repos:checkUpdates', async (_e, slug: string) => {
    const settings = await loadSettings()
    return checkRepositoryUpdates(settings.centralRoot, slug)
  })

  ipcMain.handle('repos:pull', async (_e, slug: string) => {
    const settings = await loadSettings()
    return fetchAndPullRepository(settings.centralRoot, slug)
  })

  ipcMain.handle(
    'repos:setSkillEnabled',
    async (_e, slug: string, relativePath: string, skillName: string, enabled: boolean) => {
      const settings = await loadSettings()
      const skills = await setRepoSkillEnabled(
        settings.centralRoot,
        slug,
        relativePath,
        skillName,
        enabled
      )
      if (enabled) {
        await autoAssignRepoAssetSetting(
          'skills',
          slug,
          skillName,
          skills.map((s) => s.skillName)
        )
      } else {
        await unassignRepoAssetSetting('skills', skillName)
      }
      return skills
    }
  )

  ipcMain.handle('repos:remove', async (_e, slug: string) => {
    const settings = await loadSettings()
    return removeRepository(settings.centralRoot, slug)
  })

  // Central plugins & Git .plugin-sources/ repo manager
  ipcMain.handle('pluginRepos:list', async () => {
    const settings = await loadSettings()
    return listPluginRepos(settings.centralRoot)
  })

  ipcMain.handle('pluginRepos:clone', async (_e, repoUrl: string, customSlug?: string) => {
    const settings = await loadSettings()
    return clonePluginRepo(settings.centralRoot, repoUrl, customSlug)
  })

  ipcMain.handle('pluginRepos:checkUpdates', async (_e, slug: string) => {
    const settings = await loadSettings()
    return checkPluginRepoUpdates(settings.centralRoot, slug)
  })

  ipcMain.handle('pluginRepos:pull', async (_e, slug: string) => {
    const settings = await loadSettings()
    return pullPluginRepo(settings.centralRoot, slug)
  })

  ipcMain.handle(
    'pluginRepos:setPluginEnabled',
    async (_e, slug: string, relativePath: string, pluginName: string, enabled: boolean) => {
      const settings = await loadSettings()
      const plugins = await setRepoPluginEnabled(
        settings.centralRoot,
        slug,
        relativePath,
        pluginName,
        enabled
      )
      if (enabled) {
        await autoAssignRepoAssetSetting(
          'plugins',
          slug,
          pluginName,
          plugins.map((p) => p.pluginName)
        )
      } else {
        await unassignRepoAssetSetting('plugins', pluginName)
      }
      return plugins
    }
  )

  ipcMain.handle('pluginRepos:remove', async (_e, slug: string) => {
    const settings = await loadSettings()
    return removePluginRepo(settings.centralRoot, slug)
  })

  ipcMain.handle('plugins:setEnabled', async (_e, pluginId: string, enabled: boolean) => {
    const settings = await loadSettings()
    return setCentralPluginEnabled(settings.centralRoot, pluginId, enabled)
  })

  ipcMain.handle('plugins:delete', async (_e, pluginId: string) => {
    const settings = await loadSettings()
    return deleteCentralPlugin(settings.centralRoot, pluginId)
  })

  // Portable config manifest & Git repo sync
  ipcMain.handle('configRepo:portableSync', (_event, request) => portableSync(loadSettings, request))
  ipcMain.handle('configRepo:portableCheckoutMigration', (_event, token?: unknown) => exclusive(async () => {
    try {
      if (token !== undefined && typeof token !== 'string') return { token: '', message: 'Review the move before confirming.' }
      const { centralRoot } = await loadSettings()
      const preview = await portableCheckoutMigration(centralRoot, token)
      return { ...preview, origin: preview.origin ? portableRemote(preview.origin) : undefined }
    } catch {
      return { token: '', message: 'Could not move the checkout. Check directory access and retry.' }
    }
  }, { token: '', message: syncRunning }))
  const runConfigRepoAction = async (action: 'push' | 'pull') => {
    const legacy = await exclusive(async () => {
      const settings = await loadSettings()
      if (settings.portableEnableState === false || (await portableRepository(settings.centralRoot)).separated) return null
      return action === 'push' ? publishConfig(settings) : pullConfigRepo(settings.centralRoot)
    }, { ok: false, message: syncRunning })
    if (legacy) return legacy
    const checked = await portableSync(loadSettings, { action: 'check' })
    const result = checked.status === action
      ? await portableSync(loadSettings, { action, token: checked.token }) : checked
    return { ok: result.status === 'current' && !result.approvalExpired, message: result.message }
  }
  ipcMain.handle('configRepo:status', async () => {
    const settings = await loadSettings()
    return getConfigRepoStatus(settings.centralRoot, settings.portableEnableState)
  })

  ipcMain.handle('configRepo:publish', async () => {
    try {
      return await runConfigRepoAction('push')
    } catch {
      return { ok: false, message: 'Could not load configuration for publishing.' }
    }
  })

  ipcMain.handle('configRepo:syncManifest', () => exclusive(async () => {
    try {
      const settings = await loadSettings()
      const manifest = await exportConfig(settings)
      return {
        ok: true,
        message: `Synced sources.json (${manifest.skillRepos.length} skill repo${manifest.skillRepos.length === 1 ? '' : 's'}, ${manifest.pluginRepos.length} plugin repo${manifest.pluginRepos.length === 1 ? '' : 's'}) & .gitignore.`
      }
    } catch (err: unknown) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  }, { ok: false, message: syncRunning }))

  ipcMain.handle('configRepo:restore', () => exclusive(async () => {
    try {
      const settings = await loadSettings()
      const restore = await restoreFromManifest(settings.centralRoot, settings.portableEnableState)
      const repoCount = restore.clonedSkillRepos.length + restore.clonedPluginRepos.length
      const linkCount = restore.restoredSkillLinks.length + restore.restoredPluginLinks.length
      const parts: string[] = []
      if (repoCount > 0 || linkCount > 0) {
        parts.push(`Restored ${repoCount} repo(s) and ${linkCount} link(s).`)
      } else if (restore.errors.length === 0) {
        parts.push('All manifest sources are already restored.')
      }
      if (restore.errors.length > 0) {
        parts.push(
          `${restore.errors.length} error(s): ${restore.errors[0].target} — ${restore.errors[0].message}`
        )
      }
      return {
        ok: restore.errors.length === 0,
        message: parts.join(' '),
        restore
      }
    } catch (err: unknown) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  }, { ok: false, message: syncRunning }))

  // Installing a repository replaces the configuration directory, so it never overlaps a sync.
  const installRepo =
    (install: typeof cloneConfigRepo) =>
    (_e: Electron.IpcMainInvokeEvent, repoUrl: string) =>
      exclusive(
        async () => {
          try {
            const settings = await loadSettings()
            return await install(settings.centralRoot, repoUrl, settings.portableEnableState, true)
          } catch (err: unknown) {
            return {
              ok: false,
              message: err instanceof Error ? err.message : String(err)
            }
          }
        },
        { ok: false, message: syncRunning }
      )
  ipcMain.handle('configRepo:clone', installRepo(cloneConfigRepo))
  ipcMain.handle('configRepo:switch', installRepo(switchConfigRepo))

  ipcMain.handle('configRepo:pull', async () => {
    try {
      return await runConfigRepoAction('pull')
    } catch (err: unknown) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  })

  // In-app auto-updater
  ipcMain.handle('update:getState', () => getAppUpdateState())
  ipcMain.handle('update:check', async () => checkForAppUpdates())
  ipcMain.handle('update:download', async () => downloadAppUpdate())
  ipcMain.handle('update:install', () => {
    installAppUpdate()
  })
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' }
      ])
    )
    try {
      const iconPath = path.join(__dirname, '../../assets/icon.png')
      if (fs.existsSync(iconPath)) {
        app.dock?.setIcon(iconPath)
      }
    } catch {
      // Ignore missing or unreadable dock icon in dev builds
    }
  }

  registerIpcHandlers()
  createWindow()
  initAppUpdater()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('before-quit', (event) => {
  const pendingWrite = pendingLocalSettingsWrite()
  if (!pendingWrite) return
  event.preventDefault()
  void pendingWrite.then(() => app.quit())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
