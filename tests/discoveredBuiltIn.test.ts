import { describe, expect, it } from 'vitest'
import { detectBuiltInAsset } from '../src/main/sources/discoveredAssets'

describe('detectBuiltInAsset', () => {
  it('detects Claude Code synced skills on both Windows and POSIX paths', () => {
    const winRes = detectBuiltInAsset(
      'claude-code',
      'skill',
      'android-widget-builder',
      'C:\\Users\\lando\\.claude\\skills\\synced\\f99fd568-1234-5678-9abc-def012345678\\android-widget-builder'
    )
    expect(winRes.isBuiltIn).toBe(true)
    expect(winRes.reason).toContain('Claude Code')
    expect(winRes.reason?.toLowerCase()).toContain('synced')

    const posixRes = detectBuiltInAsset(
      'claude-code',
      'skill',
      'android-widget-builder',
      '/home/lando/.claude/skills/synced/f99fd568-1234-5678-9abc-def012345678/android-widget-builder'
    )
    expect(posixRes.isBuiltIn).toBe(true)
    expect(posixRes.reason).toContain('Claude Code')
  })

  it('detects Claude Code plugins cache, marketplaces, bundled, and official cache metadata', () => {
    expect(
      detectBuiltInAsset(
        'claude-code',
        'plugin',
        'official-plugin',
        'C:\\Users\\lando\\.claude\\plugins\\cache\\official-plugin'
      )
    ).toEqual({ isBuiltIn: true, reason: 'Prepackaged with Claude Code' })

    expect(
      detectBuiltInAsset(
        'claude-code',
        'plugin',
        'claude-plugins-official',
        '/Users/lando/.claude/plugins/marketplaces/claude-plugins-official'
      )
    ).toEqual({ isBuiltIn: true, reason: 'Prepackaged with Claude Code' })

    expect(
      detectBuiltInAsset(
        'claude-code',
        'plugin',
        'bundled-ext',
        '/Users/lando/.claude/plugins/bundled/bundled-ext'
      )
    ).toEqual({ isBuiltIn: true, reason: 'Prepackaged with Claude Code' })

    expect(
      detectBuiltInAsset(
        'claude-code',
        'plugin',
        'plugins',
        'C:\\Users\\lando\\.claude\\plugins',
        '2 items found (cache, known_marketplaces.json)'
      ).isBuiltIn
    ).toBe(true)

    expect(
      detectBuiltInAsset(
        'claude-code',
        'plugin',
        'plugins',
        'C:\\Users\\lando\\.claude\\plugins',
        '1 item found (cache)'
      ).isBuiltIn
    ).toBe(true)
  })

  it('detects OpenAI Codex CLI .system skills and assets', () => {
    const res = detectBuiltInAsset(
      'codex-cli',
      'skill',
      'skill-creator',
      'C:\\Users\\lando\\.codex\\skills\\.system\\skill-creator'
    )
    expect(res).toEqual({ isBuiltIn: true, reason: 'Prepackaged with OpenAI Codex CLI' })
  })

  it('detects Google Antigravity builtin assets', () => {
    expect(
      detectBuiltInAsset(
        'antigravity',
        'skill',
        'agy-customizations',
        'C:\\Users\\lando\\.t3\\userdata\\antigravity-acp\\builtin\\skills\\agy-customizations'
      )
    ).toEqual({ isBuiltIn: true, reason: 'Prepackaged with Google Antigravity' })

    expect(
      detectBuiltInAsset(
        'antigravity',
        'agent',
        'planner.md',
        '/home/lando/.gemini/antigravity/builtin/agents/planner.md'
      )
    ).toEqual({ isBuiltIn: true, reason: 'Prepackaged with Google Antigravity' })
  })

  it('detects Cursor prepackaged skills and bundled assets', () => {
    expect(
      detectBuiltInAsset(
        'cursor',
        'skill',
        'create-rule',
        'C:\\Users\\lando\\.cursor\\skills-cursor\\create-rule'
      )
    ).toEqual({ isBuiltIn: true, reason: 'Prepackaged with Cursor' })

    expect(
      detectBuiltInAsset(
        'cursor',
        'instruction',
        'default.md',
        '/Users/lando/.cursor/bundled/instructions/default.md'
      )
    ).toEqual({ isBuiltIn: true, reason: 'Prepackaged with Cursor' })
  })

  it('detects generic cross-harness built-in paths and IDs across all 5 kinds', () => {
    expect(
      detectBuiltInAsset(
        'opencode',
        'skill',
        'helper',
        '/home/user/.config/opencode/default-skills/helper'
      ).isBuiltIn
    ).toBe(true)

    expect(
      detectBuiltInAsset(
        'gemini-cli',
        'agent',
        'triage.md',
        '/home/user/.gemini/built-in/agents/triage.md'
      ).isBuiltIn
    ).toBe(true)

    expect(
      detectBuiltInAsset(
        'custom-harness',
        'instruction',
        'base.md',
        'C:\\tools\\harness\\prepackaged\\instructions\\base.md'
      ).isBuiltIn
    ).toBe(true)

    expect(
      detectBuiltInAsset(
        'custom-harness',
        'plugin',
        'vendor-pack',
        '/opt/harness/vendor/vendor-pack'
      ).isBuiltIn
    ).toBe(true)

    expect(
      detectBuiltInAsset(
        'custom-harness',
        'mcp',
        'builtin',
        'C:\\Users\\lando\\.custom\\mcp.json',
        'Configured in mcp.json node server.js'
      ).isBuiltIn
    ).toBe(true)

    expect(
      detectBuiltInAsset(
        'antigravity',
        'mcp',
        'internal-tools',
        'C:\\Users\\lando\\.gemini\\config\\mcp_config.json',
        'Configured in mcp_config.json node C:\\app\\antigravity-acp\\builtin\\mcp\\index.js'
      ).isBuiltIn
    ).toBe(true)
  })

  it('returns isBuiltIn: false for normal user skills, agents, plugins, instructions, and MCPs', () => {
    expect(
      detectBuiltInAsset(
        'claude-code',
        'skill',
        'my-custom-skill',
        'C:\\Users\\lando\\.claude\\skills\\my-custom-skill'
      )
    ).toEqual({ isBuiltIn: false })

    expect(
      detectBuiltInAsset(
        'claude-code',
        'agent',
        'code-reviewer.md',
        'C:\\Users\\lando\\.claude\\agents\\code-reviewer.md'
      )
    ).toEqual({ isBuiltIn: false })

    expect(
      detectBuiltInAsset(
        'claude-code',
        'plugin',
        'plugins',
        'C:\\Users\\lando\\.claude\\plugins',
        '2 items found (my-plugin, team-helpers)'
      )
    ).toEqual({ isBuiltIn: false })

    expect(
      detectBuiltInAsset(
        'codex-cli',
        'instruction',
        'codex-cli-agents.md',
        'C:\\Users\\lando\\.codex\\AGENTS.md',
        'Pre-existing global AGENTS.md'
      )
    ).toEqual({ isBuiltIn: false })

    expect(
      detectBuiltInAsset(
        'claude-code',
        'mcp',
        'github',
        'C:\\Users\\lando\\.claude.json',
        'Configured in .claude.json npx -y @modelcontextprotocol/server-github'
      )
    ).toEqual({ isBuiltIn: false })
  })
})
