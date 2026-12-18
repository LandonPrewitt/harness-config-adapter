import type { CanonicalMcpEntry, McpFormatKind } from '@shared/ipc'

type Fields = Record<string, unknown>
type Transport = CanonicalMcpEntry['transport']
interface Schema {
  types?: Partial<Record<Transport, string>>
  enabled?: boolean
  argv?: boolean
  command?: string
  env?: string
  url?: string
  headers?: string
}

const typed = { types: { stdio: 'stdio', http: 'http', sse: 'sse' } }
const opencode = { types: { stdio: 'local', http: 'remote' }, argv: true, env: 'environment', enabled: true }
const schemas: Record<Exclude<McpFormatKind, 'none'>, Schema> = {
  'mcpServers-json': typed,
  'vscode-servers-json': typed,
  'codex-toml': { headers: 'http_headers', enabled: true },
  'opencode-mcp-json': opencode,
  'kilo-jsonc': opencode,
  'zed-context-servers-json': { enabled: true },
  'goose-yaml': {
    types: { stdio: 'stdio', http: 'streamable_http' },
    command: 'cmd', env: 'envs', url: 'uri', enabled: true
  }
}

function schema(format: McpFormatKind) {
  if (format === 'none' || !Object.hasOwn(schemas, format)) throw new Error('Unsupported MCP format')
  return { command: 'command', env: 'env', url: 'url', headers: 'headers', ...schemas[format] }
}

function record(value: unknown): Fields {
  if (!value || typeof value !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error('Expected an MCP object')
  }
  return value as Fields
}

function checkKeys(fields: Fields, allowed: string[]): void {
  for (const key of Object.keys(fields)) {
    if (!allowed.includes(key)) throw new Error(`Unsupported MCP field: ${key}`)
  }
}

function required(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid MCP ${field}`)
  return value
}

function strings(value: unknown): string[] {
  if (!Array.isArray(value) || [...value].some(item => typeof item !== 'string')) {
    throw new Error('Invalid MCP argument list')
  }
  return [...value]
}

function dictionary(value: unknown): Record<string, string> {
  const map = record(value)
  if (Object.values(map).some(item => typeof item !== 'string')) {
    throw new Error('Expected string MCP environment variables or headers')
  }
  return { ...map } as Record<string, string>
}

export class McpCompatibilityError extends Error {}

export function toNative(format: McpFormatKind, entry: CanonicalMcpEntry): Fields {
  const s = schema(format)
  checkKeys(record(entry), ['id', 'transport', 'enabled', 'command', 'args', 'env', 'url', 'headers'])
  const { id, transport, enabled, command, url, args = [], env = {}, headers = {} } = entry
  required(id, 'id')
  if (typeof enabled !== 'boolean') {
    throw new Error(`Invalid MCP enabled state for ${format}`)
  }
  if (!['stdio', 'http', 'sse'].includes(transport)) {
    throw new Error(`Invalid MCP transport for ${format}`)
  }
  const result: Fields = {}
  if (s.types) result.type = s.types[transport]
  if (s.enabled) result.enabled = enabled
  if (format === 'goose-yaml') result.name = id

  if (transport === 'stdio') {
    if (url !== undefined || Object.keys(dictionary(headers)).length) {
      throw new Error('Cannot preserve URL or headers on stdio')
    }
    const executable = required(command, 'command')
    const argv = strings(args)
    result[s.command] = s.argv ? [executable, ...argv] : executable
    if (!s.argv && (entry.args !== undefined || format === 'goose-yaml')) result.args = argv
    if (entry.env !== undefined) result[s.env] = dictionary(env)
  } else {
    if (command !== undefined || strings(args).length || Object.keys(dictionary(env)).length) {
      throw new Error('Cannot preserve command, arguments or environment on remote MCP')
    }
    result[s.url] = required(url, 'URL')
    if (entry.headers !== undefined) result[s.headers] = dictionary(headers)
  }
  if (!enabled && !s.enabled) {
    throw new McpCompatibilityError(`Unsupported MCP enabled state for ${format}`)
  }
  if (transport === 'sse' && !s.types?.sse) {
    throw new McpCompatibilityError(`Unsupported MCP transport for ${format}`)
  }
  return result
}

export function fromNative(format: McpFormatKind, id: string, value: unknown): CanonicalMcpEntry {
  const s = schema(format)
  const fields = record(value)
  required(id, 'id')
  const allowed: string[] = []
  let enabled = true
  if (s.enabled) {
    allowed.push('enabled')
    if ('enabled' in fields) {
      if (typeof fields.enabled !== 'boolean') throw new Error('Invalid MCP enabled state')
      enabled = fields.enabled
    }
  }
  if (format === 'goose-yaml') {
    allowed.push('name')
    if (fields.name !== id) throw new Error('MCP name must match server ID')
  }

  let transport: Transport = s.url in fields ? 'http' : 'stdio'
  if (s.types) {
    allowed.push('type')
    if ('type' in fields || s.argv || format === 'goose-yaml') {
      const type = required(fields.type, 'type')
      if (type === s.types.stdio) transport = 'stdio'
      else if (type === s.types.http) transport = 'http'
      else if (type === s.types.sse) transport = 'sse'
      else throw new Error(`Unsupported MCP transport for ${format}`)
    }
  }

  const entry: CanonicalMcpEntry = { id, transport, enabled }
  if (transport === 'stdio') {
    checkKeys(fields, [...allowed, s.command, s.env, ...(s.argv ? [] : ['args'])])
    if (s.argv) {
      const [command, ...args] = strings(fields[s.command])
      entry.command = required(command, 'command')
      entry.args = args
    } else {
      entry.command = required(fields[s.command], 'command')
      if ('args' in fields) entry.args = strings(fields.args)
    }
    if (s.env in fields) entry.env = dictionary(fields[s.env])
  } else {
    checkKeys(fields, [...allowed, s.url, s.headers])
    entry.url = required(fields[s.url], 'URL')
    if (s.headers in fields) entry.headers = dictionary(fields[s.headers])
  }
  return entry
}
