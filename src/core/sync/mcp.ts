import fs from 'node:fs/promises'
import path from 'node:path'
import type { CanonicalMcpEntry, HarnessStatus } from '../../shared/ipc'
import { readServers, setServer } from '../formats'
import { fromNative, toNative } from '../harnesses/mcp'
import { digest, readText, writeChecked } from '../state/store'

export async function readRegistry(root: string) {
  const file = path.join(root, 'mcps.json')
  const raw = await readText(file)
  const data = JSON.parse(raw ?? '{}')
  if (data?.version !== 1 || !data.servers || typeof data.servers !== 'object' ||
      Array.isArray(data.servers)) throw new Error('Invalid central MCP registry')
  const entries = Object.entries<Partial<CanonicalMcpEntry>>(data.servers).map(([id, server]) => {
    if (!server || typeof server !== 'object' || Array.isArray(server) ||
        (server.enabled !== undefined && typeof server.enabled !== 'boolean')) {
      throw new Error('Invalid central MCP server')
    }
    return {
      ...server, id, enabled: server.enabled ?? true,
      transport: server.transport ?? (server.url ? 'http' : 'stdio')
    }
  })
  return { file, data, raw, entries }
}

export async function readConfig(h: HarnessStatus) {
  const file = h.mcpConfigPath!
  const raw = await readText(file)
  const servers = readServers(h.mcpFormat, raw ?? '')
  return { raw, servers }
}

export function current(servers: Record<string, unknown>, id: string) {
  return Object.hasOwn(servers, id) ? digest([servers[id]]) : 'missing'
}

export async function commitMcp(
  root: string, h: HarnessStatus, entry: CanonicalMcpEntry, expected: string,
  resolution?: { backup: string; adopt: boolean }
) {
  const file = h.mcpConfigPath!
  const { id } = entry
  const registry = await readRegistry(root)
  const central = registry.entries.find(e => e.id === id)
  if (digest(central) !== digest(entry)) throw new Error('Central MCP changed. Preview again.')
  const { raw, servers } = await readConfig(h)
  if (current(servers, id) !== expected) throw new Error('MCP target changed. Preview again.')
  if (resolution) {
    await fs.mkdir(path.dirname(resolution.backup), { recursive: true })
    await fs.writeFile(resolution.backup, resolution.adopt ? registry.raw! : raw!,
      { flag: 'wx', mode: 0o600 })
    if (resolution.adopt) {
      const { id: _, ...adopted } = fromNative(h.mcpFormat, id, servers[id])
      registry.data.servers[id] = adopted
      await writeChecked(registry.file, registry.raw, JSON.stringify(registry.data, null, 2) + '\n')
      return expected
    }
  }
  const value = entry.enabled ? toNative(h.mcpFormat, entry) : undefined
  const next = setServer(h.mcpFormat, raw ?? '', id, value)
  const parsed = readServers(h.mcpFormat, next)
  const fingerprint = current(parsed, id)
  if (fingerprint !== (entry.enabled ? digest([value]) : 'missing')) {
    throw new Error('MCP edit failed round-trip validation')
  }
  await writeChecked(file, raw, next)
  return fingerprint
}
