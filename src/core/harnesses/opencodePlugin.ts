import { contextModeBundle } from './contextModeBundle'
import fs from 'node:fs/promises'
import path from 'node:path'
import ts from 'typescript'
import { digest } from '../state/store'

const extensions = ['.ts', '.tsx', '.js']

function hasServerDefinition(file: string, text: string): boolean {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest)
  const pluginImports = source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
        !['@opencode/plugin', '@opencode/plugin/effect'].includes(statement.moduleSpecifier.text) ||
        statement.importClause?.isTypeOnly) return []
    const bindings = statement.importClause?.namedBindings
    return bindings && ts.isNamedImports(bindings)
      ? bindings.elements.filter(specifier => !specifier.isTypeOnly &&
          (specifier.propertyName ?? specifier.name).text === 'Plugin').map(specifier => specifier.name.text)
      : []
  })

  const exported = source.statements.find(ts.isExportAssignment)
  if (!exported || exported.isExportEquals) return false
  // Recognize the documented direct definition and the dual-version form that spreads it.
  const value = exported.expression
  let definition = value
  if (ts.isObjectLiteralExpression(value)) {
    const [spread, server] = value.properties
    if (value.properties.length !== 2 || !ts.isSpreadAssignment(spread) ||
        !ts.isMethodDeclaration(server) || server.name.getText(source) !== 'server') return false
    definition = spread.expression
  }
  if (!ts.isCallExpression(definition) || !ts.isPropertyAccessExpression(definition.expression) ||
      definition.expression.name.text !== 'define' || !ts.isIdentifier(definition.expression.expression) ||
      !pluginImports.includes(definition.expression.expression.text)) return false

  const options = definition.arguments[0]
  if (!options || !ts.isObjectLiteralExpression(options) || options.properties.some(prop =>
    !prop.name || !(ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)))) return false
  const ids = options.properties.filter(prop => prop.name?.getText(source).replace(/^['"]|['"]$/g, '') === 'id')
  const hooks = options.properties.filter(prop => /^(setup|effect)$/.test(prop.name?.getText(source).replace(/^['"]|['"]$/g, '') ?? ''))
  const [id] = ids
  return ids.length === 1 && ts.isPropertyAssignment(id) && ts.isStringLiteralLike(id.initializer) &&
    Boolean(id.initializer.text.trim()) && hooks.length > 0 && hooks.every(prop =>
      ts.isMethodDeclaration(prop) || (ts.isPropertyAssignment(prop) &&
        (ts.isArrowFunction(prop.initializer) || ts.isFunctionExpression(prop.initializer))))
}

/** Recognize supported source layouts without importing or executing a repository's code. */
export async function inspectOpenCodeSource(sourceDir: string): Promise<string | undefined> {
  const directory = await fs.realpath(sourceDir)
  const rawPackage = await fs.readFile(path.join(directory, 'package.json'), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  const pkg = rawPackage === undefined ? undefined : JSON.parse(rawPackage)
  const exports = typeof pkg?.name === 'string' && pkg.name.trim() ? pkg.exports : undefined
  const candidates = exports
    ? [typeof exports === 'string' ? exports : exports['./server'] ?? exports['.']]
    : ['server', 'index'].flatMap(name => extensions.map(ext => `./${name}${ext}`))

  // shortcut: complex exports and indirect definitions need manual installation until their resolution is supported.
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate.startsWith('./') ||
        !extensions.includes(path.extname(candidate))) return undefined
    const file = await fs.realpath(path.join(directory, candidate)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return undefined
    })
    if (!file) continue
    const relative = path.relative(directory, file)
    if (relative.split(path.sep)[0] === '..' || path.isAbsolute(relative) || !(await fs.stat(file)).isFile()) return undefined
    const source = await fs.readFile(file, 'utf8')
    // The published Context Mode bundle exports a compiled { id, server, setup }
    // object, not a source-level Plugin.define call. Never execute it during scans.
    if (candidate === './opencode/plugin.js' && await contextModeBundle(directory) === directory) {
      const definition = /var (\w+) = \{ id: PLUGIN_ID, server, setup \};/.exec(source)
      if (definition && source.includes('async function setup(') &&
          source.includes(definition[1] + ' as default,')) {
        return digest([directory, candidate, rawPackage, source])
      }
      return undefined
    }
    return hasServerDefinition(file, source)
      ? digest([directory, candidate, rawPackage, source])
      : undefined
  }
  return undefined
}
