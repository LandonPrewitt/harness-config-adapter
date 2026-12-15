import { parse, stringify } from 'smol-toml'

// Parse complete statements so table-like lines in strings and arrays stay opaque.
function* statements(text: string) {
  let source = ''
  for (const line of text.split(/(?<=\n)/)) {
    source += line
    let parsed
    try {
      parsed = parse(source)
    } catch {
      // The whole document was validated first. A partial multiline value needs more lines.
      continue
    }
    yield { source, parsed }
    source = ''
  }
  if (source) throw new Error('Cannot safely split TOML statements')
}

export function tomlDocument(text: string, key: string) {
  const data = parse(text)
  return {
    data,
    edit(id: string, value: unknown) {
      let result = ''
      let atRoot = true
      let inServer = false
      let inParent = false
      for (const { source, parsed } of statements(text)) {
        const header = source.trimStart().startsWith('[')
        const section = parsed[key]
        const hasTarget = section && typeof section === 'object' && Object.hasOwn(section, id)
        if (header) {
          atRoot = false
          inServer = Boolean(hasTarget)
          inParent = !!section && typeof section === 'object' && !Object.keys(section).length
        }
        const assignment = !header && (
          (atRoot && hasTarget && Object.keys(section).length === 1) ||
          (inParent && Object.hasOwn(parsed, id))
        )
        if (!Object.keys(parsed).length || (!inServer && !assignment)) result += source
      }
      if (value !== undefined) {
        const eol = text.includes('\r\n') ? '\r\n' : '\n'
        if (result && !result.endsWith('\n')) result += eol
        result += stringify({ [key]: { [id]: value } }).replace(/\n/g, eol)
      }
      return result
    }
  }
}
