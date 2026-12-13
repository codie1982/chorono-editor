import assert from 'node:assert/strict'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { desktopSessions } from '../cli/lib/desktop.mjs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

/** Open a named blank composition using the packaged editor's visible controls. */
async function createScene(page) {
  const mode = page.getByRole('navigation', { name: 'Editor mode' })
  await mode.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  const open = page.getByRole('button', { name: 'Open editor', exact: true })
  const add = page.getByRole('button', { name: 'New 2D Viewport', exact: true })
  await open.or(add).first().waitFor()
  if (await open.isVisible()) await open.click()
  await add.click()
  const setup = page.getByRole('region', { name: 'New 2D scene' })
  await setup.getByLabel('Scene name', { exact: true }).fill('Desktop MCP')
  await setup.getByRole('button', { name: 'Create scene', exact: true }).click()
  await page.getByTestId('canvas-viewport').waitFor()
}

/** Exercise only the disposable Electron profile created by smoke.mjs. The client
 * gets no renderer credentials. All pairing and disconnects use the dialog.
 * A supplied exercise owns its open scene and gets one paired session until
 * it resolves. Always close the transport, including on assertion failures. */
export async function exerciseDesktopMCP(page, profile, output, port, exercise) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const origin = new URL(page.url()).origin
  assert.equal(origin, `http://127.0.0.1:${port}`)
  assert.notEqual(port, '47640')
  const state = join(profile, 'mcp')
  const projects = join(state, 'projects')
  const client = new Client({ name: 'desktop-smoke', version: '1.0.0' })
  const entry = { command: process.execPath, args: [join(root, 'dist/mcp/server.cjs')], cwd: root,
    env: { CHORONO_EDITOR_URL: origin, CHORONO_MCP_STATE_DIR: state, CHORONO_MCP_PROJECT_DIR: projects,
      CHORONO_PROJECT_ROOT: root, CHORONO_DESKTOP_SMOKE_PORT: port } }
  const transport = new StdioClientTransport(entry)
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 30000 })
    if (result.isError) throw new Error(`${name}: ${result.content[0].text}`)
    return name === 'render_preview' ? result.content[0] : JSON.parse(result.content[0].text)
  }
  const dialog = page.getByRole('dialog', { name: 'Agent connections' })
  const connect = dialog.getByRole('button', { name: 'Connect this editor' })
  const disconnect = dialog.getByRole('button', { name: 'Disconnect' })
  const pair = async () => {
    await connect.click()
    await disconnect.waitFor()
    const { sessions } = await call('list_sessions')
    assert.equal(sessions.length, 1)
    return sessions[0].id
  }
  try {
    if (!exercise) await createScene(page)
    await page.getByRole('button', { name: 'MCP editor connection' }).click()
    await client.connect(transport)
    await call('get_capabilities', { summary: true })
    await client.readResource({ uri: 'chorono://scripting' })
    await assert.rejects(call('get_scene'), /No editor connected|[Pp]air|profile/)
    const first = await pair()
    if (exercise) {
      await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      await exercise((name, args) => call(name, { ...args, sessionId: first }))
      await page.getByRole('button', { name: 'MCP editor connection' }).click()
      await disconnect.click()
      await connect.waitFor()
      assert.deepEqual((await call('list_sessions')).sessions, [])
      return
    }
    assert.equal(await desktopSessions(root, entry), 1)
    execFileSync(process.execPath, [join(root, 'scripts/mcp-smoke.mjs')], {
      cwd: root, env: { ...process.env, ...entry.env, CHORONO_MCP_SMOKE_OUTPUT: output }, stdio: 'inherit', timeout: 30000,
    })
    const initial = await call('get_scene', { sessionId: first })
    assert.equal(initial.scene.layers.length, 0)
    assert.equal(initial.scene.composition.id, 'Desktop MCP')
    const qa = process.argv.find(arg => arg.startsWith('--qa='))?.slice(5)
    if (qa) {
      // A generated scene may depend on a previous fixture in the same profile.
      for (const name of qa.split(',')) {
        assert.match(name, /^[a-z0-9-]+-live$/)
        execFileSync(process.execPath, [join(root, 'scripts/qa', name + '.mjs')], {
          cwd: root, env: { ...process.env, ...entry.env }, stdio: 'inherit', timeout: 300000,
        })
      }
      await disconnect.click()
      await connect.waitFor()
      return
    }
    await disconnect.click()
    await connect.waitFor()
    assert.deepEqual((await call('list_sessions')).sessions, [])
    const sessionId = await pair()
    assert.notEqual(sessionId, first)
    const read = () => call('get_scene', { sessionId })
    const write = async (name, args = {}) => {
      const { revision, readToken } = await read()
      return call(name, { ...args, sessionId, expectedRevision: revision, readToken })
    }
    await assert.rejects(call('create_layer', { sessionId, kind: 'rect', expectedRevision: initial.revision,
      readToken: initial.readToken }), /SOURCE_READ|read token|source read/i)
    const layerId = (await write('create_layer', { kind: 'rect' })).addedLayerIds[0]
    // A keyboard nudge is an actual editor edit outside the STDIO client.
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    const canvas = page.getByTestId('canvas-viewport')
    await canvas.click({ position: { x: 20, y: 20 } })
    const { documentEpoch } = await read()
    await call('select_layers', { sessionId, documentEpoch, layerIds: [layerId] })
    const beforeNudge = await read()
    assert.equal(beforeNudge.selected.primaryLayerId, layerId)
    await page.keyboard.press('ArrowDown')
    const nudged = await read()
    assert.equal(nudged.documentEpoch, documentEpoch)
    assert.notEqual(nudged.revision, beforeNudge.revision)
    assert.equal(nudged.scene.layers[0].transform.y, beforeNudge.scene.layers[0].transform.y + 1)
    await assert.rejects(call('delete_layer', { sessionId, layerId, expectedRevision: beforeNudge.revision,
      readToken: beforeNudge.readToken }), /revision conflict|SOURCE_REVISION_CONFLICT/i)
    // A dry run must preserve the live document and issue its own authorization.
    const plan = await write('run_script', { code: "scene.layers[0].set({name:'Motion card'})", dryRun: true })
    assert.equal((await read()).revision, nudged.revision)
    await call('apply_script_plan', { sessionId, planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
    const { scene } = await read()
    assert.equal(scene.layers[0].id, layerId)
    assert.equal(scene.layers[0].name, 'Motion card')
    assert.deepEqual(scene.layers[0].transform, nudged.scene.layers[0].transform)
    const timelineId = scene.timelines[0]?.id ?? 'motion'
    if (!scene.timelines.length) await write('create_timeline', { id: timelineId, durationMs: 1000 })
    const beforeKeys = await read()
    await write('upsert_keyframes', { timelineId, layerId, property: 'transform.x',
      keyframes: [{ timeMs: 0, value: 180 }, { timeMs: 500, value: 320 }] })
    const keyed = await read()
    assert.ok(keyed.scene.authoring)
    await write('undo')
    assert.deepEqual((await read()).scene.timelines, beforeKeys.scene.timelines)
    await write('redo')
    const restored = await read()
    assert.deepEqual(restored.scene, keyed.scene)
    const frame = await call('render_preview', { sessionId, timeMs: 500, timelineIds: [timelineId] })
    assert.equal(frame.mimeType, 'image/png')
    await writeFile(join(output, 'mcp-preview.png'), Buffer.from(frame.data, 'base64'))
    await call('validate_scene', { sessionId })
    const svg = await call('export_svg', { sessionId, name: 'mcp-proof', timeMs: 500 })
    assert.match(await readFile(svg.path, 'utf8'), /<svg\b/)
    const saved = await call('save_project', { sessionId, expectedRevision: restored.revision, name: 'mcp-proof' })
    assert.equal(await realpath(saved.path), await realpath(join(projects, 'mcp-proof.chorono.json')))
    const portable = JSON.parse(await readFile(saved.path, 'utf8'))
    await write('load_project', { name: 'mcp-proof' })
    const reopened = (await read()).scene
    assert.deepEqual(reopened.authoring, portable.authoring)
    assert.deepEqual(reopened.layers, restored.scene.layers)
    assert.deepEqual(reopened.timelines, restored.scene.timelines)
    await page.getByRole('button', { name: 'MCP editor connection' }).click()
    await disconnect.click()
    await connect.waitFor()
    console.log('Desktop MCP passed: pair, reconnect, manual nudge, stale write rejection, QuickJS plan, keys, undo/redo, PNG, SVG, save and reopen.')
  } finally { await client.close() }
}
