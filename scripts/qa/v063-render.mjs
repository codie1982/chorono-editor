import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { smoke, chooseCommand, openGraphicsCanvas } from '../../packages/desktop/smoke.mjs'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { exerciseDelivery } from './v063-delivery.mjs'
import { exerciseBoxSequence } from './v063-box-sequence.mjs'
import { exercisePreview } from '../../packages/desktop/round3-preview-smoke.mjs'

const dir = resolve(process.argv[2] || 'build/render-acceptance')
const fixture = process.argv[3]
const results = {}
await mkdir(dir, { recursive: true })

/** Keep visual evidence and metadata outside the disposable desktop profile.
 * Never archive a connection, a read lease or an embedded user project. */
async function record(key, value) {
  results[key] = value
  console.log(key, value)
  await writeFile(join(dir, 'results.json'), JSON.stringify(results, null, 2))
}

/** Poll the client-owned job and check the actual desktop result. */
async function finish(call, started, name) {
  let status = started
  for (let i = 0; i < 800 && status.state === 'rendering'; i++) {
    await delay(300)
    status = await call('get_model3d_render_job', { jobId: started.jobId })
  }
  assert.equal(status.state, 'complete', status.error)
  assert.equal(status.completed, status.frameCount)
  assert.deepEqual(status.readyPasses, status.passes)
  if (status.path) await copyFile(status.path, join(dir, name + '.png'))
  await record(name, { camera: status.cameraId, passes: status.passes, frames: status.completed, sha256: status.sha256 })
  return status
}

await smoke(async ctx => {
  const { page, profile, port } = ctx
  const project = await beginFolder(ctx, 'C1 render acceptance')
  await openGraphicsCanvas(page)
  await exercisePreview(page, chooseCommand, dir)
  await chooseCommand(page, 'File', 'Save Project')
  await delay(800)
  const images = join(dirname(dirname(project)), 'assets/images')
  const panel = await readFile(join(images, (await readdir(images)).find(name => name.startsWith('3D Render'))))
  await writeFile(join(dir, 'quick.png'), panel)

  await exerciseDesktopMCP(page, profile, dir, port, async call => {
    const read = () => call('get_scene', {})
    const write = async (name, args = {}) => {
      const { revision, readToken } = await read()
      return call(name, { ...args, expectedRevision: revision, readToken })
    }
    const script = (method, input, dryRun = false) => write('run_script',
      { code: 'scene.render.' + method + '(' + JSON.stringify(input) + ')', dryRun })
    const { scene, revision } = await read()
    const { id: layerId, model3d: model } = scene.layers[0]
    const settings = { ...model.render, device: 'cpu', format: 'png', antiAliasing: 'standard', samples: 4 }
    const cameraId = model.sceneObjects.activeCameraId
    const input = { layerId, timeMs: 0, settings, background: 'transparent', cameraId }
    const initial = await finish(call, await call('start_model3d_render', { ...input, name: 'c1-original' }), 'mcp')
    assert.equal(initial.sha256, createHash('sha256').update(panel).digest('hex'))
    assert.deepEqual(await readFile(initial.path), panel)
    assert.equal((await read()).revision, revision)
    const cameraB = 'C1_camera_B'
    await write('edit_model3d_object', { ownerId: layerId, edit: { operation: 'add_camera', objectId: cameraB, name: 'C1 side' } })
    const side = (await read()).scene.layers[0].model3d.sceneObjects.objects.find(item => item.id === cameraB)
    await write('edit_model3d_object', { ownerId: layerId, edit: { operation: 'set_channel',
      property: 'model3d.sceneObjects.objectsById.' + cameraB + '.position.x', value: side.position.x + 2 } })
    const target = { mode: 'only', primitiveId: model.modeling.objects[0].id }
    const passes = ['beauty', 'alpha', 'mask']
    if (process.argv.includes('--delivery')) {
      return exerciseDelivery({ctx,call,write,read,dir,record,finish,settings,layerId,cameraId,cameraB,target})
    }
    if (process.argv.includes('--box-sequence')) {
      return exerciseBoxSequence({page,call,write,read,script,dir,record,finish,settings,layerId,cameraId,cameraB,target})
    }
    const masked = { ...input, cameraId: cameraB, target, passes }
    assert.deepEqual((await script('capabilities', masked)).supportedPasses, [...passes, 'objectId', 'materialId', 'depth', 'normal',
      'ao', 'dof', ...(settings.shader === 'pbr' ? ['specular', 'reflection'] : ['clean', 'outline'])])
    await assert.rejects(call('start_model3d_render', { ...input, passes }), /Mask/)
    const plan = await script('start', masked, true)
    assert.equal(plan.pendingRender.name, 'start_model3d_render')
    const started = await call('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
    const output = await finish(call, started, 'isolated')
    assert.notEqual(initial.sha256, output.sha256)
    const ref = { jobId: output.jobId }
    assert.equal(output.cameraId, cameraB)
    assert.equal((await read()).scene.layers[0].model3d.sceneObjects.activeCameraId, cameraId)
    const preview = await script('preview', ref)
    assert.ok(preview.preview.pngBase64)
    const mask = await script('preview', { ...ref, previewPass: 'mask' })
    assert.equal(mask.preview.pass, 'mask')
    assert.notEqual(mask.preview.pngBase64, preview.preview.pngBase64)
    await writeFile(join(dir, 'mask.png'), Buffer.from(mask.preview.pngBase64, 'base64'))
    await assert.rejects(call('get_model3d_render_job', { jobId: initial.jobId, previewPass: 'alpha' }), /not rendered/)
    const added = await write('apply_model3d_render', { ...ref, operation: 'add_layers', passes, expectedOutputRevision: output.outputRevision })
    assert.equal(added.clips.length, 3)
    const patch = { ...ref, operation: 'edit_clip', clipId: added.clips.find(item => item.pass === 'beauty').id,
      opacity: 0.65, blend: 'screen', expectedOutputRevision: added.outputRevision }
    const edited = await script('edit', patch)
    assert.notEqual(edited.outputRevision, added.outputRevision)
    await assert.rejects(write('apply_model3d_render', patch), /outputRevision/)
    const composition = await script('composition', ref)
    assert.equal(composition.outputRevision, edited.outputRevision)
    assert.equal(composition.clips.find(item => item.pass === 'beauty').opacity, 0.65)
    await record('composition', { passes: composition.clips.map(item => item.pass), staleRejected: true })
    const base = await write('apply_model3d_render', { jobId: initial.jobId, operation: 'add_layers',
      passes: ['beauty'], expectedOutputRevision: composition.outputRevision })
    const bind = { operation: 'edit_clip', jobId: initial.jobId, clipId: base.clips[0].id,
      maskClipId: added.clips.find(item => item.pass === 'mask').id, maskJobId: output.jobId,
      invertMask: true, expectedOutputRevision: base.outputRevision }
    const bound = await script('edit', bind)
    assert.equal(bound.clips[0].maskClipId, bind.maskClipId)
    assert.equal(bound.clips[0].invertMask, true)
    const reread = await call('get_model3d_render_job', ref)
    assert.equal(reread.outputRevision, bound.outputRevision)
    await assert.rejects(write('apply_model3d_render', { ...ref, operation: 'remove_clip', clipId: bind.maskClipId,
      expectedOutputRevision: bound.outputRevision }), /detach/)
    await record('mask', { bound: true, inverted: true, removalBlocked: true })
    await assert.rejects(write('apply_model3d_render', { jobId: initial.jobId, operation: 'use_render' }), /unchanged|revision/)
    await write('apply_model3d_render', { ...ref, operation: 'use_render' })
    assert.equal((await read()).scene.layers[0].model3d.boxView.kind, 'image')
    await script('edit', { ...ref, operation: 'live_preview' })
    const live = (await read()).scene.layers[0].model3d
    assert.equal(live.boxView.cameraId, cameraB)
    assert.equal(live.sceneObjects.activeCameraId, cameraId)
    await write('undo')
    assert.equal((await read()).scene.layers[0].model3d.boxView.kind, 'image')
    await record('box', { useRender: true, livePreview: true, undo: true, activeCameraUnchanged: true })
    const shots = [{ cameraId, firstFrame: 0, lastFrame: 1 }, { cameraId: cameraB, firstFrame: 1, lastFrame: 2 }]
    const sequence = await finish(call, await call('start_model3d_render', { layerId, settings, fps: 24, shots }), 'cuts')
    assert.equal(sequence.completed, 3)
    const preparing = await script('start', { ...input, frameCount: Math.min(48, Math.ceil(scene.composition.durationMs * 120 / 1000)), fps: 120 })
    const cancelled = await call('cancel_model3d_render', { jobId: preparing.jobId })
    assert.equal(cancelled.state, 'cancelled')
    await record('cancel', cancelled.phase)

    if (process.argv.includes('--long')) {
      await write('update_composition', { durationMs: 8000, frameRate: 24 })
      const cuts = [{ cameraId, firstFrame: 0, lastFrame: 44 },
        { cameraId: cameraB, firstFrame: 44, lastFrame: 160 }, { cameraId, firstFrame: 160, lastFrame: 191 }]
      const film = await finish(call, await call('start_model3d_render',
        { layerId, settings: { ...settings, width: 64, height: 64 }, fps: 24, shots: cuts }), 'long')
      assert.deepEqual(film.shots.map(shot => shot.frameCount), [44,116,32])
      assert.equal(film.completed, 192)
      for (const index of [43,44,159,160,191]) {
        const sample = await call('get_model3d_render_job', { jobId: film.jobId, previewIndex: index })
        assert.equal(sample.preview.index, index)
        await writeFile(join(dir, 'cut-' + index + '.png'), Buffer.from(sample.preview.pngBase64, 'base64'))
      }
      const cut = index => readFile(join(dir, 'cut-' + index + '.png'))
      assert.notDeepEqual(await cut(43), await cut(44))
      assert.deepEqual(await cut(44), await cut(159))
      assert.deepEqual(await cut(43), await cut(160))
      assert.deepEqual(await cut(160), await cut(191))
      await record('shotLengths', film.shots.map(shot => shot.frameCount))
    }
    await write('edit_model3d_object', { ownerId: layerId,
      edit: { operation: 'add_primitive', kind: 'sphere', objectId: 'extraSphere' } })
    const excluded = await finish(call, await call('start_model3d_render',
      { ...input, target: { ...target, mode: 'exclude' } }), 'excluded')
    assert.notEqual(excluded.sha256, initial.sha256)
    assert.equal((await read()).scene.layers[0].model3d.modeling.objects.length, 2)
    if (fixture && !fixture.startsWith('--')) {
      const projects = join(profile, 'mcp', 'projects')
      await mkdir(projects, { recursive: true })
      await copyFile(fixture, join(projects, 'Ada-Test.chorono.json'))
      await write('load_project', { name: 'Ada-Test' })
      const ada = (await read()).scene.layers.find(layer => layer.type === 'model3d')
      const options = { layerId: ada.id, settings: { ...ada.model3d.render, width: 320, height: 180, samples: 4, device: 'cpu' },
        cameraId: ada.model3d.sceneObjects.activeCameraId, timeMs: 500, background: 'transparent', passes,
        target: { mode: 'only', instanceId: 'primary' } }
      await finish(call, await call('start_model3d_render', options), 'ada')
      if (process.argv.includes('--long')) {
        await finish(call, await call('start_model3d_render', { ...options,
          settings: { ...options.settings, width: 1280, height: 720, samples: 16 } }), 'ada-hd')
      }
    }
  })
})
console.log(process.argv.includes('--delivery')?'D2 delivery passed':process.argv.includes('--box-sequence') ? 'D1 render acceptance passed' : 'C1 render acceptance passed')
