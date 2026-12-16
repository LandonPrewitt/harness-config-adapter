import { describe, expect, it } from 'vitest'
import {
  isJsonFileName,
  isJsoncFileName,
  tokenizeJson,
  validateAndFormatJson,
  type JsonToken
} from '../../src/renderer/src/utils/jsonHighlight'

function nonWs(tokens: JsonToken[]): Array<{ type: JsonToken['type']; text: string }> {
  return tokens.filter((t) => t.type !== 'whitespace')
}

describe('isJsonFileName', () => {
  it('detects .json and .jsonc extensions case-insensitively', () => {
    expect(isJsonFileName('index.json')).toBe(true)
    expect(isJsonFileName('tsconfig.jsonc')).toBe(true)
    expect(isJsonFileName('taste-skill/assets/backgrounds/index.JSON')).toBe(true)
    expect(isJsonFileName('settings.JSONC')).toBe(true)
  })

  it('rejects non-JSON filenames', () => {
    expect(isJsonFileName('config.yaml')).toBe(false)
    expect(isJsonFileName('SKILL.md')).toBe(false)
    expect(isJsonFileName('json')).toBe(false)
    expect(isJsonFileName('index.json.bak')).toBe(false)
  })

  it('distinguishes .jsonc from .json', () => {
    expect(isJsoncFileName('settings.jsonc')).toBe(true)
    expect(isJsoncFileName('settings.JSONC')).toBe(true)
    expect(isJsoncFileName('settings.json')).toBe(false)
  })
})

describe('tokenizeJson', () => {
  it('tokenizes object keys, strings with escaped quotes and colons, numbers, booleans, null, and punctuation', () => {
    const src =
      '{"title": "say \\"hi: there\\"", "count": -42, "ratio": 1.5e-3, "ok": true, "off": false, "empty": null}'
    const lines = tokenizeJson(src)
    expect(lines).toHaveLength(1)
    expect(nonWs(lines[0])).toEqual([
      { type: 'punctuation', text: '{' },
      { type: 'key', text: '"title"' },
      { type: 'punctuation', text: ':' },
      { type: 'string', text: '"say \\"hi: there\\""' },
      { type: 'punctuation', text: ',' },
      { type: 'key', text: '"count"' },
      { type: 'punctuation', text: ':' },
      { type: 'number', text: '-42' },
      { type: 'punctuation', text: ',' },
      { type: 'key', text: '"ratio"' },
      { type: 'punctuation', text: ':' },
      { type: 'number', text: '1.5e-3' },
      { type: 'punctuation', text: ',' },
      { type: 'key', text: '"ok"' },
      { type: 'punctuation', text: ':' },
      { type: 'booleanTrue', text: 'true' },
      { type: 'punctuation', text: ',' },
      { type: 'key', text: '"off"' },
      { type: 'punctuation', text: ':' },
      { type: 'booleanFalse', text: 'false' },
      { type: 'punctuation', text: ',' },
      { type: 'key', text: '"empty"' },
      { type: 'punctuation', text: ':' },
      { type: 'null', text: 'null' },
      { type: 'punctuation', text: '}' }
    ])
  })

  it('tokenizes JSONC line comments and multi-line block comments', () => {
    const src = [
      '{',
      '  // line comment',
      '  /* block',
      '     comment */',
      '  "url": "https://example.com/*not-a-comment*/" // trailing',
      '}'
    ].join('\n')

    const lines = tokenizeJson(src)
    expect(nonWs(lines[1])).toEqual([{ type: 'comment', text: '// line comment' }])
    expect(nonWs(lines[2])).toEqual([{ type: 'comment', text: '/* block' }])
    expect(nonWs(lines[3])).toEqual([{ type: 'comment', text: '     comment */' }])
    expect(nonWs(lines[4])).toEqual([
      { type: 'key', text: '"url"' },
      { type: 'punctuation', text: ':' },
      { type: 'string', text: '"https://example.com/*not-a-comment*/"' },
      { type: 'comment', text: '// trailing' }
    ])
  })

  it('preserves exact round-trip text for every line including CRLF and complex JSONC', () => {
    const samples = [
      '',
      '{}',
      '{"a":[1,2,3],"b":{"nested":true,"nil":null}}',
      [
        '{',
        '  // header',
        '  /* multi',
        '     line */',
        '  "key:with:colons": "val \\"quoted\\"",',
        '  "nums": [0, -10, 3.14, 2E+5],',
        '  "flags": [true, false, null]',
        '}',
        ''
      ].join('\n'),
      '{\r\n  "a": 1,\r\n  "b": "two"\r\n}\r\n'
    ]

    for (const src of samples) {
      const rebuilt = tokenizeJson(src)
        .map((line) => line.map((t) => t.text).join(''))
        .join('\n')
      expect(rebuilt).toBe(src)
    }
  })
})

describe('validateAndFormatJson', () => {
  it('validates and pretty-prints minified JSON with 2-space indentation', () => {
    const result = validateAndFormatJson('{"name":"demo","items":[1,true,null]}')
    expect(result.valid).toBe(true)
    expect(result.errorLine).toBeUndefined()
    expect(result.pretty).toBe(
      [
        '{',
        '  "name": "demo",',
        '  "items": [',
        '    1,',
        '    true,',
        '    null',
        '  ]',
        '}'
      ].join('\n')
    )
  })

  it('returns valid: false with errorLine and errorMessage for invalid JSON', () => {
    const bad = ['{', '  "a": 1', '  "b": 2', '}'].join('\n')
    const result = validateAndFormatJson(bad)
    expect(result.valid).toBe(false)
    expect(result.errorLine).toBe(3)
    expect(result.errorMessage).toBeTruthy()
  })

  it('rejects comments in strict JSON mode and accepts them in JSONC mode', () => {
    const jsonc = ['{', '  // comment', '  "enabled": true,', '}'].join('\n')
    const strictRes = validateAndFormatJson(jsonc, false)
    expect(strictRes.valid).toBe(false)
    expect(strictRes.errorLine).toBe(2)

    const jsoncRes = validateAndFormatJson(jsonc, true)
    expect(jsoncRes.valid).toBe(true)
    expect(jsoncRes.pretty).toContain('// comment')
    expect(jsoncRes.pretty).toContain('"enabled": true')
  })
})
