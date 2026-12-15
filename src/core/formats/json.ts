import {
  applyEdits, createScanner, findNodeAtLocation, getNodeValue, modify, parseTree,
  type Node, type ParseError
} from 'jsonc-parser'

function checkKeys(node: Node) {
  const names = new Set<string>()
  for (const child of node.children ?? []) {
    if (child.type === 'property') {
      const name = child.children![0].value
      if (names.has(name)) throw new Error('Duplicate JSON key')
      names.add(name)
    }
    checkKeys(child)
  }
}

export function jsonDocument(input: string, key: string) {
  const first = createScanner(input, true)
  first.scan()
  const text = first.getTokenOffset() === input.length ? (input ? input + '\n' : '') + '{}\n' : input
  const errors: ParseError[] = []
  const root = parseTree(text, errors, { allowTrailingComma: true })
  if (!root || errors.length) throw new Error('Invalid JSON configuration')
  checkKeys(root)
  return {
    data: getNodeValue(root) as unknown,
    edit(id: string, value: unknown) {
      const path = [key, id]
      if (value !== undefined) {
        return applyEdits(text, modify(text, path, value, {
          formattingOptions: { insertSpaces: true, tabSize: 2, eol: text.includes('\r\n') ? '\r\n' : '\n' }
        }))
      }
      // Delete only the property and its separator, leaving adjacent comments intact.
      const property = findNodeAtLocation(root, path)!.parent!
      const { offset, length } = property
      const edits = [{ offset, length, content: '' }]
      const scanner = createScanner(text, true)
      scanner.setPosition(offset + length)
      scanner.scan()
      if (text[scanner.getTokenOffset()] === ',') {
        edits.push({ offset: scanner.getTokenOffset(), length: 1, content: '' })
      } else {
        const siblings = property.parent!.children!
        const previous = siblings[siblings.indexOf(property) - 1]
        if (previous) {
          scanner.setPosition(previous.offset + previous.length)
          scanner.scan()
          if (text[scanner.getTokenOffset()] !== ',') throw new Error('Missing JSON separator')
          edits.push({ offset: scanner.getTokenOffset(), length: 1, content: '' })
        }
      }
      return applyEdits(text, edits)
    }
  }
}
