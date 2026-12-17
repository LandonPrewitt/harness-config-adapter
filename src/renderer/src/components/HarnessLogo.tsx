import React from 'react'
import { Terminal } from 'lucide-react'
import amazonQLogo from '../assets/harness-logos/amazon-q.svg'
import ampLogo from '../assets/harness-logos/amp.svg'
import antigravityLogo from '../assets/harness-logos/antigravity.svg'
import augmentLogo from '../assets/harness-logos/augment.svg'
import claudeCodeLogo from '../assets/harness-logos/claude-code.svg'
import claudeDesktopLogo from '../assets/harness-logos/claude-desktop.svg'
import clineLogo from '../assets/harness-logos/cline.svg'
import codexCliLogo from '../assets/harness-logos/codex-cli.svg'
import continueLogo from '../assets/harness-logos/continue.png'
import cursorLogo from '../assets/harness-logos/cursor.svg'
import factoryDroidLogo from '../assets/harness-logos/factory-droid.svg'
import geminiCliLogo from '../assets/harness-logos/gemini-cli.svg'
import gooseLogo from '../assets/harness-logos/goose.svg'
import kiloCodeLogo from '../assets/harness-logos/kilo-code.svg'
import kiroLogo from '../assets/harness-logos/kiro.svg'
import opencodeLogo from '../assets/harness-logos/opencode.svg'
import piLogo from '../assets/harness-logos/pi.svg'
import rooCodeLogo from '../assets/harness-logos/roo-code.svg'
import traeLogo from '../assets/harness-logos/trae.svg'
import vscodeCopilotLogo from '../assets/harness-logos/vscode-copilot.svg'
import windsurfLogo from '../assets/harness-logos/windsurf.svg'
import zedLogo from '../assets/harness-logos/zed.svg'
import { HARNESS_LOGO_MANIFEST } from '../utils/harnessLogos'

export interface HarnessLogoEntry {
  src: string
  invertOnDark?: boolean
}

export const HARNESS_LOGOS: Record<string, HarnessLogoEntry> = {
  'amazon-q': { src: amazonQLogo, invertOnDark: HARNESS_LOGO_MANIFEST['amazon-q'].invertOnDark },
  amp: { src: ampLogo, invertOnDark: HARNESS_LOGO_MANIFEST.amp.invertOnDark },
  antigravity: {
    src: antigravityLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST.antigravity.invertOnDark
  },
  augment: { src: augmentLogo, invertOnDark: HARNESS_LOGO_MANIFEST.augment.invertOnDark },
  'claude-code': {
    src: claudeCodeLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['claude-code'].invertOnDark
  },
  'claude-desktop': {
    src: claudeDesktopLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['claude-desktop'].invertOnDark
  },
  cline: { src: clineLogo, invertOnDark: HARNESS_LOGO_MANIFEST.cline.invertOnDark },
  'codex-cli': {
    src: codexCliLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['codex-cli'].invertOnDark
  },
  continue: { src: continueLogo, invertOnDark: HARNESS_LOGO_MANIFEST.continue.invertOnDark },
  cursor: { src: cursorLogo, invertOnDark: HARNESS_LOGO_MANIFEST.cursor.invertOnDark },
  'factory-droid': {
    src: factoryDroidLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['factory-droid'].invertOnDark
  },
  'gemini-cli': {
    src: geminiCliLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['gemini-cli'].invertOnDark
  },
  goose: { src: gooseLogo, invertOnDark: HARNESS_LOGO_MANIFEST.goose.invertOnDark },
  'kilo-code': {
    src: kiloCodeLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['kilo-code'].invertOnDark
  },
  kiro: { src: kiroLogo, invertOnDark: HARNESS_LOGO_MANIFEST.kiro.invertOnDark },
  opencode: { src: opencodeLogo, invertOnDark: HARNESS_LOGO_MANIFEST.opencode.invertOnDark },
  pi: { src: piLogo, invertOnDark: HARNESS_LOGO_MANIFEST.pi.invertOnDark },
  'roo-code': {
    src: rooCodeLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['roo-code'].invertOnDark
  },
  trae: { src: traeLogo, invertOnDark: HARNESS_LOGO_MANIFEST.trae.invertOnDark },
  'vscode-copilot': {
    src: vscodeCopilotLogo,
    invertOnDark: HARNESS_LOGO_MANIFEST['vscode-copilot'].invertOnDark
  },
  windsurf: { src: windsurfLogo, invertOnDark: HARNESS_LOGO_MANIFEST.windsurf.invertOnDark },
  zed: { src: zedLogo, invertOnDark: HARNESS_LOGO_MANIFEST.zed.invertOnDark }
}

interface HarnessLogoProps {
  harnessId: string
  name?: string
  size?: number
  className?: string
}

export const HarnessLogo: React.FC<HarnessLogoProps> = ({
  harnessId,
  name,
  size = 18,
  className = ''
}) => {
  const entry = HARNESS_LOGOS[harnessId]

  if (!entry) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center rounded-[4px] bg-slate-800/80 text-slate-400 ${className}`}
      >
        <Terminal style={{ width: Math.round(size * 0.72), height: Math.round(size * 0.72) }} />
      </span>
    )
  }

  return (
    <img
      src={entry.src}
      alt={name ? `${name} logo` : ''}
      aria-hidden={name ? undefined : true}
      width={size}
      height={size}
      draggable={false}
      style={{ width: size, height: size }}
      className={`shrink-0 object-contain rounded-[4px] select-none ${
        entry.invertOnDark ? 'brightness-0 invert' : ''
      } ${className}`}
    />
  )
}
