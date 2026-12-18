import path from 'node:path'
import { applyEdits, createScanner, parse, parseTree, type ParseError } from 'jsonc-parser'
import { digest, readText, writeChecked } from '../state/store'

export async function inspectLegacyOpenCodeRegistration(configPath: string, managed?: string) {
  if (!managed?.startsWith('opencode-pkg:')) return undefined
  const packageName = managed.slice('opencode-pkg:'.length)
  const raw = await readText(configPath)
  if (!packageName || !raw?.trim()) return undefined
  const errors: ParseError[] = []
  const root = parseTree(raw, errors, { allowTrailingComma: true })
  const properties = root?.children?.filter(prop => prop.children?.[0]?.value === 'plugin') ?? []
  if (errors.length || root?.type !== 'object' || properties.length > 1) {
    throw new Error('Cannot safely read OpenCode’s legacy plugin list.')
  }
  const list = properties[0]?.children?.[1]
  if (!list) return undefined
  if (list.type !== 'array') throw new Error('Cannot safely read OpenCode’s legacy plugin list.')
  const entries = list.children ?? []
  const matches = entries.filter(node => node.type === 'string' && node.value === packageName)
  if (matches.length > 1) throw new Error(`Cannot determine which "${packageName}" entry the adapter added.`)
  const [match] = matches
  if (!match) return undefined

  // Delete just the owned value and one comma, leaving JSONC comments and other entries intact.
  const scanner = createScanner(raw, true)
  scanner.setPosition(match.offset + match.length)
  scanner.scan()
  if (raw[scanner.getTokenOffset()] !== ',' && entries[0] !== match) {
    const previous = entries[entries.indexOf(match) - 1]
    scanner.setPosition(previous.offset + previous.length)
    scanner.scan()
  }
  const edits = [{ offset: match.offset, length: match.length, content: '' }]
  if (raw[scanner.getTokenOffset()] === ',') edits.push({ offset: scanner.getTokenOffset(), length: 1, content: '' })
  return { raw, next: applyEdits(raw, edits), packageName, fingerprint: digest(raw) }
}

export async function removeLegacyOpenCodeRegistration(configPath: string, managed: string) {
  const change = await inspectLegacyOpenCodeRegistration(configPath, managed)
  if (change) await writeChecked(configPath, change.raw, change.next)
}

/** Respect current and legacy package registrations without taking ownership. */
export async function hasContextModeRegistration(configPath: string, bundle: string) {
  const raw = await readText(configPath)
  if (!raw?.trim()) return false
  const errors: ParseError[] = []
  const config = parse(raw, errors, { allowTrailingComma: true })
  if (errors.length) throw new Error('Cannot safely inspect OpenCode registrations.')
  return [config?.plugin, config?.plugins].some(entries =>
    Array.isArray(entries) && entries.some(entry => {
      const spec = Array.isArray(entry) ? entry[0] : entry?.package ?? entry
      return typeof spec === 'string' && (/^context-mode(?:@.+)?$/.test(spec) ||
        (path.isAbsolute(spec) && !path.relative(spec, bundle)))
    }))
}
