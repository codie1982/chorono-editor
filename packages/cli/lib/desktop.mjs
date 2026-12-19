import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { access, realpath } from 'node:fs/promises'
import { spawn } from 'node:child_process'

export const desktopPort = 47640
export const desktopOrigin = `http://127.0.0.1:${desktopPort}`
export const desktopName = 'chorono-desktop'

/** Mirror Electron's app.getPath('userData') for the @chorono/desktop package.
 * An explicit profile must identify the running app's private mcp directory. */
export function desktopEntry(editorRoot, options = {}) {
  const home = options.home ?? os.homedir()
  const platform = options.platform ?? process.platform
  const appData = platform === 'darwin' ? path.join(home, 'Library/Application Support')
    : platform === 'win32' ? options.appData ?? process.env.APPDATA ?? path.join(home, 'AppData/Roaming')
      : options.xdgConfig ?? process.env.XDG_CONFIG_HOME ?? path.join(home, '.config')
  const state = options.stateDir ?? process.env.CHORONO_MCP_STATE_DIR ?? path.join(appData, '@chorono/desktop/mcp')
  if (!path.isAbsolute(state) || path.basename(state) !== 'mcp') throw new Error('Use the absolute mcp directory of the Chorono Desktop profile')
  return { command: process.execPath, args: [path.join(editorRoot, 'dist/mcp/server.cjs')],
    env: { CHORONO_EDITOR_URL: desktopOrigin, CHORONO_MCP_STATE_DIR: path.normalize(state) } }
}

/** Recognize a symlink to the same Node executable without executing user commands. */
export async function sameDesktopEntry(entry, expected, editorRoot) {
  if (!entry || entry.enabled === false || (entry.type && entry.type !== 'stdio') || typeof entry.command !== 'string' || !path.isAbsolute(entry.command)) return false
  if (entry.command !== expected.command && await realpath(entry.command).catch(() => null) !== await realpath(expected.command)) return false
  const env = entry.env ?? {}
  return JSON.stringify(entry.args) === JSON.stringify(expected.args)
    && env.CHORONO_EDITOR_URL === expected.env.CHORONO_EDITOR_URL
    && env.CHORONO_MCP_STATE_DIR === expected.env.CHORONO_MCP_STATE_DIR
    && (env.CHORONO_PROJECT_ROOT ?? editorRoot) === editorRoot
    && (!env.CHORONO_MCP_PROJECT_DIR || env.CHORONO_MCP_PROJECT_DIR === path.join(env.CHORONO_MCP_STATE_DIR, 'projects'))
    && !env.CHORONO_DESKTOP_SMOKE_PORT
}

/** Prefer the selected build, then platform installation paths. Never launch a
 * web server. CHORONO_DESKTOP_EXECUTABLE selects a specific native executable. */
export async function findDesktop(root) {
  const output = process.env.CHORONO_DESKTOP_OUTPUT_ROOT ?? path.join(root, 'build/desktop')
  const mac = 'Chorono Editor.app/Contents/MacOS/Chorono Editor'
  const candidates = process.env.CHORONO_DESKTOP_EXECUTABLE ? [process.env.CHORONO_DESKTOP_EXECUTABLE]
    : process.platform === 'darwin' ? [path.join(output, process.arch === 'arm64' ? 'mac-arm64' : 'mac', mac), path.join('/Applications', mac)]
      : process.platform === 'win32' ? [path.join(output, 'win-unpacked/Chorono Editor.exe'), path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'Programs/Chorono Editor/Chorono Editor.exe')]
        : [path.join(output, 'linux-unpacked/chorono-editor'), '/opt/Chorono Editor/chorono-editor', '/usr/bin/chorono-editor']
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && await access(candidate).then(() => true, () => false)) return candidate
  }
  return null
}

/** Start the native UI independently of this command. Its windows, projects and
 * unsaved work remain under user control even after the CLI exits. */
export async function launchDesktop(executable) {
  const child = spawn(executable, [], { detached: true, stdio: 'ignore' })
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
  child.unref()
}

/** Use the checkout's own SDK for a real, bounded STDIO session listing.
 * Closing the client releases its broker connection without touching the scene. */
export async function desktopSessions(root, entry) {
  const require = createRequire(path.join(root, 'package.json'))
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js')
  const client = new Client({ name: 'chorono-doctor', version: '1.0.0' })
  const transport = new StdioClientTransport({ ...entry, cwd: root, stderr: 'ignore' })
  try {
    await client.connect(transport, { timeout: 6000 })
    const reply = await client.callTool({ name: 'list_sessions', arguments: {} }, undefined, { timeout: 6000 })
    if (reply.isError) throw new Error(reply.content[0]?.text ?? 'Desktop MCP error')
    const result = JSON.parse(reply.content[0].text)
    if (!Array.isArray(result.sessions)) throw new Error('Incompatible desktop protocol')
    return result.sessions.length
  } finally { await client.close() }
}

/** Check the credential-free Electron readiness response before probing STDIO.
 * Report only state and count. A healthy renderer alone cannot imply pairing. */
export async function probeDesktop(root, options = {}) {
  const result = state => ({ state, connectedEditors: 0 })
  try {
    const ready = await (options.fetch ?? fetch)(desktopOrigin + '/_chorono/desktop-ready', { signal: AbortSignal.timeout(1500), redirect: 'error' })
    if (!ready.ok || !/^[a-f0-9]{64}$/.test(await ready.text())) return result('other-service')
  } catch { return result('offline') }
  try {
    const count = await (options.sessions ?? desktopSessions)(root, desktopEntry(root, options.config))
    return { state: count ? 'connected' : 'waiting-for-pairing', connectedEditors: count }
  } catch (error) {
    if (/not paired|ENOENT/.test(error.message)) return result('profile-missing')
    if (/protocol|SOURCE_PROTOCOL_REQUIRED/i.test(error.message)) return result('protocol-mismatch')
    if (/unauthorized|not authorized|private|token|EACCES/i.test(error.message)) return result('profile-mismatch')
    return result('bridge-unavailable')
  }
}
