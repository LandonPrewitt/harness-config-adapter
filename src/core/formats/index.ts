import { isDeepStrictEqual } from 'node:util'
import { type Document, isMap, parseDocument } from 'yaml'
import type { McpFormatKind } from '@shared/ipc'
import { jsonDocument } from './json'
import { tomlDocument } from './toml'

const sections = {
  'mcpServers-json': 'mcpServers',
  'vscode-servers-json': 'servers',
  'opencode-mcp-json': 'mcp',
  'kilo-jsonc': 'mcp',
  'zed-context-servers-json': 'context_servers',
  'codex-toml': 'mcp_servers',
  'goose-yaml': 'extensions'
}

function mapping(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) {
    throw new Error('Expected a configuration object')
  }
}

function yamlDocument(text: string, key: string) {
  const doc: Document = parseDocument(text, { stringKeys: true })
  if (doc.contents === null) doc.contents = doc.createNode({})
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) {
    throw new Error('Invalid YAML configuration')
  }
  return {
    data: doc.toJS({ maxAliasCount: 0 }) as unknown,
    edit(id: string, value: unknown) {
      if (value === undefined) doc.deleteIn([key, id])
      else doc.setIn([key, id], doc.createNode(value))
      return doc.toString({ lineWidth: 0 }).replace(/\n/g, text.includes('\r\n') ? '\r\n' : '\n')
    }
  }
}

// Both JSONC and TOML parsers return dictionaries with null prototypes.
function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain)
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
  }
  return value
}

function open(format: McpFormatKind, input: string) {
  if (format === 'none' || !Object.hasOwn(sections, format)) throw new Error('Unsupported MCP format')
  const key = sections[format]
  const bom = input.startsWith('\uFEFF') ? '\uFEFF' : ''
  const text = input.slice(bom.length)
  const { data: raw, edit } = format === 'codex-toml' ? tomlDocument(text, key)
    : format === 'goose-yaml' ? yamlDocument(text, key)
    : jsonDocument(text, key)
  const data = plain(raw)
  mapping(data)
  const servers = Object.hasOwn(data, key) ? data[key] : {}
  mapping(servers)
  return { key, data, servers, edit, bom }
}

export function readServers(format: McpFormatKind, text: string): Record<string, unknown> {
  return open(format, text).servers
}

export function setServer(format: McpFormatKind, text: string, id: string, value: unknown): string {
  if (!id.trim() || /[\x00-\x1f\x7f]/.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) {
    throw new Error('Unsafe server ID')
  }
  const { key, data, servers, edit, bom } = open(format, text)
  if (value !== undefined) {
    mapping(value)
    if (!isDeepStrictEqual(value, JSON.parse(JSON.stringify(value)))) {
      throw new Error('Server must contain JSON-compatible data')
    }
  }
  if (Object.hasOwn(servers, id) ? isDeepStrictEqual(servers[id], value) : value === undefined) return text

  const result = bom + edit(id, value)
  const actual = open(format, result).data
  if (value === undefined) delete servers[id]
  else servers[id] = value
  // An implicit TOML parent disappears with its last child.
  if (Object.keys(servers).length || Object.hasOwn(actual, key)) data[key] = servers
  else delete data[key]
  if (!isDeepStrictEqual(actual, data)) throw new Error('Cannot safely edit this configuration')
  return result
}
