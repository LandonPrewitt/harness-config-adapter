import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const MACOS_GIT_PATHS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']

export function gitEnv(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  if (platform !== 'darwin') return env
  const existing = (env.PATH ?? '').split(':').filter(Boolean)
  const missing = MACOS_GIT_PATHS.filter((dir) => !existing.includes(dir))
  if (missing.length === 0) return env
  return { ...env, PATH: [...existing, ...missing].join(':') }
}

export async function runGitCommand(args: string[], cwd?: string, input?: string, index?: string, raw = false): Promise<string> {
  const env: NodeJS.ProcessEnv = { ...gitEnv(), GIT_TERMINAL_PROMPT: '0' }
  // An app launched by a Git hook must still use the repository selected by the app.
  for (const name of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_IMPLICIT_WORK_TREE', 'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_SHALLOW_FILE', 'GIT_PREFIX']) delete env[name]
  if (index) env.GIT_INDEX_FILE = index
  const command = execFileAsync('git', args, {
    cwd,
    env,
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  })
  if (input !== undefined) {
    // Git can exit before reading stdin. The command reports its own failure below.
    command.child.stdin?.on('error', () => {}).end(input)
  }
  const { stdout } = await command
  return raw || stdout.endsWith('\0') ? stdout : stdout.trim()
}

async function fetchOriginBranch(repoPath: string): Promise<string> {
  const branch = await runGitCommand(['rev-parse', '--abbrev-ref', 'HEAD'], repoPath).catch(
    () => ''
  )
  const fetchArgs =
    branch && branch !== 'HEAD'
      ? ['fetch', '--depth', '1', 'origin', branch]
      : ['fetch', '--depth', '1', 'origin']
  await runGitCommand(fetchArgs, repoPath)
  return branch
}

export async function checkShallowRepoUpdates(repoPath: string): Promise<{
  currentSha: string
  remoteSha: string
  hasUpdates: boolean
}> {
  const currentSha = await runGitCommand(['rev-parse', 'HEAD'], repoPath).catch(() => '')
  await fetchOriginBranch(repoPath)
  const remoteSha = await runGitCommand(['rev-parse', 'FETCH_HEAD'], repoPath).catch(
    () => currentSha
  )
  return {
    currentSha,
    remoteSha,
    hasUpdates: Boolean(remoteSha && currentSha && remoteSha !== currentSha)
  }
}

export async function pullShallowRepo(repoPath: string): Promise<{
  previousSha: string
  currentSha: string
  updated: boolean
  summary: string
}> {
  const previousSha = await runGitCommand(['rev-parse', 'HEAD'], repoPath).catch(() => '')
  await fetchOriginBranch(repoPath)
  const remoteSha = await runGitCommand(['rev-parse', 'FETCH_HEAD'], repoPath).catch(
    () => previousSha
  )

  if (!remoteSha || remoteSha === previousSha) {
    return {
      previousSha,
      currentSha: previousSha,
      updated: false,
      summary: 'Already up to date.'
    }
  }

  let summary = ''
  try {
    summary = await runGitCommand(['merge', '--ff-only', 'FETCH_HEAD'], repoPath)
  } catch {
    // Shallow depth-1 clones drop intermediate commits, so when upstream advances
    // by 2+ commits (or force-pushes), fast-forward has no common ancestor.
    // Reset cleanly to FETCH_HEAD as long as there are no local uncommitted edits.
    const dirty = await runGitCommand(['status', '--porcelain'], repoPath).catch(() => '')
    if (dirty.trim().length > 0) {
      throw new Error(
        'Cannot update cloned repository because it has local uncommitted changes. Revert or remove local edits in the cloned repo folder first.'
      )
    }
    summary = await runGitCommand(['reset', '--hard', 'FETCH_HEAD'], repoPath)
  }

  const currentSha = await runGitCommand(['rev-parse', 'HEAD'], repoPath).catch(() => remoteSha)
  return {
    previousSha,
    currentSha,
    updated: previousSha !== currentSha,
    summary: summary || (previousSha === currentSha ? 'Already up to date.' : 'Updated.')
  }
}
