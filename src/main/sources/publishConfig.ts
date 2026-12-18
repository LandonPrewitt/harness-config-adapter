import fs from 'node:fs/promises'
import path from 'node:path'
import type { AppSettings, CanonicalMcpEntry } from '../../shared/ipc'
import { writeAssetGroups } from '../assetGroupsStore'
import { MANIFEST_FILENAME, syncConfigManifest } from './configManifest'
import { runGitCommand } from './gitUpdate'

export async function exportConfig(settings: AppSettings) {
  await writeAssetGroups(settings)
  return syncConfigManifest(settings.centralRoot)
}

const categories = ['skills', 'agents', 'instructions', 'plugins']
const portablePaths = [
  '.gitignore', MANIFEST_FILENAME, 'asset-groups.json', 'mcps.json',
  ...categories, ...categories.map((name) => `.disabled/${name}`)
]
const privateFiles = [':(exclude,glob)**/.env*', ':(exclude,glob)**/*.pem', ':(exclude,glob)**/*.key']

function hasCredentials(server: CanonicalMcpEntry): boolean {
  const fields = Object.entries(server.env ?? {}).concat(Object.entries(server.headers ?? {}))
  const sensitive = /token|secret|auth|password|api[_-]?key|cookie|credential/i
  const placeholder = /^\$\{[^}]+\}$/
  return fields.some(([key, value]) => sensitive.test(key) && value && !placeholder.test(value)) ||
    /https?:\/\/[^/\s]+@|[?&](token|key|api[_-]?key)=/i.test(server.url ?? '') ||
    (server.args ?? []).some((arg) => /^--(token|password|api[_-]?key)(=|$)/i.test(arg))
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

    message = 'Commit or unstage existing changes before publishing.'
    const staged = () => git('diff', '--cached', '--name-only', '--no-renames', '-z')
    if (await staged()) return { ok: false, message }

    message = 'Could not save portable configuration.'
    const manifest = await exportConfig(settings)
    // Directory-only ignore rules do not cover symlinks on every platform.
    const links = [
      ...manifest.skillRepos.flatMap((repo) => repo.enabledSkills.map((s) => 'skills/' + s.skillName)),
      ...manifest.pluginRepos.flatMap((repo) => repo.enabledPlugins.map((p) => 'plugins/' + p.pluginName))
    ]
    const exclusions = [
      ...privateFiles,
      ...links.flatMap((link) => [':(exclude,literal)' + link, ':(exclude,literal).disabled/' + link])
    ]

    // Include tracked deletions while skipping missing and ignored paths on new machines.
    message = 'Could not stage portable configuration.'
    const files = (await git('ls-files', '-z', '--cached', '--others', '--exclude-standard',
      '--', ...portablePaths, ...exclusions)).split('\0')
    const paths = portablePaths.filter((p) => files.some((f) => f === p || f.startsWith(p + '/')))
    if (paths.includes('mcps.json') && (await git('ls-files', '--deleted', '--', 'mcps.json')) === '') {
      message = 'Check mcps.json for embedded credentials before publishing.'
      const raw = await fs.readFile(path.join(settings.centralRoot, 'mcps.json'), 'utf8')
      const { servers } = JSON.parse(raw)
      if (Object.values<CanonicalMcpEntry>(servers ?? {}).some(hasCredentials)) {
        return { ok: false, message }
      }
    }
    message = 'Could not stage portable configuration.'
    if (paths.length) await git('add', '-A', '--', ...paths, ...exclusions)
    const changes = await staged()
    if (changes) {
      message = 'Could not commit configuration. Check Git identity and staged files.'
      await git('commit', '--only', '-m', 'chore: update portable configuration', '--', ...paths, ...exclusions)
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
