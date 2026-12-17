import { LocationLink } from './ui/LocationLink'
import React, { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, CheckCircle2, GitBranch } from 'lucide-react'
import type {
  AppSettings,
  ConfigRepoStatus,
  ConfigRepoSyncResult,
  DiscoveredHarnessAsset,
  HarnessStatus,
  TransferMode
} from '@shared/ipc'
import { AnimatedModal, Collapsible, FadeSlide, IconButton, InlineSyncIndicator, PasteUrlButton } from './ui'
import { HarnessLogo } from './HarnessLogo'
import {
  ArrowRightIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FolderInputIcon,
  FolderOpenIcon,
  IconHoverContext,
  LayersIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SparklesIcon
} from './icons/AnimatedIcons'

interface OnboardingModalProps {
  open?: boolean
  settings: AppSettings
  configRepoStatus?: ConfigRepoStatus | null
  harnesses: HarnessStatus[]
  pendingHarnesses: ReadonlyMap<string, boolean>
  discoveredAssets: DiscoveredHarnessAsset[]
  onPickCentralRoot: () => Promise<void>
  onResetCentralRoot: () => Promise<void>
  onCloneConfigRepo?: (repoUrl: string) => Promise<ConfigRepoSyncResult>
  onToggleHarness: (id: string, enabled: boolean) => Promise<void>
  onImportAsset: (assetId: string, mode?: TransferMode) => Promise<void>
  onRescan: () => Promise<void>
  onFinish: () => Promise<void>
}

const HoverActionButton: React.FC<{
  onClick: () => void
  disabled?: boolean
  className: string
  children: React.ReactNode
}> = ({ onClick, disabled, className, children }) => {
  const [hovered, setHovered] = useState(false)
  return (
    <IconHoverContext.Provider value={hovered}>
      <motion.button
        type="button"
        disabled={disabled}
        onClick={onClick}
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.97 }}
        transition={{ type: 'spring', stiffness: 460, damping: 28 }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={className}
      >
        {children}
      </motion.button>
    </IconHoverContext.Provider>
  )
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open = true,
  settings,
  configRepoStatus,
  harnesses,
  pendingHarnesses,
  discoveredAssets,
  onPickCentralRoot,
  onResetCentralRoot,
  onCloneConfigRepo,
  onToggleHarness,
  onImportAsset,
  onRescan,
  onFinish
}) => {
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [scanning, setScanning] = useState(false)
  const [importingId, setImportingId] = useState<string | null>(null)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloneUrl, setCloneUrl] = useState('')
  const [cloning, setCloning] = useState(false)
  const [cloneFeedback, setCloneFeedback] = useState<{ ok: boolean; message: string } | null>(null)

  const detected = harnesses.filter((h) => h.detected)
  const activeCount = harnesses.filter((h) => h.enabled).length
  const importable = discoveredAssets.filter((a) => a.canImport && !a.ignored && !a.isBuiltIn)

  const handleRescan = async (): Promise<void> => {
    setScanning(true)
    try {
      await onRescan()
    } finally {
      setScanning(false)
    }
  }

  return (
    <AnimatedModal
      open={open}
      maxWidthClass="max-w-2xl"
      closeOnBackdropClick={false}
      closeOnEscape={false}
      ariaLabel="Welcome to Harness Config Adapter"
    >
      <div className="rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden">
        {/* Progress Header */}
        <div className="border-b border-slate-800/80 px-6 py-4 flex items-center justify-between bg-[#0e121c]">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <LayersIcon size={16} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Harness Config Adapter</h2>
              <p className="text-xs text-slate-500">Step {step + 1} / 3</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map((idx) => (
              <motion.div
                key={idx}
                animate={{
                  width: idx === step ? 28 : 12
                }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                className={`h-1.5 rounded-full transition-colors ${
                  idx === step
                    ? 'bg-indigo-400'
                    : idx < step
                      ? 'bg-emerald-400'
                      : 'bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 min-h-[320px] flex flex-col justify-between">
          {step === 0 && (
            <FadeSlide key="step-0" direction="up" distance={4} duration={0.11} className="space-y-4">
                <h3 className="text-lg font-semibold text-white">Central Source Directory</h3>

                <div className="rounded-xl border border-slate-800 bg-[#0b0e14] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                      Location
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                      {settings.isCustomCentralRoot ? 'Custom' : 'Default'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0 font-mono text-xs text-slate-200 bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2.5 break-all">
                      <LocationLink path={settings.centralRoot} wrap />
                    </div>
                    <IconButton
                      tooltip="Choose custom folder"
                      variant="subtle"
                      size="md"
                      onClick={() => void onPickCentralRoot()}
                    >
                      <FolderOpenIcon size={15} />
                    </IconButton>
                    {settings.isCustomCentralRoot && (
                      <IconButton
                        tooltip="Reset to default folder"
                        variant="ghost"
                        size="md"
                        onClick={() => void onResetCentralRoot()}
                      >
                        <RotateCcwIcon size={15} />
                      </IconButton>
                    )}
                  </div>
                </div>

                {onCloneConfigRepo && (
                  <div className="rounded-xl border border-slate-800 bg-[#0b0e14] p-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => setCloneOpen((prev) => !prev)}
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GitBranch className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
                        <span className="text-xs font-medium text-slate-200">Clone from Git</span>
                        {configRepoStatus?.isGitRepo && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 shrink-0">
                            Git{configRepoStatus.branch ? ` · ${configRepoStatus.branch}` : ''}
                          </span>
                        )}
                      </div>
                      <motion.span
                        animate={{ rotate: cloneOpen ? 90 : 0 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="text-slate-400 group-hover:text-slate-200 shrink-0 inline-flex"
                      >
                        <ChevronRightIcon size={15} />
                      </motion.span>
                    </button>

                    <Collapsible open={cloneOpen}>
                      <div className="space-y-2.5 pt-0.5">
                        <form
                          className="flex items-center gap-2"
                          onSubmit={async (e) => {
                            e.preventDefault()
                            const url = cloneUrl.trim()
                            if (!url || cloning) return
                            setCloning(true)
                            setCloneFeedback(null)
                            try {
                              const res = await onCloneConfigRepo(url)
                              setCloneFeedback({ ok: res.ok, message: res.message })
                              if (res.ok) {
                                setCloneUrl('')
                              }
                            } catch (err: unknown) {
                              setCloneFeedback({
                                ok: false,
                                message: err instanceof Error ? err.message : 'Clone failed'
                              })
                            } finally {
                              setCloning(false)
                            }
                          }}
                        >
                          <input
                            type="text"
                            value={cloneUrl}
                            onChange={(e) => setCloneUrl(e.target.value)}
                            disabled={cloning}
                            placeholder="https://github.com/user/agent-config.git"
                            aria-label="Config repository Git URL"
                            className="flex-1 min-w-0 font-mono text-xs text-slate-100 placeholder:text-slate-500 bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500/60 transition-colors"
                          />
                          <PasteUrlButton
                            onPaste={setCloneUrl}
                            disabled={cloning}
                            iconSize={15}
                          />
                          <IconButton
                            type="submit"
                            variant="primary"
                            size="md"
                            disabled={cloning || !cloneUrl.trim()}
                            tooltip="Clone & restore"
                          >
                            {cloning ? (
                              <RefreshCwIcon size={15} animate />
                            ) : (
                              <DownloadIcon size={15} />
                            )}
                          </IconButton>
                        </form>

                        <AnimatePresence>
                          {cloneFeedback && (
                            <FadeSlide key={cloneFeedback.message} duration={0.18}>
                              <div
                                className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                                  cloneFeedback.ok
                                    ? 'border-emerald-500/25 bg-emerald-950/20 text-emerald-200'
                                    : 'border-rose-500/30 bg-rose-950/20 text-rose-200'
                                }`}
                              >
                                {cloneFeedback.ok ? (
                                  <CheckCircle2
                                    className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <AlertTriangle
                                    className="w-3.5 h-3.5 text-rose-400 shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="truncate">{cloneFeedback.message}</span>
                              </div>
                            </FadeSlide>
                          )}
                        </AnimatePresence>
                      </div>
                    </Collapsible>
                  </div>
                )}
              </FadeSlide>
            )}

            {step === 1 && (
              <FadeSlide key="step-1" direction="up" distance={4} duration={0.11} className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h3 className="text-lg font-semibold text-white">
                    {detected.length > 0
                      ? `${detected.length} Harness${detected.length === 1 ? '' : 'es'} Detected`
                      : 'Select Harnesses'}
                  </h3>
                  <IconButton
                    tooltip="Re-scan harnesses"
                    variant="subtle"
                    disabled={scanning}
                    onClick={() => void handleRescan()}
                  >
                    <RefreshCwIcon size={15} animate={scanning} />
                  </IconButton>
                </div>

                <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                  {harnesses
                    .map((h) => ({ ...h, enabled: pendingHarnesses.get(h.id) ?? h.enabled }))
                    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
                    .map((h) => (
                      <div
                        key={h.id}
                        className="relative w-full text-left flex items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0b0e14] px-3.5 py-2.5 hover:border-slate-700 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <HarnessLogo harnessId={h.id} name={h.name} size={18} />
                            <span className="text-sm font-medium text-slate-100">{h.name}</span>
                            {h.detected && (
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/20">
                                Detected
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                            <LocationLink path={h.skillsPath} />
                          </div>
                        </div>
                        <InlineSyncIndicator syncing={pendingHarnesses.has(h.id)} className="ml-auto" />
                        <button
                          type="button"
                          role="switch"
                          aria-label={h.name}
                          aria-checked={h.enabled}
                          disabled={pendingHarnesses.has(h.id)}
                          onClick={() => void onToggleHarness(h.id, !h.enabled)}
                          className={`inline-flex after:absolute after:inset-0 h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                            h.enabled
                              ? 'bg-indigo-500 border-indigo-400/50'
                              : 'bg-slate-800 border-slate-700'
                          }`}
                        >
                          <motion.span
                            layout
                            transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow ${
                              h.enabled ? 'ml-[18px]' : 'ml-0.5'
                            }`}
                          />
                        </button>
                      </div>
                    ))}
                </div>
              </FadeSlide>
            )}

            {step === 2 && (
              <FadeSlide key="step-2" direction="up" distance={4} duration={0.11} className="space-y-4">
                <h3 className="text-lg font-semibold text-white">Ready to Sync</h3>

                {importable.length > 0 && (
                  <div className="rounded-xl border border-indigo-500/30 bg-[#0b0e14] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-indigo-300">
                        {importable.length} Pre-Existing Item{importable.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {importable.map((asset) => {
                        const isBusy = importingId === asset.id
                        return (
                          <div
                            key={asset.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#111622] px-3 py-2"
                          >
                            <div className="min-w-0 flex items-center gap-1.5">
                              <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                                {asset.kind}
                              </span>
                              <span className="text-xs font-medium text-white truncate">
                                {asset.displayName}
                              </span>
                              <span className="text-[11px] text-slate-500 shrink-0">
                                {asset.harnessName}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <IconButton
                                tooltip="Move to central & link (Recommended)"
                                variant="primary"
                                size="xs"
                                disabled={isBusy}
                                onClick={async () => {
                                  setImportingId(asset.id)
                                  try {
                                    await onImportAsset(asset.id, 'move-and-link')
                                  } finally {
                                    setImportingId(null)
                                  }
                                }}
                              >
                                {isBusy ? (
                                  <RefreshCwIcon size={13} animate />
                                ) : (
                                  <FolderInputIcon size={13} />
                                )}
                              </IconButton>
                              {asset.kind === 'skill' && (
                                <IconButton
                                  tooltip="Copy to central & keep original"
                                  variant="ghost"
                                  size="xs"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setImportingId(asset.id)
                                    try {
                                      await onImportAsset(asset.id, 'copy-keep-original')
                                    } finally {
                                      setImportingId(null)
                                    }
                                  }}
                                >
                                  <CopyIcon size={13} />
                                </IconButton>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-800 bg-[#0b0e14] p-4 space-y-1">
                    <div className="flex items-center gap-2 text-emerald-400 text-sm font-medium">
                      <CheckCircleIcon size={16} />
                      Local Files Protected
                    </div>
                    <p className="text-xs text-slate-400">
                      Conflicts are flagged, never overwritten.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-[#0b0e14] p-4 space-y-1">
                    <div className="flex items-center gap-2 text-indigo-400 text-sm font-medium">
                      <SparklesIcon size={16} />
                      {activeCount} Active Harness{activeCount === 1 ? '' : 'es'}
                    </div>
                    <p className="text-xs text-slate-400">
                      Preview & sync anytime from the sidebar.
                    </p>
                  </div>
                </div>
              </FadeSlide>
            )}

          {/* Footer */}
          <div className="pt-6 mt-4 border-t border-slate-800/80 flex items-center justify-between">
            <div>
              {step > 0 && (
                <IconButton
                  tooltip="Back"
                  variant="ghost"
                  size="md"
                  onClick={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
                >
                  <ArrowRightIcon size={15} className="rotate-180" />
                </IconButton>
              )}
            </div>
            <div className="flex items-center gap-2">
              {step < 2 ? (
                <HoverActionButton
                  disabled={pendingHarnesses.size > 0}
                  onClick={() => setStep((s) => (s + 1) as 0 | 1 | 2)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                >
                  Continue
                  <ArrowRightIcon size={14} />
                </HoverActionButton>
              ) : (
                <HoverActionButton
                  onClick={() => void onFinish()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors cursor-pointer"
                >
                  <CheckCircleIcon size={15} />
                  Open Workspace
                </HoverActionButton>
              )}
            </div>
          </div>
        </div>
      </div>
    </AnimatedModal>
  )
}
