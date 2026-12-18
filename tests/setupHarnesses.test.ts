import { expect, it } from 'vitest'
import { setupHarnesses } from '../src/renderer/src/components/setupHarnesses'

const missing = {
  id: 'missing', name: 'Missing', category: 'cli', detected: false, enabled: true,
  skillsPath: '', mcpFormat: 'mcpServers-json', usesNativeAgentsDir: false,
  existingSkillCount: 0, existingMcpCount: 0, syncedSkillCount: 0, conflictCount: 0
} as const

it('counts and lists only detected harnesses even when an undetected one is enabled', () => {
  const found = { ...missing, id: 'found', name: 'Found', detected: true }
  expect(setupHarnesses([missing, found], new Map([['found', false]]))).toEqual({
    heading: '1 Harness Detected',
    rows: [{ ...found, enabled: false }]
  })
})

it('shows an empty setup list when no harnesses are detected', () => {
  expect(setupHarnesses([missing], new Map())).toEqual({
    heading: 'No Harnesses Detected',
    rows: []
  })
})
