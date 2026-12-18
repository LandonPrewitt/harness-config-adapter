import path from 'node:path'
import type { HarnessCategory, McpFormatKind, PluginFormatKind } from '../../shared/ipc'

interface BuiltInHarnessSpec {
  id: string
  name: string
  category: HarnessCategory
  usesNativeAgentsDir: boolean
  copySkills?: boolean
  mcpFormat: McpFormatKind
  pluginFormat?: PluginFormatKind
  resolvePaths: (home: string, platform: NodeJS.Platform) => {
    detectDirs: string[]
    skillsPath: string
    instructionsPath?: string
    agentsPath?: string
    pluginsPath?: string
    mcpConfigPath?: string
    mcpConfigCandidates?: string[]
  }
}

function appDataDir(home: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') return process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support')
  return path.join(home, '.config')
}

export const BUILT_IN_HARNESSES: BuiltInHarnessSpec[] = [
  // CLI & Terminal Agents
  {
    id: 'claude-code',
    name: 'Claude Code',
    category: 'cli',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    pluginFormat: 'claude-code',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.claude'), path.join(home, '.claude.json')],
      skillsPath: path.join(home, '.claude', 'skills'),
      instructionsPath: path.join(home, '.claude', 'CLAUDE.md'),
      agentsPath: path.join(home, '.claude', 'agents'),
      // Claude Code loads plugins saved beside skills. It ignores folders copied into ~/.claude/plugins.
      pluginsPath: path.join(home, '.claude', 'skills'),
      mcpConfigPath: path.join(home, '.claude.json')
    })
  },
  {
    id: 'codex-cli',
    name: 'OpenAI Codex CLI',
    category: 'cli',
    usesNativeAgentsDir: true,
    mcpFormat: 'codex-toml',
    pluginFormat: 'codex',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.codex')],
      skillsPath: path.join(home, '.codex', 'skills'),
      instructionsPath: path.join(home, '.codex', 'AGENTS.md'),
      agentsPath: path.join(home, '.codex', 'agents'),
      pluginsPath: path.join(home, '.codex', 'plugins'),
      mcpConfigPath: path.join(home, '.codex', 'config.toml')
    })
  },
  {
    id: 'antigravity',
    name: 'Google Antigravity',
    category: 'cli',
    usesNativeAgentsDir: true,
    copySkills: true,
    mcpFormat: 'mcpServers-json',
    pluginFormat: 'antigravity',
    resolvePaths: (home) => ({
      detectDirs: [
        path.join(home, '.gemini', 'config'),
        path.join(home, '.gemini', 'antigravity')
      ],
      skillsPath: path.join(home, '.gemini', 'config', 'skills'),
      instructionsPath: path.join(home, '.gemini', 'config', 'GEMINI.md'),
      agentsPath: path.join(home, '.gemini', 'config', 'agents'),
      pluginsPath: path.join(home, '.gemini', 'config', 'plugins'),
      mcpConfigPath: path.join(home, '.gemini', 'config', 'mcp_config.json')
    })
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    category: 'cli',
    usesNativeAgentsDir: true,
    copySkills: true,
    mcpFormat: 'mcpServers-json',
    pluginFormat: 'gemini-cli',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.gemini')],
      skillsPath: path.join(home, '.gemini', 'skills'),
      instructionsPath: path.join(home, '.gemini', 'GEMINI.md'),
      agentsPath: path.join(home, '.gemini', 'agents'),
      pluginsPath: path.join(home, '.gemini', 'extensions'),
      mcpConfigPath: path.join(home, '.gemini', 'settings.json')
    })
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    category: 'cli',
    usesNativeAgentsDir: true,
    mcpFormat: 'opencode-mcp-json',
    pluginFormat: 'opencode',
    resolvePaths: (home) => {
      const override = process.env.OPENCODE_CONFIG_DIR ?? ''
      const xdgConfigHome = process.env.XDG_CONFIG_HOME ?? ''
      const configHome = path.isAbsolute(xdgConfigHome) ? xdgConfigHome : path.join(home, '.config')
      const directory = path.isAbsolute(override) ? override : path.join(configHome, 'opencode')
      return {
        detectDirs: [directory],
        skillsPath: path.join(directory, 'skills'),
        instructionsPath: path.join(directory, 'AGENTS.md'),
        agentsPath: path.join(directory, 'agents'),
        pluginsPath: path.join(directory, 'plugins'),
        mcpConfigPath: path.join(directory, 'opencode.json'),
        mcpConfigCandidates: [path.join(directory, 'opencode.jsonc'), path.join(directory, 'opencode.json')]
      }
    }
  },
  {
    id: 'pi',
    name: 'Pi',
    category: 'cli',
    usesNativeAgentsDir: true,
    mcpFormat: 'none',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.pi')],
      skillsPath: path.join(home, '.pi', 'agent', 'skills')
    })
  },
  {
    id: 'goose',
    name: 'Goose (Block)',
    category: 'cli',
    usesNativeAgentsDir: true,
    mcpFormat: 'goose-yaml',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.config', 'goose')],
      skillsPath: path.join(home, '.config', 'goose', 'skills'),
      mcpConfigPath: path.join(home, '.config', 'goose', 'config.yaml')
    })
  },
  {
    id: 'amp',
    name: 'Amp (Sourcegraph)',
    category: 'cli',
    usesNativeAgentsDir: true,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.config', 'amp')],
      skillsPath: path.join(home, '.config', 'amp', 'skills'),
      mcpConfigPath: path.join(home, '.config', 'amp', 'settings.json')
    })
  },
  {
    id: 'augment',
    name: 'Augment Code',
    category: 'cli',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.augment')],
      skillsPath: path.join(home, '.augment', 'skills'),
      mcpConfigPath: path.join(home, '.augment', 'settings.json')
    })
  },
  {
    id: 'amazon-q',
    name: 'Amazon Q Developer',
    category: 'cli',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.aws', 'amazonq')],
      skillsPath: path.join(home, '.aws', 'amazonq', 'skills'),
      mcpConfigPath: path.join(home, '.aws', 'amazonq', 'mcp.json')
    })
  },
  {
    id: 'factory-droid',
    name: 'Factory Droid',
    category: 'cli',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.factory')],
      skillsPath: path.join(home, '.factory', 'skills'),
      mcpConfigPath: path.join(home, '.factory', 'mcp.json')
    })
  },

  // Agentic IDEs & Editors
  {
    id: 'cursor',
    name: 'Cursor',
    category: 'ide',
    usesNativeAgentsDir: true,
    mcpFormat: 'mcpServers-json',
    pluginFormat: 'cursor',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.cursor')],
      skillsPath: path.join(home, '.cursor', 'skills'),
      agentsPath: path.join(home, '.cursor', 'agents'),
      pluginsPath: path.join(home, '.cursor', 'plugins', 'local'),
      mcpConfigPath: path.join(home, '.cursor', 'mcp.json')
    })
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    category: 'ide',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.codeium', 'windsurf')],
      skillsPath: path.join(home, '.codeium', 'windsurf', 'skills'),
      mcpConfigPath: path.join(home, '.codeium', 'windsurf', 'mcp_config.json')
    })
  },
  {
    id: 'vscode-copilot',
    name: 'VS Code / GitHub Copilot',
    category: 'ide',
    usesNativeAgentsDir: true,
    mcpFormat: 'vscode-servers-json',
    resolvePaths: (home, platform) => ({
      detectDirs: [path.join(appDataDir(home, platform), 'Code', 'User'), path.join(home, '.copilot')],
      skillsPath: path.join(home, '.copilot', 'skills'),
      instructionsPath: path.join(home, '.copilot', 'copilot-instructions.md'),
      agentsPath: path.join(home, '.copilot', 'agents'),
      mcpConfigPath: path.join(appDataDir(home, platform), 'Code', 'User', 'mcp.json')
    })
  },
  {
    id: 'zed',
    name: 'Zed',
    category: 'ide',
    usesNativeAgentsDir: true,
    mcpFormat: 'zed-context-servers-json',
    resolvePaths: (home, platform) => {
      const base = platform === 'win32' ? path.join(appDataDir(home, platform), 'Zed') : path.join(home, '.config', 'zed')
      return {
        detectDirs: [base],
        skillsPath: path.join(base, 'skills'),
        mcpConfigPath: path.join(base, 'settings.json')
      }
    }
  },
  {
    id: 'kiro',
    name: 'Kiro (AWS)',
    category: 'ide',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.kiro')],
      skillsPath: path.join(home, '.kiro', 'skills'),
      mcpConfigPath: path.join(home, '.kiro', 'settings', 'mcp.json')
    })
  },
  {
    id: 'trae',
    name: 'Trae IDE',
    category: 'ide',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.trae')],
      skillsPath: path.join(home, '.trae', 'skills'),
      mcpConfigPath: path.join(home, '.trae', 'mcp.json')
    })
  },

  // Extensions & Desktop Clients
  {
    id: 'cline',
    name: 'Cline',
    category: 'extension',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home, platform) => ({
      detectDirs: [
        path.join(home, '.cline'),
        path.join(appDataDir(home, platform), 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev')
      ],
      skillsPath: path.join(home, '.cline', 'skills'),
      mcpConfigPath: path.join(
        appDataDir(home, platform),
        'Code',
        'User',
        'globalStorage',
        'saoudrizwan.claude-dev',
        'settings',
        'cline_mcp_settings.json'
      )
    })
  },
  {
    id: 'roo-code',
    name: 'Roo Code',
    category: 'extension',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home, platform) => ({
      detectDirs: [
        path.join(home, '.roo'),
        path.join(appDataDir(home, platform), 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline')
      ],
      skillsPath: path.join(home, '.roo', 'skills'),
      mcpConfigPath: path.join(
        appDataDir(home, platform),
        'Code',
        'User',
        'globalStorage',
        'rooveterinaryinc.roo-cline',
        'settings',
        'mcp_settings.json'
      )
    })
  },
  {
    id: 'kilo-code',
    name: 'Kilo Code / CLI',
    category: 'extension',
    usesNativeAgentsDir: false,
    mcpFormat: 'kilo-jsonc',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.config', 'kilo')],
      skillsPath: path.join(home, '.config', 'kilo', 'skills'),
      mcpConfigPath: path.join(home, '.config', 'kilo', 'kilo.jsonc')
    })
  },
  {
    id: 'continue',
    name: 'Continue',
    category: 'extension',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home) => ({
      detectDirs: [path.join(home, '.continue')],
      skillsPath: path.join(home, '.continue', 'skills'),
      mcpConfigPath: path.join(home, '.continue', 'mcpServers', 'harness-adapter.json')
    })
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    category: 'extension',
    usesNativeAgentsDir: false,
    mcpFormat: 'mcpServers-json',
    resolvePaths: (home, platform) => ({
      detectDirs: [path.join(appDataDir(home, platform), 'Claude')],
      skillsPath: path.join(appDataDir(home, platform), 'Claude', 'skills'),
      mcpConfigPath: path.join(appDataDir(home, platform), 'Claude', 'claude_desktop_config.json')
    })
  }
]

