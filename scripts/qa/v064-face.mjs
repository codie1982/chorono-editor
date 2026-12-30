import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { openGraphicsCanvas, smoke } from '../../packages/desktop/smoke.mjs'
import { openAda } from './v063-ada-output.mjs'

// Usage: node scripts/qa/v064-face.mjs <unused evidence directory> <Ada-Toon-3D.chorono.json> [--cpu-toon]
// Open a read-only input in a disposable profile. Keep images and measurements.
const [, , destination, fixture] = process.argv
assert.ok(destination && fixture, 'Pass a new evidence directory and the original Ada project.')
const output = resolve(destination)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const input = digest(await readFile(fixture))
await mkdir(output, { recursive: false })

/** Render the imported character alone at the same clock as the face query.
 * This CPU baseline excludes the composited video and the separate firefly. */
async function toonReference(call, ada, timeMs) {
  const options = { layerId: ada.id, cameraId: ada.model3d.sceneObjects.activeCameraId, timeMs,
    settings: { ...ada.model3d.render, width: 1280, height: 720, samples: 8, format: 'png', device: 'cpu', shader: 'toon' },
    background: 'transparent', passes: ['beauty', 'alpha'], target: { mode: 'only', instanceId: 'primary' } }
  const check = await call('start_model3d_render', { ...options, checkOnly: true })
  assert.equal(check.renderer, 'cpu-embree')
  assert.equal(check.shaderReport.effective.shader, 'toon')
  let job = await call('start_model3d_render', { ...options, name: 'Ada QA64 baseline' })
  const deadline = Date.now() + 120000
  while (job.state === 'rendering' && Date.now() < deadline) {
    await delay(300)
    job = await call('get_model3d_render_job', { jobId: job.jobId })
  }
  if (job.state === 'rendering') await call('cancel_model3d_render', { jobId: job.jobId })
  assert.equal(job.state, 'complete', job.error)
  const png = await readFile(job.path)
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1280, 720])
  await writeFile(join(output, 'ada-toon.png'), png, { flag: 'wx' })
  return { renderer: check.renderer, shader: check.shaderReport.effective.shader, cameraId: check.cameraId,
    timeMs, width: 1280, height: 720, samples: 8, sha256: digest(png) }
}

/** Retain only the model layer and the scene digest between calls. Neither
 * the embedded media nor the read token is written to the evidence folder. */
async function snapshot(call) {
  const { documentEpoch, revision, readToken, scene } = await call('get_scene')
  const ada = scene.layers.find(layer => layer.id === 'ada')
  assert.ok(ada, 'Open the original Ada scene for this check.')
  return { ada, documentEpoch, revision, readToken, hash: digest(JSON.stringify(scene)) }
}

/** Compare both APIs at the same scene time and check that neither page
 * changes the document, the imported animation or the source revision. */
async function inspect(call) {
  const before = await snapshot(call)
  const { ada } = before
  const channels = ada.model3d.content.instances.primary.native.channels
  assert.equal(channels.length, 27)
  const request = { ownerId: ada.id, instanceId: 'primary', timeMs: 750 }
  const report = await call('inspect_model3d_face', request)
  assert.equal(report.documentEpoch, before.documentEpoch)
  assert.equal(report.revision, before.revision)
  assert.equal(report.assetRevision, 'c22fcafda6a02d6ebb6f890d629702a7c0021d4b12bf2c59c43e10241a33419c')
  assert.deepEqual([report.totalNodes, report.savedNodeCount, report.boneCount, report.morphCount], [68, 2, 66, 0])
  assert.equal(report.roles.filter(role => !role.optional).length, 7)
  assert.equal(report.roles.filter(role => role.optional).length, 3)
  assert.ok(report.roles.every(role => !role.targets.length && role.writer === null))
  assert.equal(report.nextOffset, 40)
  const page = await call('inspect_model3d_face', { ...request, offset: report.nextOffset, assetRevision: report.assetRevision })
  assert.equal(page.nextOffset, null)
  assert.equal(page.revision, before.revision)
  assert.deepEqual(page.roles, report.roles)
  assert.equal(new Set([...report.nodes, ...page.nodes].map(node => node.nodeId)).size, report.totalNodes)

  const { revision: expectedRevision, readToken } = before
  const script = await call('run_script', { expectedRevision, readToken, code: 'scene.model.face(' + JSON.stringify(request) + ')' })
  assert.equal(script.commandCount, 0)
  assert.deepEqual(script.roles, report.roles)
  assert.deepEqual(script.nodes, report.nodes)
  const after = await snapshot(call)
  assert.equal(after.documentEpoch, before.documentEpoch)
  assert.equal(after.revision, before.revision)
  assert.equal(after.hash, before.hash)
  const evidence = { input, assetRevision: report.assetRevision, timeMs: report.timeMs, nativeTimeMs: report.nativeTimeMs,
    nodes: report.totalNodes, savedNodes: report.savedNodeCount, bones: report.boneCount, morphs: report.morphCount,
    channels: channels.length, roles: report.roles.map(({ role, status, writer }) => ({ role, status, writer })),
    scriptCommands: script.commandCount, sceneUnchanged: true }
  return { evidence, ada }
}

await smoke(async ctx => {
  await beginFolder(ctx, 'Face inventory')
  await openGraphicsCanvas(ctx.page)
  await exerciseDesktopMCP(ctx.page, ctx.profile, output, ctx.port, async send => {
    /** Identify slow reads by method only. Never print request arguments. */
    const call = async (name, args) => {
      const start = Date.now()
      try { return await send(name, args) }
      finally { console.log(name, Date.now() - start, 'ms') }
    }
    const initial = await call('get_scene')
    assert.equal(initial.scene.layers.length, 0)
    await openAda(ctx.page, resolve(fixture))
    const { evidence, ada } = await inspect(call)
    for (const timeMs of [0, 750]) {
      const preview = await call('render_preview', { timeMs, width: 960, timelineIds: ['ada_timeline'] })
      assert.equal(preview.mimeType, 'image/png')
      await writeFile(join(output, 'ada-' + timeMs + '.png'), Buffer.from(preview.data, 'base64'), { flag: 'wx' })
    }
    assert.equal(digest(await readFile(fixture)), input)
    await writeFile(join(output, 'results.json'), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' })
    console.log('Ada desktop inventory, QuickJS parity and unchanged source verified.')
    if (process.argv.includes('--cpu-toon')) {
      const reference = await toonReference(call, ada, evidence.timeMs)
      await writeFile(join(output, 'cpu-toon.json'), JSON.stringify(reference, null, 2) + '\n', { flag: 'wx' })
    }
  })
})
