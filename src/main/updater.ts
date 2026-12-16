import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { AppUpdateState } from '../shared/ipc'

const UNPACKAGED_UPDATE_MESSAGE =
  process.platform === 'win32'
    ? 'Auto-updates are available when running the packaged Windows installer (.exe).'
    : process.platform === 'darwin'
      ? 'Auto-updates are available when running a signed, packaged macOS app.'
      : 'Auto-updates are available when running a packaged release build.'

let state: AppUpdateState = {
  status: app.isPackaged ? 'idle' : 'unsupported',
  currentVersion: app.getVersion(),
  isPackaged: app.isPackaged,
  message: app.isPackaged ? undefined : UNPACKAGED_UPDATE_MESSAGE
}

let initialized = false

function broadcast(): void {
  const snapshot = { ...state }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('update:state', snapshot)
    }
  }
}

function setState(patch: Partial<AppUpdateState>): AppUpdateState {
  state = { ...state, ...patch, currentVersion: app.getVersion(), isPackaged: app.isPackaged }
  broadcast()
  return { ...state }
}

function formatReleaseNotes(notes: unknown): string | undefined {
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) {
    return notes
      .map((entry) =>
        typeof entry === 'object' && entry !== null && 'note' in entry
          ? String((entry as { note?: unknown }).note ?? '')
          : String(entry)
      )
      .filter(Boolean)
      .join('\n')
  }
  return undefined
}

export function initAppUpdater(): void {
  if (initialized) return
  initialized = true

  if (!app.isPackaged) {
    return
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => {
    setState({ status: 'checking', message: 'Checking GitHub Releases for updates...' })
  })

  autoUpdater.on('update-available', (info) => {
    setState({
      status: 'available',
      availableVersion: info.version,
      releaseNotes: formatReleaseNotes(info.releaseNotes),
      downloadPercent: undefined,
      message: `Version ${info.version} is available.`
    })
  })

  autoUpdater.on('update-not-available', () => {
    setState({
      status: 'not-available',
      availableVersion: undefined,
      downloadPercent: undefined,
      message: `You are on the latest version (v${app.getVersion()}).`
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    setState({
      status: 'downloading',
      downloadPercent: Math.round(progress.percent),
      message: `Downloading update (${Math.round(progress.percent)}%)...`
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    setState({
      status: 'downloaded',
      availableVersion: info.version,
      downloadPercent: 100,
      message: `Version ${info.version} is ready to install.`
    })
  })

  autoUpdater.on('error', (err) => {
    setState({
      status: 'error',
      downloadPercent: undefined,
      message: err?.message || 'Failed to check for updates.'
    })
  })

  // Gentle background check shortly after launch
  setTimeout(() => {
    void autoUpdater.checkForUpdates().catch(() => {
      // Errors are surfaced via the 'error' event; ignore unhandled rejection
    })
  }, 5000)
}

export function getAppUpdateState(): AppUpdateState {
  return { ...state }
}

export async function checkForAppUpdates(): Promise<AppUpdateState> {
  if (!app.isPackaged) {
    return setState({
      status: 'unsupported',
      message: UNPACKAGED_UPDATE_MESSAGE
    })
  }
  try {
    setState({ status: 'checking', message: 'Checking GitHub Releases for updates...' })
    await autoUpdater.checkForUpdates()
    return getAppUpdateState()
  } catch (err: unknown) {
    return setState({
      status: 'error',
      message: err instanceof Error ? err.message : 'Failed to check for updates.'
    })
  }
}

export async function downloadAppUpdate(): Promise<AppUpdateState> {
  if (!app.isPackaged) {
    return getAppUpdateState()
  }
  try {
    setState({ status: 'downloading', downloadPercent: 0, message: 'Starting download...' })
    await autoUpdater.downloadUpdate()
    return getAppUpdateState()
  } catch (err: unknown) {
    return setState({
      status: 'error',
      downloadPercent: undefined,
      message: err instanceof Error ? err.message : 'Failed to download update.'
    })
  }
}

export function installAppUpdate(): void {
  if (!app.isPackaged) return
  autoUpdater.quitAndInstall(false, true)
}
