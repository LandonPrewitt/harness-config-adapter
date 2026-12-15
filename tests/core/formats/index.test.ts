import { describe, expect, it } from 'vitest'
import { readServers, setServer } from '@core/formats'

const server = { command: 'node', args: ['a', 'b'], env: { TOKEN: 'literal' } }
const cases = [
  ['mcpServers-json', 'mcpServers'],
  ['vscode-servers-json', 'servers'],
  ['opencode-mcp-json', 'mcp'],
  ['kilo-jsonc', 'mcp'],
  ['zed-context-servers-json', 'context_servers'],
  ['codex-toml', 'mcp_servers'],
  ['goose-yaml', 'extensions']
] as const

describe.each(cases)('%s', (format, key) => {
  it('creates, replaces and removes literal keys without affecting siblings', () => {
    expect(readServers(format, '')).toEqual({})
    const id = 'a.b'
    const first = setServer(format, '', id, server)
    expect(first).toContain(key)
    expect(setServer(format, first, id, server)).toBe(first)
    const both = setServer(format, first, 'other', server)
    const changed = setServer(format, both, id, { enabled: false })
    expect(readServers(format, changed)).toEqual({ [id]: { enabled: false }, other: server })
    const remaining = setServer(format, changed, id, undefined)
    expect(readServers(format, remaining)).toEqual({ other: server })
    expect(setServer(format, remaining, id, undefined)).toBe(remaining)
    expect(readServers(format, setServer(format, remaining, 'other', undefined))).toEqual({})
  })

  it('rejects invalid documents, unsafe identifiers and lossy values', () => {
    for (const text of ['[', format === 'codex-toml' ? key + ' = []' : '{"' + key + '":[]}']) {
      expect(() => setServer(format, text, 'test', server)).toThrow()
    }
    for (const id of ['', '__proto__', 'x\ny']) expect(() => setServer(format, '', id, server)).toThrow()
    expect(() => setServer(format, '', 'test', { x: undefined })).toThrow()
  })
})

it('preserves JSONC comments around deleted properties and trailing commas', () => {
  const text = '\uFEFF{ "mcp": { "old": {}, /* keep */ "next": {}, }, "theme": 1 }'
  for (const id of ['old', 'next']) {
    const result = setServer('kilo-jsonc', text, id, undefined)
    expect(result).toContain('/* keep */')
    expect(result).toContain('"theme": 1')
    expect(result.startsWith('\uFEFF')).toBe(true)
  }
  expect(() => readServers('kilo-jsonc', '{"mcp":{},"mcp":{}}')).toThrow()
})

it('keeps YAML comments and unrelated extensions', () => {
  const text = '# settings\ntheme: dark # keep\nextensions:\n  local: { enabled: true }\n'
  const result = setServer('goose-yaml', text, 'extra', server)
  expect(result).toContain('# settings')
  expect(result).toContain('theme: dark # keep')
  expect(readServers('goose-yaml', result).local).toEqual({ enabled: true })
})

it('handles quoted TOML names, nested tables and multiline strings', () => {
  const prefix = 'note = """\n[mcp_servers."a.b"]\n"""\n'
  const suffix = '# keep\n[other]\nvalue = 2 # untouched\n'
  const text = prefix + '[mcp_servers."a.b"]\nx = 1\n[mcp_servers."a.b".env]\nA = "old"\n' + suffix
  const result = setServer('codex-toml', text, 'a.b', server)
  expect(result).toContain(prefix)
  expect(result).toContain(suffix)
  expect(readServers('codex-toml', result)).toEqual({ 'a.b': server })
})

it('edits dotted TOML assignments and leaves sibling assignments alone', () => {
  const text = 'mcp_servers.local.command = "local"\nmcp_servers.old.command = "old"\n'
  const result = setServer('codex-toml', text, 'old', server)
  expect(result).toContain('mcp_servers.local.command = "local"')
  expect(readServers('codex-toml', result).old).toEqual(server)
})

it('keeps comments when initializing a document', () => {
  expect(setServer('goose-yaml', '# settings', 'test', server)).toContain('# settings')
  expect(setServer('kilo-jsonc', '// settings', 'test', server)).toContain('// settings')
  expect(() => setServer('kilo-jsonc', '/* invalid', 'test', server)).toThrow()
})
