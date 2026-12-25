import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export function stripWindowsExtendedPrefix(
  filePath: string,
  platform: NodeJS.Platform = process.platform
): string {
  if (platform !== 'win32') return filePath
  if (filePath.startsWith('\\\\?\\UNC\\')) return '\\\\' + filePath.slice(8)
  if (filePath.startsWith('\\\\?\\')) return filePath.slice(4)
  return filePath
}

export function normalizeComparablePath(
  filePath: string,
  platform: NodeJS.Platform = process.platform
): string {
  const resolved = resolve(stripWindowsExtendedPrefix(filePath, platform))
  return platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function isPathInsideDir(
  childPath: string,
  parentDir: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  const rel = relative(
    normalizeComparablePath(parentDir, platform),
    normalizeComparablePath(childPath, platform)
  )
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

export async function realpathWithMissingTail(targetPath: string): Promise<string> {
  const resolved = resolve(stripWindowsExtendedPrefix(targetPath))
  const direct = await fs.realpath(resolved).catch(() => undefined)
  if (direct) return stripWindowsExtendedPrefix(direct)
  const tail: string[] = []
  let current = resolved
  while (true) {
    const parent = dirname(current)
    if (parent === current) return resolved
    tail.unshift(basename(current))
    current = parent
    const realParent = await fs.realpath(current).catch(() => undefined)
    if (realParent) {
      return join(stripWindowsExtendedPrefix(realParent), ...tail)
    }
  }
}

export async function resolveSymlinkDestinations(linkPath: string): Promise<string[]> {
  const rawLink = await fs.readlink(linkPath).catch(() => undefined)
  if (!rawLink) return []
  const cleaned = stripWindowsExtendedPrefix(rawLink)
  const rawDestinations = new Set<string>()
  if (isAbsolute(cleaned)) {
    rawDestinations.add(resolve(cleaned))
  } else {
    rawDestinations.add(resolve(dirname(linkPath), cleaned))
    const realParent = await fs.realpath(dirname(linkPath)).catch(() => undefined)
    if (realParent) {
      rawDestinations.add(resolve(stripWindowsExtendedPrefix(realParent), cleaned))
    }
  }
  const results = new Set<string>(rawDestinations)
  for (const dest of rawDestinations) {
    results.add(await realpathWithMissingTail(dest))
  }
  const directReal = await fs.realpath(linkPath).catch(() => undefined)
  if (directReal) {
    results.add(stripWindowsExtendedPrefix(directReal))
  }
  return Array.from(results)
}

type Inspection = {
  action: 'create' | 'update' | 'unchanged' | 'conflict'
  reason: string
  fingerprint: string
}
type Result = { fingerprint: string; warning?: string }

export async function entry(path: string) {
  try {
    return await fs.lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

function digest(data: Buffer) {
  return 'file:' + createHash('sha256').update(data).digest('hex')
}

export async function fingerprint(path: string): Promise<string> {
  const info = await entry(path)
  if (!info) return 'missing'
  if (info.isSymbolicLink()) return 'link:' + await fs.readlink(path)
  if (info.isFile()) return digest(await fs.readFile(path))
  if (!info.isDirectory()) throw new Error(`Unsupported skill entry: ${path}`)
  const names = (await fs.readdir(path)).sort()
  const childFingerprints = await Promise.all(names.map(name => fingerprint(join(path, name))))
  const hash = createHash('sha256')
  for (let i = 0; i < names.length; i++) {
    hash.update(JSON.stringify([names[i], childFingerprints[i]]))
  }
  return 'dir:' + hash.digest('hex')
}

function requireSeparatePaths(...paths: string[]) {
  paths.forEach((path, index) => {
    paths.forEach((other, otherIndex) => {
      if (index === otherIndex) return
      const distance = relative(path, other)
      if (!isAbsolute(distance) && distance.split(sep)[0] !== '..') {
        throw new Error('Skill and backup paths must not overlap.')
      }
    })
  })
}

export async function inspectSkill(
  source: string,
  target: string,
  managed?: string,
  copyMode = false,
  sourceFingerprintCache?: Map<string, Promise<string>>
): Promise<Inspection> {
  requireSeparatePaths(source, target)
  const info = await fs.stat(source)
  if (!info.isFile() && !info.isDirectory()) throw new Error(`Invalid skill: ${source}`)
  const current = await fingerprint(target)
  const result = (action: Inspection['action'], reason: string) => ({ action, reason, fingerprint: current })
  if (current === 'missing') return result('create', 'Skill is missing from the harness.')
  if (copyMode) {
    if (current !== managed) {
      return result('conflict', 'The harness has an unmanaged or locally modified skill.')
    }
    const realSource = await fs.realpath(source)
    let sourceFpPromise = sourceFingerprintCache?.get(realSource)
    if (!sourceFpPromise) {
      sourceFpPromise = fingerprint(realSource)
      sourceFingerprintCache?.set(realSource, sourceFpPromise)
    }
    if (current === await sourceFpPromise) {
      return result('unchanged', 'Managed copy is current.')
    }
    return result('update', 'Refresh the managed copy.')
  }
  if (current.startsWith('link:')) {
    const destination = resolve(dirname(target), current.slice(5))
    if (relative(source, destination) === '') return result('unchanged', 'Already linked to this skill.')
  }
  if (current !== managed || current.startsWith('dir:')) {
    return result('conflict', 'The harness has an unmanaged or locally modified skill.')
  }
  if (info.isFile() && current.startsWith('file:') && current === digest(await fs.readFile(source))) {
    return result('unchanged', 'Managed copy is current.')
  }
  return result('update', 'Refresh the managed skill.')
}

async function install(source: string, target: string, copyMode = false): Promise<Result> {
  const directory = (await fs.stat(source)).isDirectory()
  const windows = process.platform === 'win32'
  const destination = resolve(source)
  await fs.mkdir(dirname(target), { recursive: true })
  if (copyMode) {
    const realSource = await fs.realpath(source)
    if (directory) {
      await fs.cp(realSource, target, { recursive: true, dereference: true, errorOnExist: true, force: false })
      return { fingerprint: await fingerprint(target) }
    }
    const data = await fs.readFile(realSource)
    const file = await fs.open(target, 'wx')
    try {
      await file.writeFile(data)
    } catch (failure) {
      await fs.unlink(target).catch(() => {})
      throw failure
    } finally {
      await file.close()
    }
    return { fingerprint: digest(data) }
  }
  try {
    await fs.symlink(destination, target, directory ? (windows ? 'junction' : 'dir') : 'file')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (!windows || directory || (code !== 'EPERM' && code !== 'EACCES')) throw error
    const data = await fs.readFile(source)
    const file = await fs.open(target, 'wx')
    try {
      try {
        await file.writeFile(data)
      } finally {
        await file.close()
      }
    } catch (failure) {
      await fs.unlink(target)
      throw failure
    }
    return {
      fingerprint: digest(data),
      warning: 'Using a synced copy. Enable Windows Developer Mode to allow file symlinks.'
    }
  }
  return { fingerprint: 'link:' + destination }
}

// Keep originals intact until exclusive link creation succeeds. Never restore over a new entry.
export async function move(from: string, to: string) {
  if (await entry(to)) throw new Error(`Path already exists: ${to}`)
  await fs.mkdir(dirname(to), { recursive: true })
  await fs.rename(from, to)
}

async function replace(
  source: string,
  target: string,
  saved: string,
  adopt: boolean,
  expected?: string,
  copyMode = false
) {
  const displaced = adopt ? source : target
  const hadOriginal = !!(await entry(displaced))
  if (hadOriginal) await move(displaced, saved)
  let adopted = false
  try {
    if (expected && (!hadOriginal || await fingerprint(saved) !== expected)) {
      throw new Error(`Skill changed during sync: ${target}`)
    }
    if (adopt) {
      await move(target, source)
      adopted = true
    }
    return await install(source, target, copyMode)
  } catch (failure) {
    try {
      if (adopted) await move(source, target)
      if (hadOriginal) await move(saved, displaced)
    } catch (rollback) {
      throw new AggregateError([failure, rollback], `Could not restore skill. Check ${saved} and ${source}.`)
    }
    throw failure
  }
}

export function temporaryPath(target: string) {
  return join(dirname(target), '.skill-' + randomUUID())
}

export async function linkSkill(
  source: string,
  target: string,
  managed?: string,
  copyMode = false
): Promise<Result> {
  const check = await inspectSkill(source, target, managed, copyMode)
  if (check.action === 'conflict') throw new Error(check.reason)
  if (check.action === 'unchanged') return { fingerprint: check.fingerprint }
  if (check.action === 'create') return install(source, target, copyMode)

  const saved = temporaryPath(target)
  const result = await replace(source, target, saved, false, check.fingerprint, copyMode)
  try {
    await fs.rm(saved, { recursive: true, force: true })
  } catch {
    result.warning = [result.warning, `Previous skill retained at ${saved}.`].filter(Boolean).join(' ')
  }
  return result
}

export async function resolveSkill(
  source: string,
  target: string,
  backupPath: string,
  action: 'adopt' | 'backup-and-replace',
  copyMode = false,
  expected?: string
): Promise<Result> {
  const local = await entry(target)
  if (!local) throw new Error(`Missing local skill: ${target}`)
  requireSeparatePaths(source, target, backupPath)
  if (action === 'adopt' && local.isSymbolicLink()) {
    throw new Error('Adopt the original skill instead of a symbolic link.')
  }
  return replace(source, target, backupPath, action === 'adopt', expected, copyMode)
}
