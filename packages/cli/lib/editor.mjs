import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { access, mkdir, readFile, writeFile, open, lstat, rename, rm, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { configureClients, safeDirectory, CLIENTS } from './config.mjs'
import { desktopPort, findDesktop, launchDesktop, probeDesktop } from './desktop.mjs'
import { manageSkills } from './skills.mjs'

const defaultRepo = 'https://github.com/codie1982/chorono-editor.git'
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const has = async p => { try { await access(p); return true } catch (e) { if (e.code === 'ENOENT') return false; throw e } }
const readJson = async p => { try { return JSON.parse(await readFile(p, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return null; throw e } }
const identity = p => createHash('sha256').update(p).digest('hex').slice(0, 16)
const origin = port => `http://127.0.0.1:${port}`

export async function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: { ...process.env, ...options.env }, stdio: ['ignore', 'pipe', 'pipe'], shell: false })
    let errorText = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { options.log?.(data.toString()); errorText = (errorText + data).slice(-4000) })
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${path.basename(command)} timed out`)) }, options.timeout ?? 600000)
    child.once('error', e => { clearTimeout(timer); reject(e) })
    child.once('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`${path.basename(command)} exited ${code}: ${errorText.trim()}`)) })
  })
}
function npmCommand(args) {
  if (process.env.npm_execpath) return [process.execPath, [process.env.npm_execpath, ...args]]
  if (process.platform === 'win32') return [process.execPath, [path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), ...args]]
  return ['npm', args]
}
async function editorPackage(root) {
  const pkg = await readJson(path.join(root, 'package.json'))
  return pkg?.name === 'chorono-editor' && pkg.choronoMcpHost === 'desktop' && pkg.scripts?.['mcp:build'] && await has(path.join(root, 'src/app/api/mcp/route.ts')) ? pkg : null
}
async function ensureEditor(root) {
  if (!await editorPackage(root)) throw new Error(`Expected a desktop MCP-capable Chorono checkout at ${root}. Use a repository/ref containing the MCP changes, or pass --editor to an existing checkout.`)
}
export async function resolveInstallation(options) {
  const projectRoot = path.resolve(options.project ?? process.cwd())
  const pointer = await readJson(path.join(projectRoot, '.chorono/installation.json'))
  let editorRoot = options.editor ? path.resolve(projectRoot, options.editor) : pointer?.editorRoot
  if (!editorRoot) {
    let cursor = projectRoot
    while (true) {
      if (await editorPackage(cursor)) { editorRoot = cursor; break }
      const parent = path.dirname(cursor); if (parent === cursor) break; cursor = parent
    }
  }
  editorRoot ??= path.join(projectRoot, '.chorono/editor')
  if (await has(editorRoot)) editorRoot = await realpath(editorRoot)
  const port = desktopPort
  if (options.port !== undefined && options.port !== port) throw new Error('Chorono Desktop uses port 47640. Remove the web --port option.')
  if (pointer?.port !== undefined && (!Number.isInteger(pointer.port) || pointer.port < 1024 || pointer.port > 65535)) throw new Error('Saved or requested port is invalid')
  return { projectRoot, editorRoot, port, url: origin(port) }
}
/** Read legacy credentials only to verify an already-managed web process on stop. */
async function tokenFor(root) {
  const directory = path.join(root, '.chorono'), file = path.join(directory, 'mcp-token')
  if (!await has(file)) return null
  const stat = await lstat(file)
  if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077)) throw new Error('Local MCP token must be a private regular file (0600)')
  const token = (await readFile(file, 'utf8')).trim()
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid local MCP token file')
  return token
}
/** Authenticate a previous CLI server before a requested stop. Desktop clients
 * never probe this legacy route during setup, launch or diagnosis. */
async function probeLegacyServer({ editorRoot, projectRoot = editorRoot, port }, options = {}) {
  const fetcher = options.fetch ?? fetch
  let status
  try {
    const response = await fetcher(`${origin(port)}/api/mcp?op=status`, { signal: AbortSignal.timeout(1500), redirect: 'error' })
    status = await response.json()
    if (!response.ok || typeof status.enabled !== 'boolean') return { state: 'other-service', enabled: false, connectedEditors: 0 }
  } catch { return { state: 'offline', enabled: false, connectedEditors: 0 } }
  const matches = status.editorId === identity(editorRoot)
  if (!matches) return { state: status.editorId ? 'different-editor' : 'legacy-server', enabled: status.enabled, connectedEditors: 0 }
  if (status.projectId !== identity(path.join(projectRoot, 'projects'))) return { state: 'different-project', enabled: status.enabled, connectedEditors: 0 }
  if (!status.enabled) return { state: 'disabled', enabled: false, connectedEditors: 0, pid: status.pid }
  const token = await tokenFor(editorRoot)
  if (!token) return { state: 'unpaired', enabled: true, connectedEditors: 0, pid: status.pid }
  try {
    const response = await fetcher(`${origin(port)}/api/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ op: 'call', name: 'list_sessions', arguments: {}, clientName: 'chorono-cli-doctor' }), signal: AbortSignal.timeout(3000), redirect: 'error' })
    const body = await response.json()
    if (!response.ok || !Array.isArray(body.result?.sessions)) return { state: 'unauthorized', enabled: true, connectedEditors: 0, pid: status.pid }
    return { state: 'running', enabled: true, connectedEditors: body.result.sessions.length, pid: status.pid, version: status.version }
  } catch { return { state: 'unreachable-bridge', enabled: true, connectedEditors: 0, pid: status.pid } }
}
async function portBusy(port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port })
    const finish = answer => { socket.destroy(); resolve(answer) }
    socket.setTimeout(1000, () => finish(true)); socket.once('connect', () => finish(true)); socket.once('error', () => finish(false))
  })
}
async function locked(root, work) {
  const directory = path.join(root, '.chorono')
  await safeDirectory(directory); await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = path.join(directory, 'editor-operation.lock')
  let lock
  try { lock = await open(file, 'wx', 0o600) }
  catch (e) { if (e.code === 'EEXIST') throw new Error(`Another editor operation may be active. After verifying it stopped, remove ${file}`); throw e }
  try { return await work() } finally { await lock.close(); await rm(file, { force: true }) }
}
async function atomicJson(file, value) {
  await safeDirectory(path.dirname(file)); await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  try { const stat = await lstat(file); if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Refusing state file: ${file}`) } catch (e) { if (e.code !== 'ENOENT') throw e }
  const temporary = file + '.' + randomUUID() + '.tmp'
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  try { await rename(temporary, file) } finally { await rm(temporary, { force: true }) }
}
async function dependenciesReady(root) {
  const files = ['next/dist/bin/next', '@modelcontextprotocol/sdk/package.json', 'quickjs-emscripten/package.json', 'ajv/package.json', 'esbuild/package.json']
  return (await Promise.all(files.map(file => has(path.join(root, 'node_modules', file))))).every(Boolean)
}

/** Validate the selected checkout before writing any local client configuration.
 * Both setup paths require a loadable adapter and its external dependencies. */
export async function requireDesktopAdapter(root) {
  await ensureEditor(root)
  if (!await dependenciesReady(root)) throw new Error('Missing checkout dependencies. Run npm ci first.')
  const adapter = await lstat(path.join(root, 'dist/mcp/server.cjs')).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!adapter?.isFile() || !adapter.size) throw new Error('Missing desktop adapter. Run npm run mcp:build first.')
}
const selectedAgents = agent => !agent || agent === 'all' ? CLIENTS : [agent]
const selectedSkillAgents = agent => agent === 'claude-desktop' ? null : agent ?? 'all'

/** Prepare only the STDIO adapter, client entries and skill bundle. Electron
 * owns its own renderer build and creates the credential during pairing. */
export async function setupEditor(options, context = {}) {
  if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node.js 20 or later is required')
  const install = await resolveInstallation(options)
  const { projectRoot, editorRoot, port } = install
  await safeDirectory(projectRoot); await mkdir(projectRoot, { recursive: true })
  const runner = context.runProcess ?? runProcess
  return locked(projectRoot, async () => {
    let cloned = false
    if (!await has(editorRoot)) {
      await safeDirectory(path.dirname(editorRoot)); await mkdir(path.dirname(editorRoot), { recursive: true })
      const temporary = editorRoot + '.clone-' + randomUUID()
      try {
        const args = ['clone', '--depth', '1', ...(options.ref ? ['--branch', options.ref] : []), '--', options.repo ?? defaultRepo, temporary]
        context.log?.('Downloading Chorono editor…\n')
        await runner('git', args, { env: { GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1' }, log: context.log })
        await ensureEditor(temporary)
        await rename(temporary, editorRoot)
        cloned = true
      } finally { await rm(temporary, { recursive: true, force: true }) }
    }
    await ensureEditor(editorRoot)
    const dependencies = await dependenciesReady(editorRoot)
    const installDependencies = !dependencies || options.reinstall
    const mcpBuild = installDependencies || options.rebuild || !await has(path.join(editorRoot, 'dist/mcp/server.cjs'))
    if (installDependencies || mcpBuild) {
      const recorded = await readJson(path.join(editorRoot, '.chorono/server.json'))
      if (recorded?.port && await portBusy(recorded.port)) throw new Error('Stop the running editor before installing dependencies or building it. A busy port is never stopped automatically.')
    }
    const npm = async args => { const [command, argv] = npmCommand(args); await runner(command, argv, { cwd: editorRoot, log: context.log }) }
    if (installDependencies) await npm(['ci', '--include=dev', '--no-audit', '--no-fund'])
    if (mcpBuild) await npm(['run', 'mcp:build'])
    await requireDesktopAdapter(editorRoot)
    const configs = await configureClients({ ...context.config, editorRoot, projectRoot, agents: selectedAgents(options.agent), install: !options.noClients })
    const skillAgent = selectedSkillAgents(options.agent)
    const skills = options.noSkills || !skillAgent ? null : await manageSkills({ action: 'update', packageRoot: context.packageRoot ?? packageRoot, project: projectRoot, home: context.home ?? os.homedir(), agent: skillAgent, global: false })
    await atomicJson(path.join(projectRoot, '.chorono/installation.json'), { editorRoot, port })
    const ok = (options.noClients || configs.clients.every(c => ['installed', 'current'].includes(c.status))) && (!skills || skills.ok)
    const nextSteps = ok ? ['Run chorono start', 'In Chorono Desktop choose MCP → Connect this editor', 'Reload the MCP client and run chorono doctor']
      : ['Review existing entries and modified skills before retrying. No conflicting entry was replaced.']
    return { ...install, ok, cloned, built: { mcp: !!mcpBuild, editor: false }, configs, skills, nextSteps }
  })
}

/** Diagnose the same target the installer writes. A live STDIO session is
 * required even if a matching app is already running outside the usual paths. */
export async function doctorEditor(options, context = {}) {
  const install = await resolveInstallation(options)
  const { editorRoot, projectRoot } = install
  const checkout = !!await editorPackage(editorRoot)
  const dependencies = checkout && await dependenciesReady(editorRoot)
  const builds = { mcp: await has(path.join(editorRoot, 'dist/mcp/server.cjs')),
    editor: !!await (context.findDesktop ?? findDesktop)(editorRoot) }
  const configs = await configureClients({ ...context.config, editorRoot, projectRoot, agents: selectedAgents(options.agent), generate: false })
  const server = dependencies && builds.mcp ? await probeDesktop(editorRoot, context) : { state: 'adapter-missing', connectedEditors: 0 }
  if (!builds.editor && server.state === 'offline') server.state = 'app-missing'
  const checks = { node: Number(process.versions.node.split('.')[0]) >= 20, checkout, dependencies, builds, clients: configs.clients, server }
  const configured = configs.clients.every(c => c.status === 'current')
  const ready = checks.node && configured && server.state === 'connected'
  const nextSteps = []
  if (server.state === 'adapter-missing' || configs.clients.some(c => c.status === 'missing')) nextSteps.push('Run chorono setup')
  if (configs.clients.some(c => !['current', 'missing'].includes(c.status))) nextSteps.push('Review the existing Chorono client entries. Keep one matching desktop profile.')
  if (server.state === 'offline') nextSteps.push('Run chorono start')
  else if (server.state === 'app-missing') nextSteps.push('Install Chorono Desktop or set CHORONO_DESKTOP_EXECUTABLE')
  else if (['waiting-for-pairing', 'profile-missing'].includes(server.state)) nextSteps.push('Confirm the desktop profile and choose MCP → Connect this editor')
  else if (server.state !== 'connected' && server.state !== 'adapter-missing') nextSteps.push('Check the desktop build, profile and protocol (' + server.state + ')')
  if (ready) nextSteps.push('The desktop editor is paired. Reload the MCP client if its tools are missing.')
  return { ...install, ok: ready, ready, checks, nextSteps }
}

/** Open or reuse the native application. Pairing remains a visible user action. */
export async function startEditor(options, context = {}) {
  const install = await resolveInstallation(options)
  const { editorRoot } = install
  await requireDesktopAdapter(editorRoot)
  let server = await probeDesktop(editorRoot, context)
  const reused = server.state !== 'offline'
  if (!reused) {
    if (await portBusy(desktopPort)) throw new Error('Desktop port occupied. No process was replaced.')
    const executable = await (context.findDesktop ?? findDesktop)(editorRoot)
    if (!executable) throw new Error('Install Chorono Desktop or set CHORONO_DESKTOP_EXECUTABLE')
    await (context.launchDesktop ?? launchDesktop)(executable)
    const until = Date.now() + 30000
    do {
      await new Promise(resolve => setTimeout(resolve, 300))
      server = await probeDesktop(editorRoot, context)
    } while (server.state === 'offline' && Date.now() < until)
  }
  if (server.state === 'other-service') throw new Error('Desktop port occupied by another service. No process was replaced.')
  const ok = ['connected', 'waiting-for-pairing', 'profile-missing'].includes(server.state)
  const nextSteps = ok ? (server.connectedEditors ? [] : ['Choose MCP → Connect this editor in Chorono Desktop'])
    : ['Check desktop startup and profile with chorono doctor (' + server.state + ')']
  return { ...install, ok, reused, server, nextSteps }
}

/** Never terminate a native editor. A verified, previously managed legacy Next
 * process may still be stopped with its original checkout and process record. */
export async function stopEditor(options, context = {}) {
  const install = await resolveInstallation(options)
  return locked(install.editorRoot, async () => {
    const file = path.join(install.editorRoot, '.chorono/server.json')
    const record = await readJson(file)
    if (!record || record.port === desktopPort) return { ...install, ok: true, stopped: false, nextSteps: ['Close the native editor from its own window to preserve unsaved work.'] }
    if (!Number.isInteger(record.port) || record.port < 1024 || record.port > 65535) throw new Error('Invalid legacy port')
    const server = await probeLegacyServer({ ...install, port: record.port }, context)
    if (server.state === 'offline') return { ...install, ok: true, stopped: false }
    if (server.state !== 'running' || server.pid !== record.pid || record.editorRoot !== install.editorRoot || !Number.isSafeInteger(record.pid) || record.pid <= 1) throw new Error('Server identity does not match the managed process; nothing was stopped')
    process.kill(record.pid, 'SIGTERM')
    const until = Date.now() + 15000
    while (await portBusy(record.port)) {
      if (Date.now() > until) return { ...install, ok: false, stopped: true, nextSteps: ['Server is still shutting down. Wait for its port to close before rebuilding.'] }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    await rm(file, { force: true })
    return { ...install, ok: true, stopped: true }
  })
}
