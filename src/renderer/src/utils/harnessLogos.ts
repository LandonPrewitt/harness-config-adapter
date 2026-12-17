export interface HarnessLogoMeta {
  file: string
  invertOnDark?: boolean
}

export const HARNESS_LOGO_MANIFEST: Record<string, HarnessLogoMeta> = {
  'amazon-q': { file: 'amazon-q.svg' },
  amp: { file: 'amp.svg' },
  antigravity: { file: 'antigravity.svg' },
  augment: { file: 'augment.svg', invertOnDark: true },
  'claude-code': { file: 'claude-code.svg' },
  'claude-desktop': { file: 'claude-desktop.svg' },
  cline: { file: 'cline.svg', invertOnDark: true },
  'codex-cli': { file: 'codex-cli.svg', invertOnDark: true },
  continue: { file: 'continue.png' },
  cursor: { file: 'cursor.svg', invertOnDark: true },
  'factory-droid': { file: 'factory-droid.svg' },
  'gemini-cli': { file: 'gemini-cli.svg' },
  goose: { file: 'goose.svg', invertOnDark: true },
  'kilo-code': { file: 'kilo-code.svg', invertOnDark: true },
  kiro: { file: 'kiro.svg' },
  opencode: { file: 'opencode.svg', invertOnDark: true },
  pi: { file: 'pi.svg', invertOnDark: true },
  'roo-code': { file: 'roo-code.svg', invertOnDark: true },
  trae: { file: 'trae.svg' },
  'vscode-copilot': { file: 'vscode-copilot.svg', invertOnDark: true },
  windsurf: { file: 'windsurf.svg', invertOnDark: true },
  zed: { file: 'zed.svg', invertOnDark: true }
}
