import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { parseDocument } from 'yaml'
import { AnimatedModal, FadeSlide, IconButton, Tooltip } from './ui'
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  CopyIcon,
  EyeIcon,
  LayoutGridIcon,
  PencilIcon,
  RefreshCwIcon,
  SaveIcon,
  WandIcon,
  XIcon
} from './icons/AnimatedIcons'
import {
  YAML_TOKEN_CLASS,
  isYamlFileName,
  tokenizeYaml,
  type YamlToken
} from '../utils/yamlHighlight'
import {
  JSON_TOKEN_CLASS,
  computeJsonFoldRanges,
  isJsonFileName,
  isJsoncFileName,
  tokenizeJson,
  validateAndFormatJson,
  type JsonToken,
  type JsonValidationResult
} from '../utils/jsonHighlight'

interface MarkdownEditorModalProps {
  open?: boolean
  title: string
  value: string
  saving: boolean
  saveLabel?: string
  isMarkdown?: boolean
  isYaml?: boolean
  isJson?: boolean
  onChange: (next: string) => void
  onSave: () => Promise<void>
  onClose: () => void
}

type EditorMode = 'preview' | 'split' | 'edit'

interface YamlValidationResult {
  valid: boolean
  errorLine: number | null
  errorMessage: string | null
}

function validateYaml(content: string): YamlValidationResult {
  if (!content.trim()) {
    return { valid: true, errorLine: null, errorMessage: null }
  }
  const doc = parseDocument(content)
  if (doc.errors.length === 0) {
    return { valid: true, errorLine: null, errorMessage: null }
  }
  const first = doc.errors[0]
  const line = first.linePos?.[0]?.line ?? null
  const firstLineMsg = first.message.split(/\r?\n/)[0]?.trim() || 'Invalid YAML syntax'
  return {
    valid: false,
    errorLine: line,
    errorMessage: firstLineMsg
  }
}

const YamlTokenLine: React.FC<{ tokens: YamlToken[] }> = ({ tokens }) => {
  if (tokens.length === 0) {
    return <>&#8203;</>
  }
  return (
    <>
      {tokens.map((token, idx) =>
        token.type === 'whitespace' ? (
          <React.Fragment key={idx}>{token.text}</React.Fragment>
        ) : (
          <span key={idx} className={YAML_TOKEN_CLASS[token.type]}>
            {token.text}
          </span>
        )
      )}
    </>
  )
}

const YamlHighlightedLines: React.FC<{ content: string }> = ({ content }) => {
  const tokenized = useMemo(() => tokenizeYaml(content), [content])
  return (
    <>
      {tokenized.map((lineTokens, idx) => (
        <div key={idx} className="min-h-[1.625em]">
          <YamlTokenLine tokens={lineTokens} />
        </div>
      ))}
    </>
  )
}

interface YamlCodeEditorProps {
  value: string
  errorLine: number | null
  onChange: (next: string) => void
}

const YamlCodeEditor: React.FC<YamlCodeEditorProps> = ({ value, errorLine, onChange }) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const preRef = useRef<HTMLPreElement | null>(null)
  const gutterRef = useRef<HTMLDivElement | null>(null)

  const tokenizedLines = useMemo(() => tokenizeYaml(value), [value])
  const lineCount = tokenizedLines.length

  const syncScroll = (target: HTMLTextAreaElement): void => {
    if (preRef.current) {
      preRef.current.scrollTop = target.scrollTop
      preRef.current.scrollLeft = target.scrollLeft
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = target.scrollTop
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const el = e.currentTarget
      const start = el.selectionStart
      const end = el.selectionEnd
      const nextValue = value.slice(0, start) + '  ' + value.slice(end)
      onChange(nextValue)
      window.requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 2
          textareaRef.current.selectionEnd = start + 2
        }
      })
    }
  }

  return (
    <div className="relative flex h-full min-h-0 rounded-lg bg-[#0b0e14] border border-slate-800 focus-within:border-indigo-500 transition-colors overflow-hidden">
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="select-none overflow-hidden bg-[#090c12] border-r border-slate-800/80 py-3.5 text-right font-mono text-xs leading-[1.625] text-slate-600 shrink-0 min-w-[2.75rem]"
      >
        <div className="pb-12">
          {Array.from({ length: lineCount }, (_, idx) => {
            const lineNum = idx + 1
            const isError = errorLine === lineNum
            return (
              <div
                key={lineNum}
                className={`px-2.5 min-h-[1.625em] ${
                  isError ? 'bg-rose-500/15 text-rose-400 font-semibold' : ''
                }`}
              >
                {lineNum}
              </div>
            )
          })}
        </div>
      </div>

      <div className="relative flex-1 min-w-0 h-full overflow-hidden">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre p-3.5 font-mono text-xs leading-[1.625]"
        >
          <div className="pb-12 pr-12">
            {tokenizedLines.map((lineTokens, idx) => {
              const isError = errorLine === idx + 1
              return (
                <div
                  key={idx}
                  className={`min-h-[1.625em] ${isError ? 'bg-rose-500/10 -mx-3.5 px-3.5' : ''}`}
                >
                  <YamlTokenLine tokens={lineTokens} />
                </div>
              )
            })}
          </div>
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => syncScroll(e.currentTarget)}
          onKeyDown={handleKeyDown}
          wrap="off"
          spellCheck={false}
          aria-label="YAML editor"
          className="relative z-10 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent p-3.5 font-mono text-xs leading-[1.625] text-transparent caret-indigo-400 selection:bg-indigo-500/30 focus:outline-none"
        />
      </div>
    </div>
  )
}

interface YamlPreviewProps {
  content: string
  errorLine: number | null
}

const YamlPreview: React.FC<YamlPreviewProps> = ({ content, errorLine }) => {
  const [copied, setCopied] = useState(false)
  const tokenizedLines = useMemo(() => tokenizeYaml(content), [content])

  const handleCopy = (): void => {
    void navigator.clipboard.writeText(content).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    })
  }

  return (
    <div className="relative flex flex-col h-full min-h-0 rounded-lg bg-[#0b0e14] border border-slate-800 overflow-hidden">
      <div className="absolute top-2.5 right-2.5 z-10">
        <IconButton
          tooltip={copied ? 'Copied' : 'Copy YAML'}
          tooltipSide="left"
          size="xs"
          variant="subtle"
          onClick={handleCopy}
        >
          {copied ? <CheckIcon size={13} className="text-emerald-400" /> : <CopyIcon size={13} />}
        </IconButton>
      </div>

      {!content.trim() ? (
        <div className="p-4 text-xs text-slate-500 italic">Nothing to preview.</div>
      ) : (
        <div className="flex-1 overflow-auto py-3 font-mono text-xs leading-[1.625]">
          <div className="min-w-max">
            {tokenizedLines.map((lineTokens, idx) => {
              const lineNum = idx + 1
              const isError = errorLine === lineNum
              return (
                <div
                  key={lineNum}
                  className={`flex items-start transition-colors ${
                    isError ? 'bg-rose-500/10' : 'hover:bg-slate-800/35'
                  }`}
                >
                  <span
                    className={`select-none shrink-0 w-11 pr-3 text-right ${
                      isError ? 'text-rose-400 font-semibold' : 'text-slate-600'
                    }`}
                  >
                    {lineNum}
                  </span>
                  <span className="whitespace-pre pr-12">
                    <YamlTokenLine tokens={lineTokens} />
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

const JsonTokenLine: React.FC<{ tokens: JsonToken[] }> = ({ tokens }) => {
  if (tokens.length === 0) {
    return <>&#8203;</>
  }
  return (
    <>
      {tokens.map((token, idx) =>
        token.type === 'whitespace' ? (
          <React.Fragment key={idx}>{token.text}</React.Fragment>
        ) : (
          <span key={idx} className={JSON_TOKEN_CLASS[token.type]}>
            {token.text}
          </span>
        )
      )}
    </>
  )
}

const JsonHighlightedLines: React.FC<{ content: string }> = ({ content }) => {
  const tokenized = useMemo(() => tokenizeJson(content), [content])
  return (
    <>
      {tokenized.map((lineTokens, idx) => (
        <div key={idx} className="min-h-[1.625em]">
          <JsonTokenLine tokens={lineTokens} />
        </div>
      ))}
    </>
  )
}

interface JsonCodeEditorProps {
  value: string
  errorLine: number | null
  onChange: (next: string) => void
}

const JsonCodeEditor: React.FC<JsonCodeEditorProps> = ({ value, errorLine, onChange }) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const preRef = useRef<HTMLPreElement | null>(null)
  const gutterRef = useRef<HTMLDivElement | null>(null)

  const tokenizedLines = useMemo(() => tokenizeJson(value), [value])
  const lineCount = tokenizedLines.length

  const syncScroll = (target: HTMLTextAreaElement): void => {
    if (preRef.current) {
      preRef.current.scrollTop = target.scrollTop
      preRef.current.scrollLeft = target.scrollLeft
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = target.scrollTop
    }
  }

  const setCursor = (pos: number, endPos = pos): void => {
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = pos
        textareaRef.current.selectionEnd = endPos
      }
    })
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd

    if (e.key === 'Tab') {
      e.preventDefault()
      if (e.shiftKey) {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1
        let removeCount = 0
        if (value.startsWith('  ', lineStart)) {
          removeCount = 2
        } else if (value[lineStart] === ' ' || value[lineStart] === '\t') {
          removeCount = 1
        }
        if (removeCount > 0) {
          const nextValue = value.slice(0, lineStart) + value.slice(lineStart + removeCount)
          const nextStart = Math.max(lineStart, start - removeCount)
          const nextEnd = Math.max(lineStart, end - removeCount)
          onChange(nextValue)
          setCursor(nextStart, nextEnd)
        }
      } else {
        const nextValue = value.slice(0, start) + '  ' + value.slice(end)
        onChange(nextValue)
        setCursor(start + 2)
      }
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      const lineStart = value.lastIndexOf('\n', start - 1) + 1
      const currentLineBeforeCursor = value.slice(lineStart, start)
      const indentMatch = currentLineBeforeCursor.match(/^[ \t]*/)
      const baseIndent = indentMatch ? indentMatch[0] : ''
      const trimmedBefore = currentLineBeforeCursor.trimEnd()
      const lastCharBefore = trimmedBefore[trimmedBefore.length - 1]
      const nextCharAfter = value[end]

      const opensBlock = lastCharBefore === '{' || lastCharBefore === '['
      const closesMatchingBlock =
        (lastCharBefore === '{' && nextCharAfter === '}') ||
        (lastCharBefore === '[' && nextCharAfter === ']')

      if (opensBlock && closesMatchingBlock) {
        const insertion = `\n${baseIndent}  \n${baseIndent}`
        const nextValue = value.slice(0, start) + insertion + value.slice(end)
        onChange(nextValue)
        setCursor(start + 1 + baseIndent.length + 2)
      } else if (opensBlock) {
        const insertion = `\n${baseIndent}  `
        const nextValue = value.slice(0, start) + insertion + value.slice(end)
        onChange(nextValue)
        setCursor(start + insertion.length)
      } else {
        const insertion = `\n${baseIndent}`
        const nextValue = value.slice(0, start) + insertion + value.slice(end)
        onChange(nextValue)
        setCursor(start + insertion.length)
      }
    }
  }

  return (
    <div className="relative flex h-full min-h-0 rounded-lg bg-[#0b0e14] border border-slate-800 focus-within:border-indigo-500 transition-colors overflow-hidden">
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="select-none overflow-hidden bg-[#090c12] border-r border-slate-800/80 py-3.5 text-right font-mono text-xs leading-[1.625] text-slate-600 shrink-0 min-w-[2.75rem]"
      >
        <div className="pb-12">
          {Array.from({ length: lineCount }, (_, idx) => {
            const lineNum = idx + 1
            const isError = errorLine === lineNum
            return (
              <div
                key={lineNum}
                className={`px-2.5 min-h-[1.625em] ${
                  isError ? 'bg-rose-500/15 text-rose-400 font-semibold' : ''
                }`}
              >
                {lineNum}
              </div>
            )
          })}
        </div>
      </div>

      <div className="relative flex-1 min-w-0 h-full overflow-hidden">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre p-3.5 font-mono text-xs leading-[1.625]"
        >
          <div className="pb-12 pr-12">
            {tokenizedLines.map((lineTokens, idx) => {
              const isError = errorLine === idx + 1
              return (
                <div
                  key={idx}
                  className={`min-h-[1.625em] ${isError ? 'bg-rose-500/10 -mx-3.5 px-3.5' : ''}`}
                >
                  <JsonTokenLine tokens={lineTokens} />
                </div>
              )
            })}
          </div>
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => syncScroll(e.currentTarget)}
          onKeyDown={handleKeyDown}
          wrap="off"
          spellCheck={false}
          aria-label="JSON editor"
          className="relative z-10 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent p-3.5 font-mono text-xs leading-[1.625] text-transparent caret-indigo-400 selection:bg-indigo-500/30 focus:outline-none"
        />
      </div>
    </div>
  )
}

interface JsonPreviewProps {
  content: string
  validation: JsonValidationResult
}

const JsonPreview: React.FC<JsonPreviewProps> = ({ content, validation }) => {
  const [copied, setCopied] = useState(false)
  const [collapsedLines, setCollapsedLines] = useState<Set<number>>(() => new Set())
  const displayContent =
    validation.valid && validation.pretty !== undefined ? validation.pretty : content
  const highlightErrorLine = validation.valid ? null : (validation.errorLine ?? null)
  const tokenizedLines = useMemo(() => tokenizeJson(displayContent), [displayContent])
  const foldRanges = useMemo(() => computeJsonFoldRanges(tokenizedLines), [tokenizedLines])

  useEffect(() => {
    setCollapsedLines((prev) => {
      if (prev.size === 0) return prev
      let changed = false
      const next = new Set<number>()
      for (const line of prev) {
        if (foldRanges.has(line)) {
          next.add(line)
        } else {
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [foldRanges])

  const nestedFoldLines = useMemo(() => {
    const nested: number[] = []
    for (const startLine of foldRanges.keys()) {
      if (startLine > 0) nested.push(startLine)
    }
    return nested
  }, [foldRanges])

  const hasUncollapsedNested = nestedFoldLines.some((line) => !collapsedLines.has(line))
  const allCollapsed = foldRanges.size > 0 && collapsedLines.size >= foldRanges.size

  const toggleFold = (lineIdx: number): void => {
    setCollapsedLines((prev) => {
      const next = new Set(prev)
      if (next.has(lineIdx)) {
        next.delete(lineIdx)
      } else {
        next.add(lineIdx)
      }
      return next
    })
  }

  const handleExpandAll = (): void => {
    setCollapsedLines(new Set())
  }

  const handleCollapseAll = (): void => {
    if (nestedFoldLines.length > 0 && hasUncollapsedNested) {
      setCollapsedLines(new Set(nestedFoldLines))
    } else {
      setCollapsedLines(new Set(foldRanges.keys()))
    }
  }

  const handleCopy = (): void => {
    void navigator.clipboard.writeText(displayContent).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    })
  }

  const renderedRows: React.ReactNode[] = []
  for (let lineIdx = 0; lineIdx < tokenizedLines.length; lineIdx++) {
    const currentLineIdx = lineIdx
    const lineTokens = tokenizedLines[currentLineIdx]
    const lineNum = currentLineIdx + 1
    const isError = highlightErrorLine === lineNum
    const foldRange = foldRanges.get(currentLineIdx)
    const isCollapsed = foldRange !== undefined && collapsedLines.has(currentLineIdx)

    renderedRows.push(
      <div
        key={lineNum}
        className={`flex items-start pl-1.5 transition-colors ${
          isError ? 'bg-rose-500/10' : 'hover:bg-slate-800/35'
        }`}
      >
        {foldRange ? (
          <Tooltip content={isCollapsed ? 'Expand' : 'Collapse'} side="right" delayMs={260}>
            <button
              type="button"
              onClick={() => toggleFold(currentLineIdx)}
              aria-label={isCollapsed ? `Expand line ${lineNum}` : `Collapse line ${lineNum}`}
              aria-expanded={!isCollapsed}
              className="select-none shrink-0 w-4 h-[1.625em] inline-flex items-center justify-center rounded text-slate-500 hover:text-indigo-300 hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              <motion.span
                initial={false}
                animate={{ rotate: isCollapsed ? 0 : 90 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="inline-flex items-center justify-center"
              >
                <ChevronRightIcon size={11} />
              </motion.span>
            </button>
          </Tooltip>
        ) : (
          <span className="select-none shrink-0 w-4 inline-block" aria-hidden="true" />
        )}
        <span
          className={`select-none shrink-0 w-9 pr-3 text-right ${
            isError ? 'text-rose-400 font-semibold' : 'text-slate-600'
          }`}
        >
          {lineNum}
        </span>
        <span className="whitespace-pre pr-24">
          <JsonTokenLine tokens={lineTokens} />
          {isCollapsed && foldRange && (
            <button
              type="button"
              onClick={() => toggleFold(currentLineIdx)}
              aria-label={`Expand ${foldRange.hiddenLines} hidden ${foldRange.hiddenLines === 1 ? 'line' : 'lines'}`}
              className="ml-1 px-1.5 py-0 rounded bg-slate-800/90 hover:bg-indigo-500/25 text-slate-400 hover:text-indigo-200 border border-slate-700/70 transition-colors cursor-pointer text-[11px] leading-tight align-baseline"
            >
              … {foldRange.hiddenLines} {foldRange.hiddenLines === 1 ? 'line' : 'lines'}{' '}
              {foldRange.closeChar}
              {foldRange.trailingComma ? ',' : ''}
            </button>
          )}
        </span>
      </div>
    )

    if (isCollapsed && foldRange) {
      lineIdx = foldRange.endLine
    }
  }

  return (
    <div className="relative flex flex-col h-full min-h-0 rounded-lg bg-[#0b0e14] border border-slate-800 overflow-hidden">
      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
        {foldRanges.size > 0 && (
          <>
            <IconButton
              tooltip="Expand all"
              tooltipSide="bottom"
              size="xs"
              variant="subtle"
              disabled={collapsedLines.size === 0}
              onClick={handleExpandAll}
            >
              <ChevronsUpDownIcon size={13} />
            </IconButton>
            <IconButton
              tooltip={nestedFoldLines.length > 0 && hasUncollapsedNested ? 'Collapse sections' : 'Collapse all'}
              tooltipSide="bottom"
              size="xs"
              variant="subtle"
              disabled={allCollapsed}
              onClick={handleCollapseAll}
            >
              <ChevronsDownUpIcon size={13} />
            </IconButton>
          </>
        )}
        <IconButton
          tooltip={copied ? 'Copied' : 'Copy JSON'}
          tooltipSide="bottom"
          size="xs"
          variant="subtle"
          onClick={handleCopy}
        >
          {copied ? <CheckIcon size={13} className="text-emerald-400" /> : <CopyIcon size={13} />}
        </IconButton>
      </div>

      {!displayContent.trim() ? (
        <div className="p-4 text-xs text-slate-500 italic">Nothing to preview.</div>
      ) : (
        <div className="flex-1 overflow-auto py-3 font-mono text-xs leading-[1.625]">
          <div className="min-w-max">{renderedRows}</div>
        </div>
      )}
    </div>
  )
}

function splitFrontmatter(raw: string): { frontmatter: string | null; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { frontmatter: null, body: raw }
  return { frontmatter: match[1], body: match[2] }
}

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 rounded bg-slate-800/90 text-indigo-300 font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      )
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      )
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key++} className="italic text-slate-200">
          {token.slice(1, -1)}
        </em>
      )
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (linkMatch) {
        nodes.push(
          <span key={key++} className="text-indigo-400 underline decoration-indigo-400/50">
            {linkMatch[1]}
          </span>
        )
      } else {
        nodes.push(token)
      }
    }
    lastIndex = pattern.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

interface ListMarker {
  indent: number
  ordered: boolean
  text: string
}

function getIndent(line: string): number {
  let width = 0
  for (const ch of line) {
    if (ch === ' ') width += 1
    else if (ch === '\t') width += 2
    else break
  }
  return width
}

function matchListMarker(line: string): ListMarker | null {
  const unordered = line.match(/^([ \t]*)[-*+]\s+(.*)$/)
  if (unordered) {
    return { indent: getIndent(unordered[1]), ordered: false, text: unordered[2] }
  }
  const ordered = line.match(/^([ \t]*)\d+\.\s+(.*)$/)
  if (ordered) {
    return { indent: getIndent(ordered[1]), ordered: true, text: ordered[2] }
  }
  return null
}

function isTopLevelBlockStart(trimmed: string): boolean {
  return (
    trimmed.startsWith('```') ||
    /^#{1,6}\s+/.test(trimmed) ||
    /^---+$|^\*\*\*+$|^___+$/.test(trimmed) ||
    trimmed.startsWith('>')
  )
}

function parseListBlock(
  lines: string[],
  startIndex: number,
  baseIndent: number,
  ordered: boolean,
  keyPrefix: string
): { node: React.ReactNode; nextIndex: number } {
  const items: React.ReactNode[] = []
  let i = startIndex
  let itemIndex = 0

  while (i < lines.length) {
    // Skip blank lines between items in the same list
    let probe = i
    while (probe < lines.length && !lines[probe].trim()) probe++
    if (probe >= lines.length) {
      i = probe
      break
    }

    const marker = matchListMarker(lines[probe])
    if (!marker || marker.indent !== baseIndent || marker.ordered !== ordered) {
      break
    }

    i = probe + 1
    const segments: React.ReactNode[] = []
    let currentLines: string[] = [marker.text.trim()]
    let segKey = 0

    const flushLines = () => {
      if (currentLines.length === 0) return
      const joined = currentLines.join(' ')
      segments.push(
        <div key={`${keyPrefix}-i${itemIndex}-p${segKey++}`} className="leading-relaxed">
          {renderInline(joined)}
        </div>
      )
      currentLines = []
    }

    while (i < lines.length) {
      const rawLine = lines[i]
      const trimmed = rawLine.trim()

      if (!trimmed) {
        // Look ahead past blank lines to see if this list item continues with indented content
        let nextNonBlank = i + 1
        while (nextNonBlank < lines.length && !lines[nextNonBlank].trim()) nextNonBlank++
        if (nextNonBlank >= lines.length) {
          i = nextNonBlank
          break
        }
        const aheadIndent = getIndent(lines[nextNonBlank])
        const aheadMarker = matchListMarker(lines[nextNonBlank])
        if (aheadMarker && aheadMarker.indent <= baseIndent) {
          i = nextNonBlank
          break
        }
        if (aheadIndent > baseIndent) {
          flushLines()
          i = nextNonBlank
          continue
        }
        i = nextNonBlank
        break
      }

      const nextMarker = matchListMarker(rawLine)
      if (nextMarker) {
        if (nextMarker.indent > baseIndent) {
          flushLines()
          const nested = parseListBlock(
            lines,
            i,
            nextMarker.indent,
            nextMarker.ordered,
            `${keyPrefix}-i${itemIndex}-sub${segKey++}`
          )
          segments.push(
            <div key={`${keyPrefix}-i${itemIndex}-list${segKey++}`} className="mt-1.5">
              {nested.node}
            </div>
          )
          i = nested.nextIndex
          continue
        }
        break
      }

      if (isTopLevelBlockStart(trimmed) && getIndent(rawLine) <= baseIndent) {
        break
      }

      currentLines.push(trimmed)
      i++
    }

    flushLines()
    items.push(
      <li key={`${keyPrefix}-item-${itemIndex}`} className="space-y-1.5 pl-1">
        {segments}
      </li>
    )
    itemIndex++
  }

  const ListTag = ordered ? 'ol' : 'ul'
  const listClass = ordered
    ? 'list-decimal list-outside pl-5 space-y-2 text-xs text-slate-300 leading-relaxed'
    : 'list-disc list-outside pl-5 space-y-2 text-xs text-slate-300 leading-relaxed'

  return {
    node: (
      <ListTag key={keyPrefix} className={listClass}>
        {items}
      </ListTag>
    ),
    nextIndex: i
  }
}

const MarkdownPreview: React.FC<{ content: string }> = ({ content }) => {
  const { frontmatter, body } = useMemo(() => splitFrontmatter(content), [content])

  const blocks = useMemo(() => {
    const lines = body.replace(/\r\n?/g, '\n').split('\n')
    const out: React.ReactNode[] = []
    let i = 0
    let key = 0

    while (i < lines.length) {
      const line = lines[i]

      if (!line.trim()) {
        i++
        continue
      }

      // Fenced code block
      if (line.trim().startsWith('```')) {
        const lang = line.trim().slice(3).trim()
        const codeLines: string[] = []
        i++
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i])
          i++
        }
        i++ // closing fence
        const isYamlCodeBlock = /^ya?ml$/i.test(lang)
        const isJsonCodeBlock = /^jsonc?$/i.test(lang)
        const codeContent = codeLines.join('\n')
        out.push(
          <div key={key++} className="rounded-lg border border-slate-800 bg-[#080b10] overflow-hidden">
            {lang && (
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-500 border-b border-slate-800/80 bg-slate-900/50">
                {lang}
              </div>
            )}
            <pre className="p-3 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              <code>
                {isYamlCodeBlock ? (
                  <YamlHighlightedLines content={codeContent} />
                ) : isJsonCodeBlock ? (
                  <JsonHighlightedLines content={codeContent} />
                ) : (
                  codeContent
                )}
              </code>
            </pre>
          </div>
        )
        continue
      }

      // Headings
      const heading = line.match(/^(#{1,6})\s+(.+)$/)
      if (heading) {
        const level = heading[1].length
        const cls =
          level === 1
            ? 'text-lg font-bold text-white border-b border-slate-800 pb-1.5 mt-2'
            : level === 2
              ? 'text-base font-semibold text-white mt-3'
              : level === 3
                ? 'text-sm font-semibold text-indigo-200 mt-2'
                : 'text-xs font-semibold uppercase tracking-wider text-slate-300 mt-2'
        out.push(
          <div key={key++} className={cls}>
            {renderInline(heading[2])}
          </div>
        )
        i++
        continue
      }

      // Horizontal rule
      if (/^---+$|^\*\*\*+$|^___+$/.test(line.trim())) {
        out.push(<hr key={key++} className="border-slate-800 my-2" />)
        i++
        continue
      }

      // Blockquote
      if (line.trim().startsWith('>')) {
        const quoteLines: string[] = []
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
          i++
        }
        out.push(
          <blockquote
            key={key++}
            className="border-l-2 border-indigo-400/60 pl-3 py-1 text-xs text-slate-300 bg-indigo-500/5 rounded-r-lg space-y-1"
          >
            {quoteLines.map((ql, idx) => (
              <p key={idx}>{renderInline(ql)}</p>
            ))}
          </blockquote>
        )
        continue
      }

      // Unordered or ordered list (with multi-line continuation & nested sub-list support)
      const listMarker = matchListMarker(line)
      if (listMarker) {
        const parsed = parseListBlock(lines, i, listMarker.indent, listMarker.ordered, `list-${key++}`)
        out.push(parsed.node)
        i = parsed.nextIndex
        continue
      }

      // Paragraph
      const paraLines: string[] = []
      while (
        i < lines.length &&
        lines[i].trim() &&
        !isTopLevelBlockStart(lines[i].trim()) &&
        !matchListMarker(lines[i])
      ) {
        paraLines.push(lines[i].trim())
        i++
      }
      out.push(
        <p key={key++} className="text-xs text-slate-300 leading-relaxed">
          {renderInline(paraLines.join(' '))}
        </p>
      )
    }

    return out
  }, [body])

  return (
    <div className="h-full overflow-y-auto rounded-lg bg-[#0b0e14] border border-slate-800 p-4 space-y-3">
      {frontmatter && (
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-950/20 overflow-hidden">
          <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-300 border-b border-indigo-500/20">
            Frontmatter
          </div>
          <pre className="p-3 text-[11px] font-mono text-indigo-100/90 overflow-x-auto leading-relaxed">
            <YamlHighlightedLines content={frontmatter} />
          </pre>
        </div>
      )}
      {blocks.length === 0 && !frontmatter ? (
        <div className="text-xs text-slate-500 italic">Nothing to preview.</div>
      ) : (
        blocks
      )}
    </div>
  )
}

export const MarkdownEditorModal: React.FC<MarkdownEditorModalProps> = ({
  open = true,
  title,
  value,
  saving,
  saveLabel = 'Save Changes',
  isMarkdown = true,
  isYaml,
  isJson,
  onChange,
  onSave,
  onClose
}) => {
  const effectiveIsYaml = isYaml ?? (!isMarkdown && !isJson && isYamlFileName(title))
  const effectiveIsJson = isJson ?? (!isMarkdown && !effectiveIsYaml && isJsonFileName(title))
  const effectiveIsJsonc = effectiveIsJson && isJsoncFileName(title)
  const hasModeSwitcher = isMarkdown || effectiveIsYaml || effectiveIsJson
  const modeStorageKey = effectiveIsYaml
    ? 'hca:yaml-editor-mode'
    : effectiveIsJson
      ? 'hca:json-editor-mode'
      : 'hca:md-editor-mode'

  const [mode, setMode] = useState<EditorMode>(() => {
    if (!hasModeSwitcher) return 'edit'
    const saved = window.localStorage.getItem(modeStorageKey)
    if (saved === 'edit' || saved === 'split' || saved === 'preview') return saved
    return effectiveIsYaml ? 'edit' : 'split'
  })
  const effectiveMode: EditorMode = hasModeSwitcher ? mode : 'edit'

  const yamlValidation = useMemo<YamlValidationResult | null>(() => {
    if (!effectiveIsYaml) return null
    return validateYaml(value)
  }, [effectiveIsYaml, value])

  const jsonValidation = useMemo<JsonValidationResult | null>(() => {
    if (!effectiveIsJson) return null
    return validateAndFormatJson(value, effectiveIsJsonc)
  }, [effectiveIsJson, effectiveIsJsonc, value])

  const handleModeChange = (next: EditorMode): void => {
    setMode(next)
    window.localStorage.setItem(modeStorageKey, next)
  }

  const handleFormatJson = (): void => {
    if (!jsonValidation?.valid || jsonValidation.pretty === undefined) return
    if (jsonValidation.pretty !== value) {
      onChange(jsonValidation.pretty)
    }
  }

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (!saving) {
          void onSave()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, saving, onSave])

  const yamlStatusTooltip = yamlValidation
    ? yamlValidation.valid
      ? 'Valid YAML'
      : yamlValidation.errorLine
        ? `Line ${yamlValidation.errorLine}: ${yamlValidation.errorMessage}`
        : yamlValidation.errorMessage || 'Invalid YAML'
    : null

  const jsonLabel = effectiveIsJsonc ? 'JSONC' : 'JSON'
  const jsonStatusTooltip = jsonValidation
    ? jsonValidation.valid
      ? `Valid ${jsonLabel}`
      : jsonValidation.errorLine
        ? `Line ${jsonValidation.errorLine}: ${jsonValidation.errorMessage}`
        : jsonValidation.errorMessage || `Invalid ${jsonLabel}`
    : null

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-5xl"
      ariaLabel={title}
    >
      <div className="h-[84vh] rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-[#0e121c]">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-sm font-semibold text-white font-mono truncate">{title}</h3>
            {effectiveIsYaml && (
              <>
                <span className="shrink-0 rounded-md border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-sky-300">
                  YAML
                </span>
                {yamlValidation && (
                  <Tooltip content={yamlStatusTooltip} side="bottom">
                    <span
                      className={`inline-flex items-center justify-center rounded-md p-0.5 ${
                        yamlValidation.valid
                          ? 'text-emerald-400'
                          : 'text-amber-400 bg-amber-500/10'
                      }`}
                      aria-label={yamlValidation.valid ? 'Valid YAML' : 'Invalid YAML'}
                    >
                      {yamlValidation.valid ? (
                        <CheckCircleIcon size={14} />
                      ) : (
                        <AlertTriangleIcon size={14} />
                      )}
                    </span>
                  </Tooltip>
                )}
              </>
            )}
            {effectiveIsJson && (
              <>
                <span className="shrink-0 rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-300">
                  {jsonLabel}
                </span>
                {jsonValidation && (
                  <Tooltip content={jsonStatusTooltip} side="bottom">
                    <span
                      className={`inline-flex items-center justify-center rounded-md p-0.5 ${
                        jsonValidation.valid
                          ? 'text-emerald-400'
                          : 'text-amber-400 bg-amber-500/10'
                      }`}
                      aria-label={jsonValidation.valid ? `Valid ${jsonLabel}` : `Invalid ${jsonLabel}`}
                    >
                      {jsonValidation.valid ? (
                        <CheckCircleIcon size={14} />
                      ) : (
                        <AlertTriangleIcon size={14} />
                      )}
                    </span>
                  </Tooltip>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {effectiveIsJson && jsonValidation?.valid && (
              <IconButton
                tooltip={`Format ${jsonLabel} (pretty-print)`}
                tooltipSide="bottom"
                size="xs"
                variant="subtle"
                onClick={handleFormatJson}
              >
                <WandIcon size={14} />
              </IconButton>
            )}
            {hasModeSwitcher && (
              <div
                role="group"
                aria-label="Editor mode"
                className="inline-flex items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0b0e14] p-0.5"
              >
                <IconButton
                  tooltip="Edit"
                  tooltipSide="bottom"
                  size="xs"
                  active={mode === 'edit'}
                  onClick={() => handleModeChange('edit')}
                >
                  <PencilIcon size={14} />
                </IconButton>
                <IconButton
                  tooltip="Split"
                  tooltipSide="bottom"
                  size="xs"
                  active={mode === 'split'}
                  onClick={() => handleModeChange('split')}
                >
                  <LayoutGridIcon size={14} />
                </IconButton>
                <IconButton
                  tooltip="Preview"
                  tooltipSide="bottom"
                  size="xs"
                  active={mode === 'preview'}
                  onClick={() => handleModeChange('preview')}
                >
                  <EyeIcon size={14} />
                </IconButton>
              </div>
            )}

            <IconButton tooltip="Close" tooltipSide="bottom" onClick={onClose}>
              <XIcon size={16} />
            </IconButton>
          </div>
        </div>

        <FadeSlide
          key={effectiveMode}
          direction="none"
          duration={0.11}
          className={`p-5 flex-1 min-h-0 grid gap-4 ${
            effectiveMode === 'split' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {(effectiveMode === 'edit' || effectiveMode === 'split') &&
            (effectiveIsYaml ? (
              <YamlCodeEditor
                value={value}
                errorLine={yamlValidation?.errorLine ?? null}
                onChange={onChange}
              />
            ) : effectiveIsJson ? (
              <JsonCodeEditor
                value={value}
                errorLine={jsonValidation?.errorLine ?? null}
                onChange={onChange}
              />
            ) : (
              <textarea
                value={value}
                onChange={(e) => onChange(e.target.value)}
                spellCheck={false}
                className="w-full h-full resize-none rounded-lg bg-[#0b0e14] border border-slate-800 p-3.5 text-xs font-mono text-slate-100 leading-relaxed focus:outline-none focus:border-indigo-500 transition-colors"
              />
            ))}
          {(effectiveMode === 'preview' || effectiveMode === 'split') &&
            (effectiveIsYaml ? (
              <YamlPreview content={value} errorLine={yamlValidation?.errorLine ?? null} />
            ) : effectiveIsJson && jsonValidation ? (
              <JsonPreview content={value} validation={jsonValidation} />
            ) : (
              <MarkdownPreview content={value} />
            ))}
        </FadeSlide>

        <div className="px-5 py-3 border-t border-slate-800 bg-[#0e121c] flex justify-end gap-2">
          <IconButton tooltip="Cancel" variant="ghost" size="md" onClick={onClose}>
            <XIcon size={15} />
          </IconButton>
          <IconButton
            tooltip={
              saving
                ? 'Saving...'
                : `${saveLabel} (${window.api.platform === 'darwin' ? '⌘S' : 'Ctrl+S'})`
            }
            variant="primary"
            size="md"
            disabled={saving}
            onClick={() => void onSave()}
          >
            {saving ? <RefreshCwIcon size={15} animate /> : <SaveIcon size={15} />}
          </IconButton>
        </div>
      </div>
    </AnimatedModal>
  )
}
