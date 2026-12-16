export type YamlTokenType =
  | 'comment'
  | 'docMarker'
  | 'key'
  | 'punctuation'
  | 'listMarker'
  | 'booleanTrue'
  | 'booleanFalse'
  | 'null'
  | 'number'
  | 'string'
  | 'anchor'
  | 'tag'
  | 'value'
  | 'whitespace'
  | 'plain'

export interface YamlToken {
  type: YamlTokenType
  text: string
}

export const YAML_TOKEN_CLASS: Record<YamlTokenType, string> = {
  comment: 'text-slate-500 italic',
  docMarker: 'text-violet-400 font-semibold',
  key: 'text-sky-300',
  punctuation: 'text-slate-400',
  listMarker: 'text-indigo-400 font-semibold',
  booleanTrue: 'text-emerald-400 font-medium',
  booleanFalse: 'text-rose-300 font-medium',
  null: 'text-slate-400 italic',
  number: 'text-amber-300',
  string: 'text-emerald-300',
  anchor: 'text-fuchsia-300',
  tag: 'text-violet-300',
  value: 'text-slate-100',
  whitespace: '',
  plain: 'text-slate-200'
}

const BLOCK_SCALAR_HEADER_RE = /^[|>](?:[+-]\d*|\d*[+-]?)$/
const BOOLEAN_TRUE_RE = /^(?:true|yes|on)$/i
const BOOLEAN_FALSE_RE = /^(?:false|no|off)$/i
const NULL_RE = /^(?:null|~)$/i
const NUMBER_RE =
  /^(?:[+-]?(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|0x[0-9a-fA-F]+|0o[0-7]+|[+-]?(?:\.inf|\.Inf|\.INF)|\.nan|\.NaN|\.NAN)$/

export function isYamlFileName(name: string): boolean {
  return /\.(ya?ml)$/i.test(name.trim())
}

function classifyScalar(raw: string): YamlTokenType {
  if (BOOLEAN_TRUE_RE.test(raw)) return 'booleanTrue'
  if (BOOLEAN_FALSE_RE.test(raw)) return 'booleanFalse'
  if (NULL_RE.test(raw)) return 'null'
  if (NUMBER_RE.test(raw)) return 'number'
  return 'value'
}

function scanQuoted(str: string, start: number): number {
  const quote = str[start]
  let i = start + 1
  if (quote === '"') {
    while (i < str.length) {
      if (str[i] === '\\' && i + 1 < str.length) {
        i += 2
        continue
      }
      if (str[i] === '"') {
        return i + 1
      }
      i++
    }
    return str.length
  }
  // Single-quoted YAML string: '' is an escaped single quote
  while (i < str.length) {
    if (str[i] === "'") {
      if (str[i + 1] === "'") {
        i += 2
        continue
      }
      return i + 1
    }
    i++
  }
  return str.length
}

function findUnquotedMappingColon(str: string, start: number, inFlow: boolean): number {
  let i = start
  while (i < str.length) {
    const ch = str[i]
    if (ch === '#' && (i === start || str[i - 1] === ' ' || str[i - 1] === '\t')) {
      return -1
    }
    if (ch === '"' || ch === "'") {
      // Quotes inside an unquoted key aren't standard; abort unquoted key scan
      return -1
    }
    if (ch === '[' || ch === ']' || ch === '{' || ch === '}' || ch === ',') {
      return -1
    }
    if (ch === ':') {
      const next = str[i + 1]
      if (
        next === undefined ||
        next === ' ' ||
        next === '\t' ||
        (inFlow && (next === ',' || next === '}' || next === ']'))
      ) {
        return i
      }
    }
    i++
  }
  return -1
}

function emitMappingKey(
  tokens: YamlToken[],
  str: string,
  start: number,
  colonIndex: number,
  isQuoted: boolean
): void {
  const rawKey = str.slice(start, colonIndex)
  const wsMatch = rawKey.match(/([ \t]+)$/)
  const keyText = wsMatch ? rawKey.slice(0, rawKey.length - wsMatch[1].length) : rawKey
  if (keyText.length > 0) {
    const type: YamlTokenType = !isQuoted && keyText === '<<' ? 'anchor' : 'key'
    tokens.push({ type, text: keyText })
  }
  if (wsMatch) {
    tokens.push({ type: 'whitespace', text: wsMatch[1] })
  }
  tokens.push({ type: 'punctuation', text: ':' })
}

function tryConsumeMappingKey(
  tokens: YamlToken[],
  str: string,
  start: number,
  inFlow: boolean
): number {
  if (start >= str.length) return -1
  const ch = str[start]

  if (ch === '"' || ch === "'") {
    const endQuote = scanQuoted(str, start)
    // Only a mapping key if the quote actually closed and is followed by optional spaces + ':'
    if (endQuote > start + 1 && str[endQuote - 1] === ch) {
      let j = endQuote
      while (j < str.length && (str[j] === ' ' || str[j] === '\t')) j++
      if (str[j] === ':') {
        const next = str[j + 1]
        if (
          next === undefined ||
          next === ' ' ||
          next === '\t' ||
          (inFlow && (next === ',' || next === '}' || next === ']'))
        ) {
          emitMappingKey(tokens, str, start, j, true)
          return j + 1
        }
      }
    }
    return -1
  }

  // Cannot start an unquoted mapping key with flow/comment/directive indicators
  if (
    ch === '#' ||
    ch === '[' ||
    ch === ']' ||
    ch === '{' ||
    ch === '}' ||
    ch === ',' ||
    ch === '&' ||
    ch === '*' ||
    ch === '!' ||
    ch === '|' ||
    ch === '>'
  ) {
    return -1
  }

  const colonIndex = findUnquotedMappingColon(str, start, inFlow)
  if (colonIndex > start) {
    emitMappingKey(tokens, str, start, colonIndex, false)
    return colonIndex + 1
  }

  return -1
}

function tokenizeValue(segment: string, tokens: YamlToken[]): void {
  let pos = 0
  let flowDepth = 0
  let flowMappingDepth = 0
  const flowStack: ('[' | '{')[] = []
  let expectFlowKey = false

  while (pos < segment.length) {
    const ch = segment[pos]

    // Whitespace
    if (ch === ' ' || ch === '\t') {
      let end = pos + 1
      while (end < segment.length && (segment[end] === ' ' || segment[end] === '\t')) end++
      tokens.push({ type: 'whitespace', text: segment.slice(pos, end) })
      pos = end
      continue
    }

    // Comment (at start of value segment or after whitespace)
    if (ch === '#' && (pos === 0 || segment[pos - 1] === ' ' || segment[pos - 1] === '\t')) {
      tokens.push({ type: 'comment', text: segment.slice(pos) })
      return
    }

    // Flow delimiters
    if (ch === '[') {
      tokens.push({ type: 'punctuation', text: ch })
      flowDepth++
      flowStack.push('[')
      expectFlowKey = false
      pos++
      continue
    }
    if (ch === '{') {
      tokens.push({ type: 'punctuation', text: ch })
      flowDepth++
      flowMappingDepth++
      flowStack.push('{')
      expectFlowKey = true
      pos++
      continue
    }
    if (ch === ']' || ch === '}') {
      tokens.push({ type: 'punctuation', text: ch })
      const popped = flowStack.pop()
      if (flowDepth > 0) flowDepth--
      if (popped === '{' && flowMappingDepth > 0) flowMappingDepth--
      expectFlowKey = false
      pos++
      continue
    }
    if (ch === ',' && flowDepth > 0) {
      tokens.push({ type: 'punctuation', text: ch })
      expectFlowKey = flowStack[flowStack.length - 1] === '{'
      pos++
      continue
    }

    // Mapping key inside a flow object `{ key: val }`
    if (flowMappingDepth > 0 && expectFlowKey) {
      const afterColon = tryConsumeMappingKey(tokens, segment, pos, true)
      if (afterColon !== -1) {
        expectFlowKey = false
        pos = afterColon
        continue
      }
      expectFlowKey = false
    }

    // Quoted string
    if (ch === '"' || ch === "'") {
      const end = scanQuoted(segment, pos)
      tokens.push({ type: 'string', text: segment.slice(pos, end) })
      pos = end
      continue
    }

    // Anchor or alias (&name / *name)
    if (ch === '&' || ch === '*') {
      let end = pos + 1
      while (
        end < segment.length &&
        !/[\s,\[\]{}]/.test(segment[end])
      ) {
        end++
      }
      if (end > pos + 1) {
        tokens.push({ type: 'anchor', text: segment.slice(pos, end) })
        pos = end
        continue
      }
    }

    // Tag (!tag / !!str)
    if (ch === '!') {
      let end = pos + 1
      while (end < segment.length && !/[\s,\[\]{}]/.test(segment[end])) {
        end++
      }
      tokens.push({ type: 'tag', text: segment.slice(pos, end) })
      pos = end
      continue
    }

    // Block scalar indicator (|, >, |-, >-, |+, >+, |2, etc.)
    if (flowDepth === 0 && (ch === '|' || ch === '>')) {
      let end = pos + 1
      while (end < segment.length && segment[end] !== ' ' && segment[end] !== '\t') {
        end++
      }
      const candidate = segment.slice(pos, end)
      if (BLOCK_SCALAR_HEADER_RE.test(candidate)) {
        tokens.push({ type: 'tag', text: candidate })
        pos = end
        continue
      }
    }

    // Unquoted scalar chunk
    let end = pos
    while (end < segment.length) {
      const c = segment[end]
      if (c === '#' && end > pos && (segment[end - 1] === ' ' || segment[end - 1] === '\t')) {
        break
      }
      if (flowDepth > 0 && (c === ',' || c === ']' || c === '}')) {
        break
      }
      end++
    }

    const rawChunk = segment.slice(pos, end)
    const trailingWsMatch = rawChunk.match(/([ \t]+)$/)
    const scalarText = trailingWsMatch
      ? rawChunk.slice(0, rawChunk.length - trailingWsMatch[1].length)
      : rawChunk

    if (scalarText.length > 0) {
      tokens.push({ type: classifyScalar(scalarText), text: scalarText })
    }
    if (trailingWsMatch) {
      tokens.push({ type: 'whitespace', text: trailingWsMatch[1] })
    }
    pos = end
  }
}

function tokenizeYamlLineInner(line: string): YamlToken[] {
  if (line.length === 0) return []

  const tokens: YamlToken[] = []
  let pos = 0

  // Leading whitespace
  const leadingWs = line.match(/^[ \t]+/)
  if (leadingWs) {
    tokens.push({ type: 'whitespace', text: leadingWs[0] })
    pos = leadingWs[0].length
  }

  if (pos >= line.length) return tokens

  // Full-line comment
  if (line[pos] === '#') {
    tokens.push({ type: 'comment', text: line.slice(pos) })
    return tokens
  }

  // Document start/end markers at column 0
  if (pos === 0) {
    const docMatch = line.match(/^(---|\.\.\.)(?=$|[ \t])/)
    if (docMatch) {
      tokens.push({ type: 'docMarker', text: docMatch[1] })
      pos = docMatch[1].length
      if (pos < line.length) {
        tokenizeValue(line.slice(pos), tokens)
      }
      return tokens
    }
  }

  // Sequence item markers (`- ` or nested `- - `)
  while (pos < line.length && line[pos] === '-') {
    const next = line[pos + 1]
    if (next === undefined || next === ' ' || next === '\t') {
      tokens.push({ type: 'listMarker', text: '-' })
      pos += 1
      const ws = line.slice(pos).match(/^[ \t]+/)
      if (ws) {
        tokens.push({ type: 'whitespace', text: ws[0] })
        pos += ws[0].length
      }
      if (pos >= line.length) return tokens
      if (line[pos] === '#') {
        tokens.push({ type: 'comment', text: line.slice(pos) })
        return tokens
      }
    } else {
      break
    }
  }

  // Mapping key at current position
  const afterColon = tryConsumeMappingKey(tokens, line, pos, false)
  if (afterColon !== -1) {
    pos = afterColon
    if (pos < line.length) {
      tokenizeValue(line.slice(pos), tokens)
    }
    return tokens
  }

  // Plain value line (e.g., list item scalar, continuation line)
  tokenizeValue(line.slice(pos), tokens)
  return tokens
}

export function tokenizeYamlLine(line: string): YamlToken[] {
  if (line.endsWith('\r')) {
    const inner = tokenizeYamlLineInner(line.slice(0, -1))
    inner.push({ type: 'whitespace', text: '\r' })
    return inner
  }
  return tokenizeYamlLineInner(line)
}

function getLeadingIndent(line: string): number {
  let width = 0
  for (let i = 0; i < line.length; i++) {
    if (line[i] === ' ') width += 1
    else if (line[i] === '\t') width += 2
    else break
  }
  return width
}

function startsBlockScalar(tokens: YamlToken[]): boolean {
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i]
    if (t.type === 'whitespace' || t.type === 'comment') continue
    return t.type === 'tag' && BLOCK_SCALAR_HEADER_RE.test(t.text)
  }
  return false
}

function tokenizeBlockScalarBodyLine(line: string): YamlToken[] {
  if (line.length === 0) return []
  const hasCr = line.endsWith('\r')
  const core = hasCr ? line.slice(0, -1) : line
  const tokens: YamlToken[] = []

  const leadingWs = core.match(/^[ \t]+/)
  if (leadingWs) {
    tokens.push({ type: 'whitespace', text: leadingWs[0] })
    const rest = core.slice(leadingWs[0].length)
    if (rest.length > 0) {
      tokens.push({ type: 'string', text: rest })
    }
  } else if (core.length > 0) {
    tokens.push({ type: 'string', text: core })
  }

  if (hasCr) {
    tokens.push({ type: 'whitespace', text: '\r' })
  }
  return tokens
}

export function tokenizeYaml(content: string): YamlToken[][] {
  const lines = content.split('\n')
  const result: YamlToken[][] = []

  let blockParentIndent = -1
  let blockScalarIndent: number | null = null

  for (const line of lines) {
    if (blockParentIndent >= 0) {
      const trimmed = line.trim()
      if (trimmed.length === 0) {
        result.push(line.length === 0 ? [] : [{ type: 'whitespace', text: line }])
        continue
      }

      const indent = getLeadingIndent(line)
      if (blockScalarIndent === null) {
        if (indent > blockParentIndent) {
          blockScalarIndent = indent
          result.push(tokenizeBlockScalarBodyLine(line))
          continue
        }
        blockParentIndent = -1
        blockScalarIndent = null
      } else if (indent >= blockScalarIndent || indent > blockParentIndent) {
        result.push(tokenizeBlockScalarBodyLine(line))
        continue
      } else {
        blockParentIndent = -1
        blockScalarIndent = null
      }
    }

    const lineTokens = tokenizeYamlLine(line)
    result.push(lineTokens)

    if (startsBlockScalar(lineTokens)) {
      blockParentIndent = getLeadingIndent(line)
      blockScalarIndent = null
    }
  }

  return result
}
