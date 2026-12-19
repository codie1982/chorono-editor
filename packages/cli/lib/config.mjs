import path from 'node:path'
import os from 'node:os'
import { desktopName, desktopEntry, sameDesktopEntry } from './desktop.mjs'
import { mkdir, readFile, writeFile, lstat, open, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

export const CLIENTS = ['codex', 'claude-code', 'claude-desktop']
const read = async p => { try { return await readFile(p, 'utf8') } catch (e) { if (e.code === 'ENOENT') return ''; throw e } }
export async function safeDirectory(directory) {
  let cursor = path.resolve(directory)
  while (true) {
    try { const s = await lstat(cursor); if (!s.isDirectory() || s.isSymbolicLink()) throw new Error(`Refusing non-directory or symlink: ${cursor}`) }
    catch (e) { if (e.code !== 'ENOENT') throw e }
    const parent = path.dirname(cursor)
    if (parent === cursor) return
    cursor = parent
  }
}
async function safeFile(file) {
  await safeDirectory(path.dirname(file))
  try { const s = await lstat(file); if (!s.isFile() || s.isSymbolicLink()) throw new Error(`Refusing non-regular configuration: ${file}`) }
  catch (e) { if (e.code !== 'ENOENT') throw e }
}
export function clientPaths(projectRoot, options = {}) {
  const home = options.home ?? os.homedir()
  const platform = options.platform ?? process.platform
  const desktop = platform === 'darwin' ? path.join(home, 'Library/Application Support/Claude/claude_desktop_config.json') : platform === 'win32' ? path.join(options.appData ?? process.env.APPDATA ?? path.join(home, 'AppData/Roaming'), 'Claude/claude_desktop_config.json') : path.join(home, '.config/Claude/claude_desktop_config.json')
  return { codex: path.join(options.codexHome ?? process.env.CODEX_HOME ?? path.join(home, '.codex'), 'config.toml'), 'claude-code': path.join(projectRoot, '.mcp.json'), 'claude-desktop': desktop }
}
function tomlEntry(entry) {
  return `[mcp_servers.${desktopName}]\ncommand = ${JSON.stringify(entry.command)}\nargs = ${JSON.stringify(entry.args)}\nstartup_timeout_sec = 20\ntool_timeout_sec = 150\n\n[mcp_servers.${desktopName}.env]\n${Object.entries(entry.env).map(([k,v]) => `${k} = ${JSON.stringify(v)}`).join('\n')}\n`
}
/** Only parse scalar and array fields used by our generated TOML. Treat other
 * Chorono representations conservatively and never rewrite the user's entries. */
function codexEntries(text) {
  const entries = new Map()
  let section, current, env
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[')) {
      section = line.replace(/['"\s]/g, '').split('#')[0]
      const match = /^\[mcp_servers\.([\w-]+)(\.env)?\]$/.exec(section)
      current = undefined
      if (match) {
        if (!entries.has(match[1])) entries.set(match[1], { env: {} })
        current = entries.get(match[1])
        env = !!match[2]
      }
      continue
    }
    if (section === '[mcp_servers]' && /^['"]?chorono(?:-desktop)?['"]?\s*=/.test(line)) return null
    if (!current) continue
    const match = /^([\w]+)\s*=\s*(.+)$/.exec(line)
    if (!match) { current.unknown = true; continue }
    const [, key, value] = match
    if (key === 'env' || key === '__proto__') { current.unknown = true; continue }
    if (!env && !['command', 'args', 'enabled', 'type'].includes(key)) continue
    try {
      const target = env ? current.env : current
      if (Object.hasOwn(target, key)) current.unknown = true
      target[key] = value.startsWith("'") && value.endsWith("'") ? value.slice(1,-1) : JSON.parse(value)
    } catch { current.unknown = true }
  }
  return entries
}

/** Honor a working custom alias. Duplicates, stale web targets and ambiguous
 * declarations require review before the installer can add another server. */
async function clientStatus(entries, expected, editorRoot, text) {
  if (!entries) return 'unverified'
  const matches = [...entries].filter(([key, value]) => key === 'chorono' || key === desktopName
    || value?.env?.CHORONO_MCP_STATE_DIR || (Array.isArray(value?.args) && value.args.some(arg => /dist[\\/]mcp[\\/]server\.cjs$/.test(arg))))
  if (matches.length > 1) return 'duplicate'
  if (!matches.length) {
    // A trusted project path such as "…/chorono-editor" is unrelated to MCP.
    const possibleEntry = /mcp_servers\s*\.\s*["']?chorono(?:-desktop)?["']?(?:\s|[.\]=])|CHORONO_MCP_STATE_DIR|dist[\\/]mcp[\\/]server\.cjs/
    return possibleEntry.test(text.replace(/^\s*#.*$/gm, '')) ? 'unverified' : 'missing'
  }
  if (matches[0][1]?.unknown) return 'unverified'
  return await sameDesktopEntry(matches[0][1], expected, editorRoot) ? 'current' : 'stale'
}

export async function configureClients(options) {
  const { editorRoot, projectRoot, install = false, generate = true, agents = CLIENTS } = options
  const entry = desktopEntry(editorRoot, options)
  const paths = clientPaths(projectRoot, options)
  const generated = path.join(editorRoot, '.chorono/client-configs')
  if (generate) {
    await safeDirectory(generated); await mkdir(generated, { recursive: true, mode: 0o700 })
    for (const [name, data] of Object.entries({ 'claude-desktop.json': JSON.stringify({ mcpServers: { [desktopName]: entry } }, null, 2), 'claude-code.json': JSON.stringify({ mcpServers: { [desktopName]: { type: 'stdio', ...entry } } }, null, 2), 'codex.toml': tomlEntry(entry) })) {
      await safeFile(path.join(generated, name)); await writeFile(path.join(generated, name), data + '\n', { mode: 0o600 })
    }
  }
  const result = []
  for (const agent of agents) {
    const file = paths[agent]
    await safeFile(file)
    const text = await read(file)
    const current = agent === 'codex' || !text ? {} : JSON.parse(text)
    const record = value => !!value && typeof value === 'object' && !Array.isArray(value)
    const entries = agent === 'codex' ? codexEntries(text)
      : record(current) && (!Object.hasOwn(current, 'mcpServers') || record(current.mcpServers))
        ? new Map(Object.entries(current.mcpServers ?? {})) : null
    const status = await clientStatus(entries, entry, editorRoot, text)
    if (status !== 'missing' || !install) result.push({ agent, path: file, status })
    else {
      await mkdir(path.dirname(file), { recursive: true })
      const lockFile = file + '.chorono-lock'
      const lock = await open(lockFile, 'wx', 0o600)
      const temporary = file + '.' + randomUUID() + '.tmp'
      try {
        if (await read(file) !== text) throw new Error(`Client configuration changed during setup: ${file}; retry after reviewing it`)
        if (text && !generate) { await safeDirectory(generated); await mkdir(generated, { recursive: true, mode: 0o700 }) }
        if (text) await writeFile(path.join(generated, `${agent}-${randomUUID()}.backup`), text, { mode: 0o600 })
        const next = agent === 'codex' ? text.trimEnd() + '\n\n' + tomlEntry(entry) : JSON.stringify({ ...current, mcpServers: { ...current.mcpServers, [desktopName]: agent === 'claude-code' ? { type: 'stdio', ...entry } : entry } }, null, 2) + '\n'
        await writeFile(temporary, next, { mode: 0o600, flag: 'wx' })
        if (await read(file) !== text) throw new Error('Client configuration changed during setup. Review it and retry.')
        await rename(temporary, file)
      } finally { await rm(temporary, { force: true }); await lock.close(); await rm(lockFile, { force: true }) }
      result.push({ agent, path: file, status: 'installed' })
    }
  }
  return { directory: generated, clients: result }
}
