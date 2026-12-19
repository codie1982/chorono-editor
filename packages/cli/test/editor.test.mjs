import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, realpath } from 'node:fs/promises'
import { configureClients } from '../lib/config.mjs'
import { setupEditor, doctorEditor, startEditor, stopEditor, runProcess } from '../lib/editor.mjs'
import { run } from '../lib/cli.mjs'

async function write(file, content = '') { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, content) }
async function freePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}
const mockNext = `
const http=require('node:http'),fs=require('node:fs'),crypto=require('node:crypto');
const port=Number(process.argv[process.argv.indexOf('-p')+1]);
http.createServer((req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.method==='GET'){res.end(JSON.stringify({enabled:process.env.CHORONO_MCP_ENABLED==='1',editorId:crypto.createHash('sha256').update(process.cwd()).digest('hex').slice(0,16),projectId:crypto.createHash('sha256').update(process.env.CHORONO_MCP_PROJECT_DIR).digest('hex').slice(0,16),pid:process.pid,version:'test'}));return;}
  const token=fs.readFileSync('.chorono/mcp-token','utf8');
  if(req.headers.authorization!=='Bearer '+token){res.statusCode=403;res.end('{}');return;}
  res.end(JSON.stringify({result:{sessions:[]}}));
}).listen(port,'127.0.0.1');
`
async function fixture(t) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'chorono-editor-cli-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const editor = path.join(root, 'editor checkout'), project = path.join(root, 'video project'), home = path.join(root, 'home')
  for (const p of [editor, project, home]) await mkdir(p)
  await write(path.join(editor, 'package.json'), JSON.stringify({ name: 'chorono-editor', choronoMcpHost: 'desktop', scripts: { 'mcp:build': 'node build.mjs' } }))
  await write(path.join(editor, 'src/app/api/mcp/route.ts'), '// fixture')
  const calls = []
  const config = { home, codexHome: path.join(home, '.codex'), platform: 'darwin' }
  const runner = async (command, args, options) => {
    if (command === 'git') return runProcess(command, args, options)
    calls.push(args.includes('ci') ? 'ci' : args.at(-1))
    if (args.includes('ci')) {
      for (const p of ['@modelcontextprotocol/sdk/package.json', 'quickjs-emscripten/package.json', 'ajv/package.json', 'esbuild/package.json']) await write(path.join(options.cwd, 'node_modules', p), '{}')
      await write(path.join(options.cwd, 'node_modules/next/dist/bin/next'), mockNext)
    } else if (args.at(-1) === 'mcp:build') await write(path.join(options.cwd, 'dist/mcp/server.cjs'), '// built adapter')
    else if (args.at(-1) === 'build') await write(path.join(options.cwd, '.next/BUILD_ID'), 'test-build')
    else throw new Error('Unexpected subprocess')
  }
  return { root, editor, project, home, calls, context: { config, home, runProcess: runner } }
}

test('setup installs/builds in order, configures exact paths, then reuses existing work without fetching or rebuilding', async t => {
  const f = await fixture(t)
  const options = { project: f.project, editor: f.editor }
  const result = await setupEditor(options, f.context)
  assert(result.ok)
  assert.deepEqual(f.calls, ['ci', 'mcp:build'])
  const code = JSON.parse(await readFile(path.join(f.project, '.mcp.json'), 'utf8'))
  assert.equal(code.mcpServers['chorono-desktop'].env.CHORONO_EDITOR_URL, 'http://127.0.0.1:47640')
  assert.equal(code.mcpServers['chorono-desktop'].env.CHORONO_MCP_STATE_DIR, path.join(f.home, 'Library/Application Support/@chorono/desktop/mcp'))
  assert.equal(code.mcpServers['chorono-desktop'].args[0], path.join(f.editor, 'dist/mcp/server.cjs'))
  await assert.rejects(readFile(path.join(f.editor, '.chorono/mcp-token')), { code: 'ENOENT' })
  await assert.rejects(readFile(path.join(f.editor, '.next/BUILD_ID')), { code: 'ENOENT' })
  assert.equal(result.skills.entries.length, 4)
  f.calls.length = 0
  assert((await setupEditor({ project: f.project }, f.context)).ok)
  assert.deepEqual(f.calls, [])
})

test('fresh setup clones a local Git source and refuses an older checkout without MCP support', async t => {
  const f = await fixture(t)
  await runProcess('git', ['init', '-b', 'main'], { cwd: f.editor })
  await runProcess('git', ['add', '.'], { cwd: f.editor })
  await runProcess('git', ['-c', 'user.name=Chorono Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'fixture'], { cwd: f.editor })
  const result = await setupEditor({ project: f.project, repo: f.editor, ref: 'main' }, f.context)
  assert(result.cloned)
  assert.equal(result.editorRoot, path.join(f.project, '.chorono/editor'))
  assert.deepEqual(f.calls, ['ci', 'mcp:build'])
  const old = path.join(f.root, 'old-editor'); await mkdir(old)
  await write(path.join(old, 'package.json'), JSON.stringify({ name: 'chorono-editor' }))
  await assert.rejects(setupEditor({ project: f.project, editor: old }, f.context), /MCP-capable/)
})

const ready = async () => new Response('a'.repeat(64))
const offline = async () => { throw new Error('offline') }

test('doctor checks desktop readiness and actual sessions independently, without creating credentials', async t => {
  const f = await fixture(t)
  const before = await readdir(f.project)
  const missing = await doctorEditor({ project: f.project, editor: f.editor }, f.context)
  assert.equal(missing.ready, false)
  assert.deepEqual(await readdir(f.project), before)
  await setupEditor({ project: f.project, editor: f.editor }, f.context)
  const check = overrides => doctorEditor({ project: f.project }, { ...f.context, fetch: ready, ...overrides })
  const waiting = await check({ sessions: async () => 0 })
  assert.equal(waiting.ready, false)
  assert(waiting.nextSteps.some(s => s.includes('Connect this editor')))
  assert.equal((await check({ sessions: async () => 1 })).ready, true)
  assert.equal((await check({ fetch: offline, findDesktop: async () => null })).checks.server.state, 'app-missing')
  assert.equal((await check({ fetch: offline, findDesktop: async () => 'app' })).checks.server.state, 'offline')
  for (const [message, state] of [['not paired', 'profile-missing'], ['wrong protocol', 'protocol-mismatch'], ['not authorized', 'profile-mismatch']]) {
    const result = await check({ sessions: async () => { throw new Error(message) } })
    assert.equal(result.checks.server.state, state)
    assert.equal(result.ready, false)
  }
  await assert.rejects(readFile(path.join(f.editor, '.chorono/mcp-token')), { code: 'ENOENT' })
})

test('start reuses a live app, refuses another service and stop never kills the native app', async t => {
  const f = await fixture(t)
  const options = { project: f.project, editor: f.editor }
  await setupEditor(options, f.context)
  const context = { ...f.context, fetch: ready, sessions: async () => 0,
    launchDesktop: async () => assert.fail('existing service was replaced') }
  const started = await startEditor(options, context)
  assert.equal(started.reused, true)
  assert.equal(started.server.state, 'waiting-for-pairing')
  assert.equal((await stopEditor(options, context)).stopped, false)
  await assert.rejects(startEditor(options, { ...context, fetch: async () => new Response('{}') }), /occupied/)
  await assert.rejects(startEditor({ ...options, port: 2000 }, context), /47640/)
})

test('legacy stop preserves mismatched processes and stops only the recorded older server', async t => {
  const f = await fixture(t), port = await freePort()
  const options = { project: f.project, editor: f.editor }
  await setupEditor(options, f.context)
  const file = path.join(f.editor, '.chorono/server.json')
  const token = path.join(f.editor, '.chorono/mcp-token')
  await writeFile(token, 'f'.repeat(64), { mode: 0o600 })
  const legacy = spawn(process.execPath, [path.join(f.editor, 'node_modules/next/dist/bin/next'), '-p', String(port)], {
    cwd: f.editor, env: { ...process.env, CHORONO_MCP_ENABLED: '1', CHORONO_MCP_PROJECT_DIR: path.join(f.project, 'projects') } })
  t.after(() => { if (legacy.exitCode === null && !legacy.signalCode) legacy.kill() })
  const end = once(legacy, 'exit')
  const url = 'http://127.0.0.1:' + port
  for (let i = 0; i < 60; i++) {
    if (await fetch(url).then(response => response.ok, () => false)) break
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  const record = { editorRoot: f.editor, port, pid: legacy.pid }
  await writeFile(file, JSON.stringify({ ...record, pid: process.pid }))
  await assert.rejects(stopEditor(options, f.context), /identity/)
  await assert.rejects(setupEditor({ ...options, rebuild: true }, f.context), /Stop the running editor/)
  await writeFile(file, JSON.stringify(record))
  assert.equal((await stopEditor(options, f.context)).stopped, true)
  await end
})

test('client configuration preserves unrelated entries and backs up files, including unusual TOML entries', async t => {
  const f = await fixture(t)
  const codex = path.join(f.home, '.codex/config.toml')
  const previous = 'model = "test"\n[projects."/work/chorono-editor"]\ntrust_level = "trusted"\n[mcp_servers.other]\ncommand = "other-server"\n'
  await write(codex, previous)
  const opts = { ...f.context.config, editorRoot: f.editor, projectRoot: f.project, install: true }
  const configured = await configureClients(opts)
  assert(configured.clients.every(c => c.status === 'installed'))
  assert((await readFile(codex, 'utf8')).startsWith(previous))
  const backups = (await readdir(configured.directory)).filter(n => n.endsWith('.backup'))
  assert.equal(await readFile(path.join(configured.directory, backups[0]), 'utf8'), previous)
  const current = await configureClients({ ...opts, install: false, generate: false })
  assert(current.clients.every(c => c.status === 'current'))
  await writeFile(codex, '[mcp_servers]\nchorono = { command = "my-server" }\n')
  const preserved = await configureClients(opts)
  assert.equal(preserved.clients[0].status, 'unverified')
  assert.equal(await readFile(codex, 'utf8'), '[mcp_servers]\nchorono = { command = "my-server" }\n')
})

test('editor CLI rejects unsupported flags and ambiguous JSON foreground output before side effects', async t => {
  const f = await fixture(t), context = { cwd: f.project, output: () => {} }
  await assert.rejects(run(['start', '--json'], context), /background/)
  await assert.rejects(run(['setup', '--port', 'http://example.com'], context), /Port/)
  await assert.rejects(run(['setup', '--ref', '--upload'], context), /Missing value/)
  await assert.rejects(run(['doctor', '--rebuild'], context), /Unknown doctor option/)
  assert.deepEqual(await readdir(f.project), [])
  await write(path.join(f.project, '.chorono/installation.json'), JSON.stringify({editorRoot:f.editor,port:'2000@external.invalid'}))
  await assert.rejects(doctorEditor({project:f.project}, f.context), /Saved or requested port/)
})

test('setup preserves desktop aliases, legacy entries, duplicates and custom profiles', async t => {
  const f = await fixture(t)
  const opts = { ...f.context.config, editorRoot: f.editor, projectRoot: f.project, install: true }
  const { clients } = await configureClients(opts)
  for (const client of clients) {
    const original = await readFile(client.path, 'utf8')
    const status = async text => {
      await writeFile(client.path, text)
      const result = await configureClients({ ...opts, agents: [client.agent] })
      assert.equal(await readFile(client.path, 'utf8'), text)
      return result.clients[0].status
    }
    for (const alias of ['chorono', 'art-studio']) {
      assert.equal(await status(original.replaceAll('chorono-desktop', alias)), 'current')
    }
    const legacy = original.replaceAll('chorono-desktop', 'chorono').replace('47640', '2006')
    assert.equal(await status(legacy), 'stale')
    const duplicate = client.agent === 'codex' ? original + '\n' + legacy
      : JSON.stringify({ mcpServers: { ...JSON.parse(original).mcpServers, ...JSON.parse(legacy).mcpServers } })
    assert.equal(await status(duplicate), 'duplicate')
    assert.equal(await status(original.replace('@chorono/desktop/mcp', 'other/mcp')), 'stale')
  }
})

test('a busy config lock or unexpected JSON shape preserves existing settings', async t => {
  const f = await fixture(t)
  const options = { ...f.context.config, editorRoot: f.editor, projectRoot: f.project, install: true, agents: ['claude-code'] }
  const file = path.join(f.project, '.mcp.json')
  for (const original of ['[]', '{"mcpServers":false}', '{"mcpServers":[]}']) {
    await write(file, original)
    const result = await configureClients(options)
    assert.equal(result.clients[0].status, 'unverified')
    assert.equal(await readFile(file, 'utf8'), original)
  }
  await write(file, '{}')
  await write(file + '.chorono-lock', 'another setup')
  await assert.rejects(configureClients(options), { code: 'EEXIST' })
  assert.equal(await readFile(file, 'utf8'), '{}')
  assert.equal(await readFile(file + '.chorono-lock', 'utf8'), 'another setup')
})

test('a failed adapter build cannot install unusable client entries', async t => {
  const f = await fixture(t)
  const run = f.context.runProcess
  f.context.runProcess = (command, args, options) => args.includes('mcp:build') ? undefined : run(command, args, options)
  await assert.rejects(setupEditor({ project: f.project, editor: f.editor }, f.context), /Missing desktop adapter/)
  await assert.rejects(readFile(path.join(f.project, '.mcp.json')), { code: 'ENOENT' })
  await assert.rejects(readFile(path.join(f.home, '.codex/config.toml')), { code: 'ENOENT' })
})
