import fs from 'node:fs/promises'
import path from 'node:path'
import type { AppSettings, CanonicalMcpEntry } from '../../shared/ipc'
import { ASSET_GROUPS_FILENAME, serializeAssetGroups, writeAssetGroups } from '../assetGroupsStore'
import { MANIFEST_FILENAME, syncConfigManifest } from './configManifest'
import { runGitCommand } from './gitUpdate'

export async function exportConfig(settings: AppSettings) {
  await writeAssetGroups(settings)
  return syncConfigManifest(settings.centralRoot)
}

const categories = ['skills', 'agents', 'instructions', 'plugins']
const portablePaths = [
  '.gitignore', MANIFEST_FILENAME, ASSET_GROUPS_FILENAME, 'mcps.json',
  ...categories, ...categories.map((name) => `.disabled/${name}`)
]
const privateFiles = [':(exclude,glob)**/.env*', ':(exclude,glob)**/*.pem', ':(exclude,glob)**/*.key']
const stagedMessage = 'Commit or unstage existing changes before publishing.'

export function hasCredentials(server: CanonicalMcpEntry): boolean {
  const fields = Object.entries(server.env ?? {}).concat(Object.entries(server.headers ?? {}))
  const sensitive = /token|secret|auth|password|api[_-]?key|cookie|credential/i
  const placeholder = /^\$\{[^}]+\}$/
  return fields.some(([key, value]) => sensitive.test(key) && value && !placeholder.test(value)) ||
    /https?:\/\/[^/\s]+@|[?&](token|key|api[_-]?key)=/i.test(server.url ?? '') ||
    (server.args ?? []).some((arg) => /^--(token|password|api[_-]?key)(=|$)/i.test(arg))
}

export async function eligiblePaths(root: string, manifest: Awaited<ReturnType<typeof exportConfig>>) {
  const git = (...args: string[]) => runGitCommand(args, root)
  // Directory-only ignore rules do not cover symlinks on every platform.
  const links = [
    ...manifest.skillRepos.flatMap((repo) => repo.enabledSkills.map((s) => 'skills/' + s.skillName)),
    ...manifest.pluginRepos.flatMap((repo) => repo.enabledPlugins.map((p) => 'plugins/' + p.pluginName))
  ]
  const linkedPaths = new Set(links.flatMap((link) => [link, '.disabled/' + link]))

  // Include tracked deletions while skipping missing and ignored paths on new machines.
  return (await git('ls-files', '-z', '--cached', '--others', '--exclude-standard',
    '--', ...portablePaths, ...privateFiles)).split('\0').filter((file) => {
    if (!file || file.endsWith('/')) return false
    const depth = file.startsWith('.disabled/') ? 3 : 2
    return !linkedPaths.has(file.split('/', depth).join('/'))
  })
}

let publishing = false

export async function publishConfig(settings: AppSettings) {
  if (publishing) return { ok: false, message: 'Already publishing configuration.' }
  publishing = true
  const git = (...args: string[]) => runGitCommand(args, settings.centralRoot)
  let message = 'Link a configuration repository with an origin and check out a branch first.'
  try {
    if ((await git('rev-parse', '--show-prefix')) || !(await git('remote', 'get-url', 'origin'))) {
      return { ok: false, message }
    }
    const branch = await git('symbolic-ref', 'HEAD')
    if (!branch.startsWith('refs/heads/')) return { ok: false, message }

    message = stagedMessage
    const staged = () => git('diff', '--cached', '--name-only', '--no-renames', '-z')
    const existing = await staged()
    if (existing) {
      // An interrupted publish may have staged just the generated group file.
      const file = path.join(settings.centralRoot, ASSET_GROUPS_FILENAME)
      if (existing !== ASSET_GROUPS_FILENAME + '\0' ||
          await git('diff', '--name-only', '-z', '--', ASSET_GROUPS_FILENAME) ||
          !(await fs.lstat(file)).isFile() ||
          await fs.readFile(file, 'utf8') !== serializeAssetGroups(settings)) {
        return { ok: false, message }
      }
    }

    message = 'Could not save portable configuration.'
    const manifest = await exportConfig(settings)
    message = 'Could not stage portable configuration.'
    const paths = await eligiblePaths(settings.centralRoot, manifest)
    if (paths.includes('mcps.json') && (await git('ls-files', '--deleted', '--', 'mcps.json')) === '') {
      message = 'Check mcps.json for embedded credentials before publishing.'
      const raw = await fs.readFile(path.join(settings.centralRoot, 'mcps.json'), 'utf8')
      const { servers } = JSON.parse(raw)
      if (Object.values<CanonicalMcpEntry>(servers ?? {}).some(hasCredentials)) {
        return { ok: false, message }
      }
    }
    message = 'Could not stage portable configuration.'
    // Keep ignored links out of both commands and avoid command-line length limits.
    const withPaths = (...args: string[]) => runGitCommand(
      ['--literal-pathspecs', ...args, '--pathspec-from-file=-', '--pathspec-file-nul'],
      settings.centralRoot, paths.join('\0') + '\0'
    )
    if (paths.length) await withPaths('add', '-A')
    const changes = await staged()
    if (changes) {
      const eligible = new Set(paths)
      if (changes.split('\0').some((file) => file && !eligible.has(file))) {
        return { ok: false, message: stagedMessage }
      }
      message = 'Could not commit configuration. Check Git identity and staged files.'
      await withPaths('commit', '--only', '-m', 'chore: update portable configuration')
    }

    // A previous push may have failed after committing, leaving a clean working tree.
    message = 'Push failed. Local commits are saved. Check access and remote changes, then retry.'
    if ((await git('symbolic-ref', 'HEAD')) !== branch) return { ok: false, message }
    const result = await git('push', '--porcelain', '--no-follow-tags', 'origin', `${branch}:${branch}`)
    return {
      ok: true,
      message: result.includes('=\t') ? 'Configuration is up to date.' : 'Configuration pushed to origin.'
    }
  } catch {
    // Git errors may contain credentials, remote output or private local paths.
    return { ok: false, message }
  } finally {
    publishing = false
  }
}
