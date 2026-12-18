import fs from 'node:fs/promises'
import path from 'node:path'
import { applyEdits, modify } from 'jsonc-parser'
import type { HarnessStatus } from '../../shared/ipc'
import { readServers, setServer } from '../formats'
import { jsonDocument } from '../formats/json'
import { digest, readText, writeChecked } from '../state/store'

const id = 'context-mode'
const prefix = 'context-mode:'

export function integrationTarget(h: HarnessStatus) {
  if (h.isCustom) return
  if (h.id === 'pi') return path.join(path.dirname(h.skillsPath), 'settings.json')
  if (h.id === 'kiro' || h.id === 'vscode-copilot') return h.mcpConfigPath
}

// No plugin directory on these hosts. Manage only our own registration and hook file.
export async function contextIntegration(h: HarnessStatus, target: string, bundle: string | undefined, managed?: string) {
  if (!bundle && !managed?.startsWith(prefix)) return
  const raw = await readText(target)
  const file = raw ?? '{}'
  let hooks: { file: string; before?: string; after?: string } | undefined
  let next: string
  let before: unknown
  let after: unknown
  if (h.id === 'pi') {
    const settings = jsonDocument(file, 'packages').data as { packages?: unknown[] }
    const list = settings.packages ?? []
    if (!Array.isArray(list)) throw new Error('Invalid Pi packages')
    const matches = list.filter(p => typeof p === 'string' && /^npm:context-mode(?:@.*)?$/.test(p))
    if (matches.length > 1) throw new Error('Multiple Pi registrations')
    before = matches[0]
    after = bundle ? before ?? 'npm:context-mode' : undefined
    const key = before ? list.indexOf(before) : -1
    next = before === after ? file : applyEdits(file, modify(file, ['packages', key], after, {
      formattingOptions: { insertSpaces: true, tabSize: 2 }
    }))
  } else {
    const host = h.id === 'kiro' ? 'kiro' : 'vscode'
    const hookFile = path.join(path.dirname(h.skillsPath), 'hooks', host === 'kiro' ? 'context-mode.json' : 'context-mode-vscode.json')
    hooks = { file: hookFile, before: await readText(hookFile) }
    before = readServers(h.mcpFormat, file)[id]
    if (bundle) {
      const hook = path.join(bundle, 'hook.mjs')
      const server = path.join(bundle, 'server.mjs')
      const template = path.join(bundle, 'hooks', host + '.json')
      for (const f of [hook, server, template]) {
        if (await fs.realpath(f) !== f || !(await fs.stat(f)).isFile()) throw new Error('Missing Context Mode files')
      }
      if (/["`$%!\r\n]/.test(hook)) throw new Error('Unsafe hook path')
      const command = 'node hook.mjs --agent ' + host
      const data = JSON.parse(await fs.readFile(template, 'utf8'), (key, value) => {
        if (key !== 'command') return value
        if (value !== command) throw new Error('Unexpected hook command')
        return 'node "' + hook + '" --agent ' + host
      })
      if (!data?.hooks) throw new Error('Missing hook definitions')
      hooks.after = JSON.stringify(data, null, 2) + '\n'
      after = { command: 'node', args: [server, '--agent', host] }
    }
    next = before === undefined && after === undefined ? file : setServer(h.mcpFormat, file, id, after)
  }

  const current = prefix + digest([before, hooks?.before])
  const desired = prefix + digest([after, hooks?.after])
  const exists = before !== undefined || hooks?.before !== undefined
  if (!exists && !bundle) return
  const action = current === desired ? 'unchanged' : !exists ? 'create' :
    current !== managed ? 'skip' : bundle ? 'update' : 'remove'
  const reason = action === 'skip' ? 'Keeping an existing or modified Context Mode configuration.' :
    h.id === 'pi' ? 'Context Mode package in Pi settings.' : 'Context Mode MCP server and hooks.'
  return {
    action, reason, fingerprint: digest([current, desired, raw]),
    async apply() {
      if (action === 'skip' || action === 'unchanged') throw new Error('Preview again.')
      // Write shared settings first and roll them back if the companion hook changed.
      await writeChecked(target, raw, next)
      try {
        if (hooks?.after !== undefined) await writeChecked(hooks.file, hooks.before, hooks.after)
        else if (hooks?.before !== undefined) {
          if (await readText(hooks.file) !== hooks.before) throw new Error('Hooks changed. Preview again.')
          await fs.unlink(hooks.file)
        }
      } catch (err) {
        await writeChecked(target, next, raw ?? '{}')
        throw err
      }
      return { fingerprint: desired }
    }
  } as const
}
