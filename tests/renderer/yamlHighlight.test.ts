import { describe, expect, it } from 'vitest'
import {
  isYamlFileName,
  tokenizeYaml,
  tokenizeYamlLine,
  type YamlToken
} from '../../src/renderer/src/utils/yamlHighlight'

function nonWs(tokens: YamlToken[]): Array<{ type: YamlToken['type']; text: string }> {
  return tokens.filter((t) => t.type !== 'whitespace')
}

describe('isYamlFileName', () => {
  it('detects .yaml and .yml extensions case-insensitively', () => {
    expect(isYamlFileName('config.yaml')).toBe(true)
    expect(isYamlFileName('config.yml')).toBe(true)
    expect(isYamlFileName('feature-workflow/config.YAML')).toBe(true)
    expect(isYamlFileName('nested/path/settings.YML')).toBe(true)
  })

  it('rejects non-YAML filenames', () => {
    expect(isYamlFileName('SKILL.md')).toBe(false)
    expect(isYamlFileName('package.json')).toBe(false)
    expect(isYamlFileName('config.toml')).toBe(false)
    expect(isYamlFileName('yaml')).toBe(false)
    expect(isYamlFileName('config.yaml.bak')).toBe(false)
  })
})

describe('tokenizeYamlLine', () => {
  it('tokenizes full-line and inline comments', () => {
    expect(nonWs(tokenizeYamlLine('# top-level comment'))).toEqual([
      { type: 'comment', text: '# top-level comment' }
    ])
    expect(nonWs(tokenizeYamlLine('  # indented comment'))).toEqual([
      { type: 'comment', text: '# indented comment' }
    ])
    expect(nonWs(tokenizeYamlLine('enabled: true # toggle on'))).toEqual([
      { type: 'key', text: 'enabled' },
      { type: 'punctuation', text: ':' },
      { type: 'booleanTrue', text: 'true' },
      { type: 'comment', text: '# toggle on' }
    ])
  })

  it('does not treat # inside quoted strings or mid-token URLs as comments', () => {
    expect(nonWs(tokenizeYamlLine('color: "#ff00aa"'))).toEqual([
      { type: 'key', text: 'color' },
      { type: 'punctuation', text: ':' },
      { type: 'string', text: '"#ff00aa"' }
    ])
    expect(nonWs(tokenizeYamlLine('url: https://example.com#section'))).toEqual([
      { type: 'key', text: 'url' },
      { type: 'punctuation', text: ':' },
      { type: 'value', text: 'https://example.com#section' }
    ])
  })

  it('tokenizes document start and end markers', () => {
    expect(nonWs(tokenizeYamlLine('---'))).toEqual([{ type: 'docMarker', text: '---' }])
    expect(nonWs(tokenizeYamlLine('...'))).toEqual([{ type: 'docMarker', text: '...' }])
    expect(nonWs(tokenizeYamlLine('--- # start'))).toEqual([
      { type: 'docMarker', text: '---' },
      { type: 'comment', text: '# start' }
    ])
  })

  it('tokenizes mapping keys, booleans, numbers, nulls, and strings', () => {
    expect(nonWs(tokenizeYamlLine('auto_sync: yes'))).toEqual([
      { type: 'key', text: 'auto_sync' },
      { type: 'punctuation', text: ':' },
      { type: 'booleanTrue', text: 'yes' }
    ])
    expect(nonWs(tokenizeYamlLine('dry_run: false'))).toEqual([
      { type: 'key', text: 'dry_run' },
      { type: 'punctuation', text: ':' },
      { type: 'booleanFalse', text: 'false' }
    ])
    expect(nonWs(tokenizeYamlLine('retries: 3'))).toEqual([
      { type: 'key', text: 'retries' },
      { type: 'punctuation', text: ':' },
      { type: 'number', text: '3' }
    ])
    expect(nonWs(tokenizeYamlLine('ratio: -1.5e2'))).toEqual([
      { type: 'key', text: 'ratio' },
      { type: 'punctuation', text: ':' },
      { type: 'number', text: '-1.5e2' }
    ])
    expect(nonWs(tokenizeYamlLine('hex: 0x2a'))).toEqual([
      { type: 'key', text: 'hex' },
      { type: 'punctuation', text: ':' },
      { type: 'number', text: '0x2a' }
    ])
    expect(nonWs(tokenizeYamlLine('empty_a: null'))).toEqual([
      { type: 'key', text: 'empty_a' },
      { type: 'punctuation', text: ':' },
      { type: 'null', text: 'null' }
    ])
    expect(nonWs(tokenizeYamlLine('empty_b: ~'))).toEqual([
      { type: 'key', text: 'empty_b' },
      { type: 'punctuation', text: ':' },
      { type: 'null', text: '~' }
    ])
    expect(nonWs(tokenizeYamlLine('"quoted:key": \'single\'\'s\''))).toEqual([
      { type: 'key', text: '"quoted:key"' },
      { type: 'punctuation', text: ':' },
      { type: 'string', text: "'single''s'" }
    ])
    expect(nonWs(tokenizeYamlLine('label: hello world'))).toEqual([
      { type: 'key', text: 'label' },
      { type: 'punctuation', text: ':' },
      { type: 'value', text: 'hello world' }
    ])
  })

  it('tokenizes list items and list-item mappings', () => {
    expect(nonWs(tokenizeYamlLine('  - item-one'))).toEqual([
      { type: 'listMarker', text: '-' },
      { type: 'value', text: 'item-one' }
    ])
    expect(nonWs(tokenizeYamlLine('  - name: demo'))).toEqual([
      { type: 'listMarker', text: '-' },
      { type: 'key', text: 'name' },
      { type: 'punctuation', text: ':' },
      { type: 'value', text: 'demo' }
    ])
  })

  it('tokenizes anchors, aliases, merge keys, tags, and flow collections', () => {
    expect(nonWs(tokenizeYamlLine('defaults: &base'))).toEqual([
      { type: 'key', text: 'defaults' },
      { type: 'punctuation', text: ':' },
      { type: 'anchor', text: '&base' }
    ])
    expect(nonWs(tokenizeYamlLine('  <<: *base'))).toEqual([
      { type: 'anchor', text: '<<' },
      { type: 'punctuation', text: ':' },
      { type: 'anchor', text: '*base' }
    ])
    expect(nonWs(tokenizeYamlLine('code: !!str 123'))).toEqual([
      { type: 'key', text: 'code' },
      { type: 'punctuation', text: ':' },
      { type: 'tag', text: '!!str' },
      { type: 'number', text: '123' }
    ])
    expect(nonWs(tokenizeYamlLine('arr: [1, true, "ok", null]'))).toEqual([
      { type: 'key', text: 'arr' },
      { type: 'punctuation', text: ':' },
      { type: 'punctuation', text: '[' },
      { type: 'number', text: '1' },
      { type: 'punctuation', text: ',' },
      { type: 'booleanTrue', text: 'true' },
      { type: 'punctuation', text: ',' },
      { type: 'string', text: '"ok"' },
      { type: 'punctuation', text: ',' },
      { type: 'null', text: 'null' },
      { type: 'punctuation', text: ']' }
    ])
    expect(nonWs(tokenizeYamlLine('obj: { a: 1, b: false }'))).toEqual([
      { type: 'key', text: 'obj' },
      { type: 'punctuation', text: ':' },
      { type: 'punctuation', text: '{' },
      { type: 'key', text: 'a' },
      { type: 'punctuation', text: ':' },
      { type: 'number', text: '1' },
      { type: 'punctuation', text: ',' },
      { type: 'key', text: 'b' },
      { type: 'punctuation', text: ':' },
      { type: 'booleanFalse', text: 'false' },
      { type: 'punctuation', text: '}' }
    ])
  })
})

describe('tokenizeYaml', () => {
  it('renders indented block scalar body lines as string tokens instead of keys', () => {
    const src = [
      'description: >-',
      '  Note: this line has a colon and true',
      '  # not a comment inside block scalar',
      '',
      '  Second paragraph: still string',
      'enabled: true'
    ].join('\n')

    const lines = tokenizeYaml(src)
    expect(nonWs(lines[0])).toEqual([
      { type: 'key', text: 'description' },
      { type: 'punctuation', text: ':' },
      { type: 'tag', text: '>-' }
    ])
    expect(nonWs(lines[1])).toEqual([
      { type: 'string', text: 'Note: this line has a colon and true' }
    ])
    expect(nonWs(lines[2])).toEqual([
      { type: 'string', text: '# not a comment inside block scalar' }
    ])
    expect(lines[3]).toEqual([])
    expect(nonWs(lines[4])).toEqual([{ type: 'string', text: 'Second paragraph: still string' }])
    expect(nonWs(lines[5])).toEqual([
      { type: 'key', text: 'enabled' },
      { type: 'punctuation', text: ':' },
      { type: 'booleanTrue', text: 'true' }
    ])
  })

  it('preserves exact round-trip text for every line including CRLF and complex YAML', () => {
    const samples = [
      '',
      '# comment only\n',
      [
        '---',
        '# Feature workflow config',
        'defaults: &base',
        '  enabled: true',
        '  retries: 3',
        '  timeout: null',
        'steps:',
        '  - <<: *base',
        '    name: "build:app" # inline',
        '    tags: [fast, false, 42]',
        '    meta: { owner: "team", active: on }',
        '    notes: |',
        '      key: not-a-key',
        '      # also string',
        '...',
        ''
      ].join('\n'),
      'a: 1\r\nb: "two"\r\nc: false\r\n'
    ]

    for (const src of samples) {
      const rebuilt = tokenizeYaml(src)
        .map((line) => line.map((t) => t.text).join(''))
        .join('\n')
      expect(rebuilt).toBe(src)
    }
  })
})
