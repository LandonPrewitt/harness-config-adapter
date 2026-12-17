import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUILT_IN_HARNESSES } from '../../src/core/harnesses/registry'
import { HARNESS_LOGO_MANIFEST } from '../../src/renderer/src/utils/harnessLogos'

const LOGOS_DIR = path.resolve(__dirname, '../../src/renderer/src/assets/harness-logos')
const HARNESS_LOGO_COMPONENT = path.resolve(
  __dirname,
  '../../src/renderer/src/components/HarnessLogo.tsx'
)

function isValidImageBuffer(ext: string, buf: Buffer): boolean {
  if (buf.length === 0) return false

  if (ext === '.svg') {
    const text = buf.toString('utf8').trim()
    const lower = text.toLowerCase()
    if (lower.startsWith('<!doctype html') || lower.startsWith('<html')) return false
    return (
      (text.startsWith('<svg') || text.startsWith('<?xml')) &&
      text.includes('<svg') &&
      /viewBox="[^"]+"/.test(text)
    )
  }

  if (ext === '.png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    )
  }

  if (ext === '.webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    )
  }

  if (ext === '.ico') {
    return buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00
  }

  return false
}

describe('official harness logos', () => {
  it('maps every built-in harness ID to a logo manifest entry', () => {
    const builtInIds = BUILT_IN_HARNESSES.map((h) => h.id).sort()
    const manifestIds = Object.keys(HARNESS_LOGO_MANIFEST).sort()
    expect(manifestIds).toEqual(builtInIds)
  })

  it('has a valid non-empty SVG/PNG/WebP/ICO asset on disk for every built-in harness', () => {
    for (const harness of BUILT_IN_HARNESSES) {
      const meta = HARNESS_LOGO_MANIFEST[harness.id]
      expect(meta, `Missing logo manifest entry for ${harness.id}`).toBeDefined()

      const filePath = path.join(LOGOS_DIR, meta.file)
      expect(fs.existsSync(filePath), `Missing logo file for ${harness.id}: ${filePath}`).toBe(true)

      const ext = path.extname(meta.file).toLowerCase()
      expect(['.svg', '.png', '.webp', '.ico']).toContain(ext)

      const buf = fs.readFileSync(filePath)
      expect(
        isValidImageBuffer(ext, buf),
        `Invalid or corrupt ${ext} asset for ${harness.id} (${meta.file})`
      ).toBe(true)
    }
  })

  it('registers every built-in harness ID in HarnessLogo.tsx', () => {
    const componentSource = fs.readFileSync(HARNESS_LOGO_COMPONENT, 'utf8')
    for (const harness of BUILT_IN_HARNESSES) {
      const meta = HARNESS_LOGO_MANIFEST[harness.id]
      expect(
        componentSource.includes(`../assets/harness-logos/${meta.file}`),
        `HarnessLogo.tsx should statically import ${meta.file} for ${harness.id}`
      ).toBe(true)
    }
  })
})
