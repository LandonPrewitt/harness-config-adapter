import {
  applyEdits,
  format,
  parse,
  printParseErrorCode,
  type ParseError
} from 'jsonc-parser'

export type JsonTokenType =
  | 'key'
  | 'string'
  | 'number'
  | 'booleanTrue'
  | 'booleanFalse'
  | 'null'
  | 'punctuation'
  | 'comment'
  | 'whitespace'
  | 'plain'

export interface JsonToken {
  type: JsonTokenType
  text: string
}

export interface JsonValidationResult {
  valid: boolean
  errorMessage?: string
  errorLine?: number
  pretty?: string
}

export interface JsonFoldRange {
  startLine: number
  endLine: number
  openChar: '{' | '['
  closeChar: '}' | ']'
  hiddenLines: number
  trailingComma: boolean
}

export const JSON_TOKEN_CLASS: Record<JsonTokenType, string> = {
  key: 'text-sky-300',
  string: 'text-emerald-300',
  number: 'text-amber-300',
  booleanTrue: 'text-emerald-400 font-medium',
  booleanFalse: 'text-rose-300 font-medium',
  null: 'text-slate-400 italic',
  punctuation: 'text-slate-400',
  comment: 'text-slate-500 italic',
  whitespace: '',
  plain: 'text-slate-100'
}

const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/
const IDENT_CONT_RE = /[A-Za-z0-9_$]/

const PARSE_ERROR_MESSAGES: Record<string, string> = {
  InvalidSymbol: 'Invalid symbol',
  InvalidNumberFormat: 'Invalid number format',
  PropertyNameExpected: 'Property name expected',
  ValueExpected: 'Value expected',
  ColonExpected: 'Expected ":"',
  CommaExpected: 'Expected ","',
  CloseBraceExpected: 'Expected "}"',
  CloseBracketExpected: 'Expected "]"',
  EndOfFileExpected: 'Unexpected trailing content',
  InvalidCommentToken: 'Comments are not allowed in standard JSON',
  UnexpectedEndOfComment: 'Unterminated block comment',
  UnexpectedEndOfString: 'Unterminated string literal',
  UnexpectedEndOfNumber: 'Unexpected end of number',
  InvalidUnicode: 'Invalid Unicode escape sequence',
  InvalidEscapeCharacter: 'Invalid escape character',
  InvalidCharacter: 'Invalid character'
}

export function isJsonFileName(name: string): boolean {
  return /\.(json|jsonc)$/i.test(name.trim())
}

export function isJsoncFileName(name: string): boolean {
  return /\.jsonc$/i.test(name.trim())
}

function scanString(line: string, start: number): number {
  let i = start + 1
  while (i < line.length) {
    if (line[i] === '\\' && i + 1 < line.length) {
      i += 2
      continue
    }
    if (line[i] === '"') {
      return i + 1
    }
    i++
  }
  return line.length
}

function isFollowedByColon(lines: string[], startLineIdx: number, startPos: number): boolean {
  let lineIdx = startLineIdx
  let pos = startPos
  let inBlockComment = false

  while (lineIdx < lines.length) {
    const rawLine = lines[lineIdx]
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine

    while (pos < line.length) {
      if (inBlockComment) {
        const closeIdx = line.indexOf('*/', pos)
        if (closeIdx === -1) {
          pos = line.length
          break
        }
        pos = closeIdx + 2
        inBlockComment = false
        continue
      }

      const ch = line[pos]
      if (ch === ' ' || ch === '\t') {
        pos++
        continue
      }
      if (ch === '/' && line[pos + 1] === '/') {
        pos = line.length
        break
      }
      if (ch === '/' && line[pos + 1] === '*') {
        inBlockComment = true
        pos += 2
        continue
      }
      return ch === ':'
    }

    lineIdx++
    pos = 0
  }

  return false
}

function matchKeyword(line: string, pos: number, keyword: string): boolean {
  if (!line.startsWith(keyword, pos)) return false
  const next = line[pos + keyword.length]
  return next === undefined || !IDENT_CONT_RE.test(next)
}

export function tokenizeJson(content: string): JsonToken[][] {
  const lines = content.split('\n')
  const result: JsonToken[][] = []
  let inBlockComment = false

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx]
    const hasCr = rawLine.endsWith('\r')
    const line = hasCr ? rawLine.slice(0, -1) : rawLine
    const tokens: JsonToken[] = []
    let pos = 0

    while (pos < line.length) {
      if (inBlockComment) {
        const closeIdx = line.indexOf('*/', pos)
        if (closeIdx === -1) {
          tokens.push({ type: 'comment', text: line.slice(pos) })
          pos = line.length
        } else {
          tokens.push({ type: 'comment', text: line.slice(pos, closeIdx + 2) })
          pos = closeIdx + 2
          inBlockComment = false
        }
        continue
      }

      const ch = line[pos]

      // Whitespace
      if (ch === ' ' || ch === '\t') {
        let end = pos + 1
        while (end < line.length && (line[end] === ' ' || line[end] === '\t')) end++
        tokens.push({ type: 'whitespace', text: line.slice(pos, end) })
        pos = end
        continue
      }

      // Line comment
      if (ch === '/' && line[pos + 1] === '/') {
        tokens.push({ type: 'comment', text: line.slice(pos) })
        pos = line.length
        continue
      }

      // Block comment start
      if (ch === '/' && line[pos + 1] === '*') {
        const closeIdx = line.indexOf('*/', pos + 2)
        if (closeIdx === -1) {
          tokens.push({ type: 'comment', text: line.slice(pos) })
          pos = line.length
          inBlockComment = true
        } else {
          tokens.push({ type: 'comment', text: line.slice(pos, closeIdx + 2) })
          pos = closeIdx + 2
        }
        continue
      }

      // Quoted string (or object key if followed by ':')
      if (ch === '"') {
        const end = scanString(line, pos)
        const isClosed = end > pos + 1 && line[end - 1] === '"'
        const isKey = isClosed && isFollowedByColon(lines, lineIdx, end)
        tokens.push({ type: isKey ? 'key' : 'string', text: line.slice(pos, end) })
        pos = end
        continue
      }

      // Punctuation
      if (ch === '{' || ch === '}' || ch === '[' || ch === ']' || ch === ':' || ch === ',') {
        tokens.push({ type: 'punctuation', text: ch })
        pos++
        continue
      }

      // Numbers
      if (ch === '-' || (ch >= '0' && ch <= '9')) {
        const numMatch = line.slice(pos).match(NUMBER_RE)
        if (numMatch) {
          const nextChar = line[pos + numMatch[0].length]
          if (nextChar === undefined || !IDENT_CONT_RE.test(nextChar)) {
            tokens.push({ type: 'number', text: numMatch[0] })
            pos += numMatch[0].length
            continue
          }
        }
      }

      // Booleans and null
      if (ch === 't' && matchKeyword(line, pos, 'true')) {
        tokens.push({ type: 'booleanTrue', text: 'true' })
        pos += 4
        continue
      }
      if (ch === 'f' && matchKeyword(line, pos, 'false')) {
        tokens.push({ type: 'booleanFalse', text: 'false' })
        pos += 5
        continue
      }
      if (ch === 'n' && matchKeyword(line, pos, 'null')) {
        tokens.push({ type: 'null', text: 'null' })
        pos += 4
        continue
      }

      // Fallback plain characters
      let end = pos + 1
      while (
        end < line.length &&
        line[end] !== ' ' &&
        line[end] !== '\t' &&
        line[end] !== '"' &&
        line[end] !== '{' &&
        line[end] !== '}' &&
        line[end] !== '[' &&
        line[end] !== ']' &&
        line[end] !== ':' &&
        line[end] !== ',' &&
        !(line[end] === '/' && (line[end + 1] === '/' || line[end + 1] === '*'))
      ) {
        end++
      }
      tokens.push({ type: 'plain', text: line.slice(pos, end) })
      pos = end
    }

    if (hasCr) {
      tokens.push({ type: 'whitespace', text: '\r' })
    }

    result.push(tokens)
  }

  return result
}

function offsetToLine(content: string, offset: number): number {
  let line = 1
  const limit = Math.min(offset, content.length)
  for (let i = 0; i < limit; i++) {
    if (content[i] === '\n') line++
  }
  return line
}

function hasJsonComments(content: string): boolean {
  const tokenized = tokenizeJson(content)
  for (const line of tokenized) {
    for (const token of line) {
      if (token.type === 'comment') return true
    }
  }
  return false
}

export function validateAndFormatJson(
  content: string,
  isJsonc = false
): JsonValidationResult {
  if (!content.trim()) {
    return { valid: true, pretty: '' }
  }

  const errors: ParseError[] = []
  const parsed = parse(content, errors, {
    disallowComments: !isJsonc,
    allowTrailingComma: isJsonc,
    allowEmptyContent: false
  })

  if (errors.length > 0) {
    const first = errors[0]
    const codeName = printParseErrorCode(first.error)
    return {
      valid: false,
      errorLine: offsetToLine(content, first.offset),
      errorMessage: PARSE_ERROR_MESSAGES[codeName] ?? 'Invalid JSON syntax'
    }
  }

  if (!isJsonc) {
    try {
      const strictParsed = JSON.parse(content)
      return {
        valid: true,
        pretty: JSON.stringify(strictParsed, null, 2)
      }
    } catch (err) {
      return {
        valid: false,
        errorLine: 1,
        errorMessage: err instanceof Error ? err.message : 'Invalid JSON syntax'
      }
    }
  }

  // JSONC: preserve comments using jsonc-parser's formatter when comments exist
  if (hasJsonComments(content)) {
    const edits = format(content, undefined, {
      tabSize: 2,
      insertSpaces: true,
      eol: '\n'
    })
    return {
      valid: true,
      pretty: applyEdits(content, edits)
    }
  }

  return {
    valid: true,
    pretty: JSON.stringify(parsed, null, 2)
  }
}

export function computeJsonFoldRanges(lines: JsonToken[][]): Map<number, JsonFoldRange> {
  const ranges = new Map<number, JsonFoldRange>()
  const stack: Array<{ startLine: number; openChar: '{' | '[' }> = []

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx]
    for (let tokenIdx = 0; tokenIdx < line.length; tokenIdx++) {
      const token = line[tokenIdx]
      if (token.type !== 'punctuation') continue

      if (token.text === '{' || token.text === '[') {
        stack.push({ startLine: lineIdx, openChar: token.text })
      } else if (token.text === '}' || token.text === ']') {
        const expectedOpen: '{' | '[' = token.text === '}' ? '{' : '['
        let matchIdx = -1
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].openChar === expectedOpen) {
            matchIdx = s
            break
          }
        }
        if (matchIdx === -1) continue

        const opener = stack[matchIdx]
        stack.length = matchIdx

        if (lineIdx > opener.startLine) {
          let trailingComma = false
          for (let k = tokenIdx + 1; k < line.length; k++) {
            if (line[k].type === 'whitespace') continue
            if (line[k].type === 'punctuation' && line[k].text === ',') {
              trailingComma = true
            }
            break
          }

          const existing = ranges.get(opener.startLine)
          if (!existing || lineIdx >= existing.endLine) {
            ranges.set(opener.startLine, {
              startLine: opener.startLine,
              endLine: lineIdx,
              openChar: opener.openChar,
              closeChar: token.text,
              hiddenLines: lineIdx - opener.startLine,
              trailingComma
            })
          }
        }
      }
    }
  }

  return ranges
}
