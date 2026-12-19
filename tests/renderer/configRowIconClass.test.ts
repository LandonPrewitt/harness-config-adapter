import { describe, expect, it } from 'vitest'
import { configRowIconClass } from '../../src/renderer/src/components/ui/TabularList'

describe('configRowIconClass', () => {
  it('applies bright neon purple and glow classes when enabled', () => {
    const classes = configRowIconClass(true).split(/\s+/)
    expect(classes).toContain('text-purple-400')
    expect(classes.some((c) => c.startsWith('drop-shadow-['))).toBe(true)
    expect(classes.some((c) => c.startsWith('text-neutral-'))).toBe(false)
  })

  it('applies pure grayscale without color tint or glow when disabled', () => {
    const classes = configRowIconClass(false).split(/\s+/)
    expect(classes.some((c) => c.startsWith('text-neutral-'))).toBe(true)
    expect(classes.some((c) => /^text-(purple|indigo|violet)-/.test(c))).toBe(false)
    expect(classes.some((c) => c.startsWith('drop-shadow-'))).toBe(false)
  })

  it('includes smooth color and filter transition classes in both states', () => {
    for (const enabled of [true, false]) {
      const classes = configRowIconClass(enabled).split(/\s+/)
      expect(classes).toContain('transition-[color,filter]')
      expect(classes).toContain('duration-200')
      expect(classes).toContain('shrink-0')
    }
  })
})
