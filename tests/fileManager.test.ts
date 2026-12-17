import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { locateInFileManager } from '../src/main/fileManager'

describe('file manager destinations', () => {
  const folder = path.resolve('src', 'main')

  it('opens folders directly', async () => {
    expect(await locateInFileManager(folder)).toEqual({ path: folder, select: false })
  })

  it('selects files instead of launching them', async () => {
    const file = path.join(folder, 'index.ts')
    expect(await locateInFileManager(file)).toEqual({ path: file, select: true })
  })

  it('opens the closest existing folder for a proposed sync destination', async () => {
    const future = path.join(folder, 'not-created-yet', 'instructions.md')
    expect(await locateInFileManager(future)).toEqual({ path: folder, select: false })
  })

  it('rejects unresolved relative paths', async () => {
    await expect(locateInFileManager('index.ts')).rejects.toThrow('absolute path')
  })
})
