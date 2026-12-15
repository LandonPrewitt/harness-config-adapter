import { describe, expect, it } from 'vitest'
import { fromNative, toNative } from '@core/harnesses/mcp'
import type { CanonicalMcpEntry, McpFormatKind } from '@shared/ipc'

const id = 'demo'
const local = { command: 'node', args: ['server.js', 'a b'], env: { TOKEN: 'secret' } }
const remote = { url: 'https://example.org/mcp', headers: { Authorization: 'Bearer secret' } }
const stdio: CanonicalMcpEntry = { id, enabled: true, transport: 'stdio', ...local }
const http: CanonicalMcpEntry = { id, enabled: true, transport: 'http', ...remote }
const sse: CanonicalMcpEntry = { ...http, transport: 'sse' }

describe('native MCP entries', () => {
  function roundTrip(format: McpFormatKind, entry: CanonicalMcpEntry, native: object) {
    expect(toNative(format, entry)).toStrictEqual(native)
    expect(fromNative(format, id, native)).toStrictEqual(entry)
  }

  it.each(['mcpServers-json', 'vscode-servers-json'] as const)('uses explicit transports in %s', format => {
    roundTrip(format, stdio, { type: 'stdio', ...local })
    roundTrip(format, http, { type: 'http', ...remote })
    roundTrip(format, sse, { type: 'sse', ...remote })
    expect(fromNative(format, id, local)).toStrictEqual(stdio)
    expect(() => toNative(format, { ...stdio, enabled: false })).toThrow()
  })

  it('preserves Codex HTTP headers and disabled state', () => {
    roundTrip('codex-toml', stdio, { ...local, enabled: true })
    roundTrip('codex-toml', { ...http, enabled: false }, {
      url: remote.url, http_headers: remote.headers, enabled: false
    })
    expect(fromNative('codex-toml', id, local)).toStrictEqual(stdio)
  })

  it.each(['opencode-mcp-json', 'kilo-jsonc'] as const)('packs argv in %s', format => {
    roundTrip(format, stdio, {
      type: 'local', command: [local.command, ...local.args], environment: local.env, enabled: true
    })
    roundTrip(format, http, { type: 'remote', ...remote, enabled: true })
  })

  it('maps Zed and Goose fields', () => {
    roundTrip('zed-context-servers-json', stdio, { ...local, enabled: true })
    roundTrip('zed-context-servers-json', http, { ...remote, enabled: true })
    roundTrip('goose-yaml', stdio, {
      type: 'stdio', name: id, cmd: local.command, args: local.args, envs: local.env, enabled: true
    })
    roundTrip('goose-yaml', http, {
      type: 'streamable_http', name: id, uri: remote.url, headers: remote.headers, enabled: true
    })
  })

  it('omits undefined properties and irrelevant registry defaults', () => {
    expect(toNative('mcpServers-json', { ...http, command: undefined, args: [], env: {} }))
      .toStrictEqual({ type: 'http', ...remote })
    expect(toNative('codex-toml', { ...stdio, headers: {}, url: undefined }))
      .toStrictEqual({ ...local, enabled: true })
    expect(fromNative('codex-toml', id, { command: 'x' }))
      .toStrictEqual({ id, transport: 'stdio', command: 'x', enabled: true })
  })

  it.each(['codex-toml', 'zed-context-servers-json', 'opencode-mcp-json', 'kilo-jsonc', 'goose-yaml'] as const)(
    'rejects unrepresentable SSE in %s', format => expect(() => toNative(format, sse)).toThrow()
  )

  it('rejects unsupported formats and misplaced credentials', () => {
    expect(() => toNative('none', stdio)).toThrow()
    expect(() => fromNative('none', id, local)).toThrow()
    expect(() => toNative('mcpServers-json', { ...stdio, headers: remote.headers })).toThrow()
    expect(() => toNative('codex-toml', { ...http, env: local.env })).toThrow()
    expect(() => fromNative('mcpServers-json', id, { ...local, headers: remote.headers })).toThrow()
    expect(() => fromNative('opencode-mcp-json', id, { type: 'local', command: [] })).toThrow()
  })

  it.each([
    null, [], {}, { command: ' ' }, { ...local, args: [1] }, { ...local, env: { TOKEN: undefined } },
    { ...local, enabled: 'false' }, { ...local, url: remote.url }, remote,
    { url: remote.url, bearer_token_env_var: 'TOKEN' }, { url: remote.url, env_http_headers: local.env }
  ])('rejects malformed or lossy Codex import %#', value => {
    expect(() => fromNative('codex-toml', id, value)).toThrow()
  })
})
