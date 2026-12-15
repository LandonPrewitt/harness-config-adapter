import React, { useState } from 'react'
import {
  CheckCircle2,
  FolderInput,
  FolderOpen,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  ArrowLeft
} from 'lucide-react'
import type { AppSettings, DiscoveredHarnessAsset, HarnessStatus, TransferMode } from '@shared/ipc'

interface OnboardingModalProps {
  settings: AppSettings
  harnesses: HarnessStatus[]
  discoveredAssets: DiscoveredHarnessAsset[]
  onPickCentralRoot: () => Promise<void>
  onResetCentralRoot: () => Promise<void>
  onToggleHarness: (id: string, enabled: boolean) => Promise<void>
  onImportAsset: (assetId: string, mode?: TransferMode) => Promise<void>
  onRescan: () => Promise<void>
  onFinish: () => Promise<void>
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  settings,
  harnesses,
  discoveredAssets,
  onPickCentralRoot,
  onResetCentralRoot,
  onToggleHarness,
  onImportAsset,
  onRescan,
  onFinish
}) => {
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [scanning, setScanning] = useState(false)
  const [importingId, setImportingId] = useState<string | null>(null)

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden">
        {/* Progress Header */}
        <div className="border-b border-slate-800/80 px-6 py-4 flex items-center justify-between bg-[#0e121c]">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Welcome to Harness Config Adapter</h2>
              <p className="text-xs text-slate-400">Step {step + 1} of 3 — Quick Setup</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === step
                    ? 'w-7 bg-indigo-400'
                    : idx < step
                      ? 'w-3 bg-emerald-400'
                      : 'w-3 bg-slate-700'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="p-6 min-h-[340px] flex flex-col justify-between">
          {step === 0 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-lg font-semibold text-white">One central source of truth</h3>
                <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
                  Keep all your global AI coding <span className="text-slate-200">skills</span> and{' '}
                  <span className="text-slate-200">MCP servers</span> in one folder. Every harness you
                  enable links straight to it—so editing a skill or pulling an open-source repo updates
                  every tool automatically.
                </p>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#0b0e14] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Central Directory
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                    {settings.isCustomCentralRoot ? 'Custom Path' : 'Recommended Default'}
                  </span>
                </div>
                <div className="font-mono text-xs text-slate-200 bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2.5 break-all">
                  {settings.centralRoot}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => void onPickCentralRoot()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Choose Custom Folder
                  </button>
                  {settings.isCustomCentralRoot && (
                    <button
                      onClick={() => void onResetCentralRoot()}
                      className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1.5 transition-colors cursor-pointer"
                    >
                      Reset to ~/.agents
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-lg font-semibold text-white">
                    {detected.length > 0
                      ? `We detected ${detected.length} harness${detected.length === 1 ? '' : 'es'} on your machine`
                      : 'Choose the harnesses you use'}
                  </h3>
                  <p className="mt-1 text-sm text-slate-400">
                    Toggle which harnesses should actively sync. You can add new harnesses or change this
                    anytime.
                  </p>
                </div>
                <button
                  onClick={() => void handleRescan()}
                  disabled={scanning}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                  Re-scan
                </button>
              </div>

              <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                {harnesses
                  .slice()
                  .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
                  .map((h) => (
                    <label
                      key={h.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0b0e14] px-3.5 py-2.5 hover:border-slate-700 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-100">{h.name}</span>
                          {h.detected && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/20">
                              Detected
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                          {h.skillsPath}
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={h.enabled}
                        onChange={(e) => void onToggleHarness(h.id, e.target.checked)}
                        className="h-4 w-4 accent-indigo-500 rounded cursor-pointer shrink-0"
                      />
                    </label>
                  ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-lg font-semibold text-white">You're all set — safely</h3>
                <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">
                  Whether you're starting fresh or already have local skills and MCP configs, your
                  existing files are always protected.
                </p>
              </div>

              {importable.length > 0 && (
                <div className="rounded-xl border border-indigo-500/30 bg-[#0b0e14] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-indigo-300">
                      Found {importable.length} pre-existing item{importable.length === 1 ? '' : 's'} in your harnesses
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Recommended: Transfer & replace original with a link
                    </span>
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {importable.map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#111622] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                              {asset.kind}
                            </span>
                            <span className="text-xs font-medium text-white truncate">
                              {asset.displayName}
                            </span>
                            <span className="text-[11px] text-slate-400">({asset.harnessName})</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            disabled={importingId === asset.id}
                            onClick={async () => {
                              setImportingId(asset.id)
                              try {
                                await onImportAsset(asset.id, 'move-and-link')
                              } finally {
                                setImportingId(null)
                              }
                            }}
                            title="Move to central folder and replace original with a link (Recommended)"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/30 cursor-pointer disabled:opacity-50"
                          >
                            <FolderInput className="w-3 h-3" />
                            {importingId === asset.id ? 'Transferring...' : 'Transfer & Link'}
                          </button>
                          {asset.kind === 'skill' && (
                            <button
                              disabled={importingId === asset.id}
                              onClick={async () => {
                                setImportingId(asset.id)
                                try {
                                  await onImportAsset(asset.id, 'copy-keep-original')
                                } finally {
                                  setImportingId(null)
                                }
                              }}
                              title="Copy to central folder while keeping the original copy in this harness"
                              className="px-2 py-1 rounded-md text-[11px] text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                            >
                              Keep Original
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-800 bg-[#0b0e14] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-400 text-sm font-medium">
                    <ShieldCheck className="w-4 h-4" />
                    Never Silently Overwrites
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Existing local files are flagged as conflicts so you can choose to{' '}
                    <span className="text-slate-200">Adopt</span> them into your central folder,{' '}
                    <span className="text-slate-200">Back up & Replace</span>, or keep local.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0b0e14] p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-indigo-400 text-sm font-medium">
                    <Sparkles className="w-4 h-4" />
                    {activeCount} Active Harness{activeCount === 1 ? '' : 'es'} Ready
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Create a skill, clone an open-source repo, or add an MCP server—then click{' '}
                    <span className="text-slate-200">Preview & Sync</span> anytime.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="pt-6 mt-4 border-t border-slate-800/80 flex items-center justify-between">
            <div>
              {step > 0 && (
                <button
                  onClick={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {step < 2 ? (
                <button
                  onClick={() => setStep((s) => (s + 1) as 0 | 1 | 2)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
                >
                  Continue
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  onClick={() => void onFinish()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Open Workspace
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
