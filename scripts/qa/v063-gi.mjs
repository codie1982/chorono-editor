import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { openGraphicsCanvas, smoke } from '../../packages/desktop/smoke.mjs'

const [, , fixture, directory] = process.argv
assert.ok(fixture && directory, 'Pass a portable, linked Ada scene and an unused evidence directory.')
const output = resolve(directory)
await mkdir(output, { recursive: false })
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const original = hash(await readFile(fixture))
const common = ['beauty', 'directBeautyLinear', 'diffuseGiRaw', 'diffuseGiApplied', 'giEligibleCoverage', 'giDepthMean']

/** Preflight via QuickJS, submit through native MCP, then inspect every requested
 * channel on the same private transport. Never log tokens, sessions or media. */
async function verifyJob(call, write, layer, shader, control = false) {
  const { giPreferences, toonGI, history, ...base } = layer.model3d.render
  const settings = { ...base, shader, device: 'cpu', width: 320, height: 180, samples: 2, threads: 2, format: 'png' }
  const passes = control ? ['beauty', 'faceShadow'] : shader === 'toon' ? [...common, 'faceShadow', 'outline'] : common
  const request = { layerId: layer.id, cameraId: layer.model3d.sceneObjects.activeCameraId,
    timeMs: 86 * 1000 / 24, background: 'transparent', target: { mode: 'only', instanceId: 'primary' }, settings, passes }
  const plan = await write('run_script', { code: 'scene.render.capabilities(' + JSON.stringify(request) + ')', dryRun: true })
  const caps = await call('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
  assert.equal(caps.shaderReport.effective.profile, shader + '-diffuse-gi-v1')
  assert.deepEqual(caps.shaderReport.effective.gi, { ...settings.gi, toonCap: shader === 'toon' ? settings.gi.toonCap : .15 })
  for (const pass of passes) assert.ok(caps.supportedPasses.includes(pass))
  await assert.rejects(call('start_model3d_render', { ...request, checkOnly: true, settings: { ...settings, device: 'gpu' } }), /CPU|GPU/i)
  let result = await call('start_model3d_render', request)
  const { jobId } = result
  for (let i = 0; i < 500 && result.state === 'rendering'; i++) {
    await delay(300)
    result = await call('get_model3d_render_job', { jobId })
  }
  assert.equal(result.state, 'complete', result.error)
  for (const previewPass of passes) {
    const { preview } = await call('get_model3d_render_job', { jobId, previewPass, previewIndex: 0 })
    const bytes = Buffer.from(preview.pngBase64, 'base64')
    assert.equal(bytes.toString('ascii', 1, 4), 'PNG')
    await writeFile(join(output, (control ? 'control' : shader) + '-' + previewPass + '.png'), bytes, { flag: 'wx' })
  }
  if (control) return
  const added = await write('apply_model3d_render', { jobId, operation: 'add_layers', passes: ['beauty'],
    expectedOutputRevision: result.outputRevision })
  assert.ok(added.clips.some(clip => clip.pass === 'beauty'))
  console.log(shader, caps.shaderReport.effective.profile, passes.length, 'previews and Beauty clip verified')
}

/** The real key may leave all visible face texels lit. A private all-shadow
 * direction set preserves the authored UV and protection masks. The preview
 * must then contain both shadowed and excluded pixels, even at thumbnail size. */
async function verifyFacePlane(application, projects, call, write) {
  const copy = JSON.parse(await readFile(fixture, 'utf8'))
  const layer = copy.layers.find(item => item.type === 'model3d')
  const face = layer.model3d.content.instances.primary.materials.m0.toon.face
  for (const direction of face.directions) direction.mask = '0'.repeat(direction.mask.length)
  await writeFile(join(projects, 'FaceControl.chorono.json'), JSON.stringify(copy), { flag: 'wx' })
  await write('load_project', { name: 'FaceControl' })
  await verifyJob(call, write, layer, 'toon', true)
  const path = join(output, 'control-faceShadow.png')
  const { marked, total } = await application.evaluate(({ nativeImage }, file) => {
    const bitmap = nativeImage.createFromPath(file).toBitmap()
    let marked = 0
    for (let i = 0; i < bitmap.length; i += 4) if (bitmap[i]) marked++
    return { marked, total: bitmap.length / 4 }
  }, path)
  assert.ok(marked > 0 && marked < total, 'Expected localized face shadows')
  console.log('Forced face shadow coverage', marked, '/', total)
}

/** Reopen only a disposable copy. Check both sides of each cut against the
 * authored IDs after a cold load, including the existing rig attachment. */
await smoke(async ctx => {
  const { application, page, profile, port } = ctx
  await application.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.on('will-prevent-unload', event => event.preventDefault())
  })
  await beginFolder(ctx, 'Diffuse GI verification')
  await openGraphicsCanvas(page)
  await exerciseDesktopMCP(page, profile, output, port, async call => {
    const read = () => call('get_scene', {})
    const write = async (name, args) => {
      const { revision, readToken } = await read()
      return call(name, { ...args, expectedRevision: revision, readToken })
    }
    const projects = join(profile, 'mcp', 'projects')
    await mkdir(projects, { recursive: true })
    await copyFile(fixture, join(projects, 'Linked.chorono.json'))
    await write('load_project', { name: 'Linked' })
    const before = await read()
    const saved = await call('save_project', { name: 'Portable', expectedRevision: before.revision })
    await write('load_project', { name: 'Portable' })
    const { scene } = await read()
    const layer = scene.layers.find(item => item.type === 'model3d')
    assert.deepEqual(layer.model3d.render, before.scene.layers.find(item => item.id === layer.id).model3d.render)
    const { fps, shots } = layer.model3d.boxShots
    const linked = scene.layers.find(item => item.modelJoint?.ownerId === layer.id)
    assert.ok(linked)
    for (let i = 1; i < shots.length; i++) {
      for (const delta of [-1, 0]) {
        const timeMs = (shots[i].firstFrame + delta) * 1000 / fps
        const pose = await call('get_model3d_character', { ownerId: layer.id, instanceId: linked.modelJoint.instanceId, timeMs })
        assert.equal(pose.camera.cameraId, shots[i + delta].cameraId)
        const follower = pose.followers.find(item => item.layerId === linked.id)
        assert.equal(follower.link.jointId, linked.modelJoint.jointId)
        assert.equal(follower.position.visible, true)
      }
    }
    assert.ok(saved.path)
    console.log('Rig and cuts verified on reopen')
    for (const shader of ['toon', 'pbr']) await verifyJob(call, write, layer, shader)
    await verifyFacePlane(application, projects, call, write)
  })
})
assert.equal(hash(await readFile(fixture)), original)
