import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Inspect the frozen Ada instance through real Desktop MCP and QuickJS.
 * Sample the interior of the longest opaque span so the check follows the
 * authored camera without assuming a fixed pixel location. */
export async function inspectPlanes({ ctx, call, write, ada, options, dir, evidence, render }) {
  const passes = ['beauty','alpha','objectId','materialId','visibleMask','depth','normal','ao','dof']
  const request = { ...options, cameraId: ada.model3d.sceneObjects.activeCameraId, timeMs: 500, passes,
    focus: { distance:3, radius:8, protectEdges:true }, ao:{radius:.75,samples:16},
    target: { mode: 'visible', instanceId: 'primary' },
    settings: { ...options.settings, width: 640, height: 360, samples: 4 } }
  const script = (method, input) => write('run_script',
    { code: 'scene.render.' + method + '(' + JSON.stringify(input) + ')' })
  const check = await script('capabilities', request)
  assert.deepEqual(check.supportedPasses, [...passes, 'clean', 'outline'])
  assert.equal(check.estimatedUncompressedBytes, 640 * 360 * 68)
  const job = await render(call, request, 'ada-planes')
  assert.deepEqual(job.readyPasses, passes)
  assert.ok((await script('list',{})).jobs.some(item=>item.jobId===job.jobId))
  const archive = await script('export',{jobId:job.jobId,expectedOutputRevision:job.outputRevision,
    passes:['depth','objectId','ao','dof'],name:'Ada-layers'})
  assert.ok(archive.bytes>640*360*20)
  const pixel = await ctx.application.evaluate(({ nativeImage }, path) => {
    const image = nativeImage.createFromPath(path)
    const { width, height } = image.getSize()
    const data = image.toBitmap()
    let pixel, longest = 0
    for (let y = 0; y < height; ++y) {
      let span = 0
      for (let x = 0; x < width; ++x) {
        span = data[4 * (y * width + x) + 3] === 255 ? span + 1 : 0
        if (span > longest) {
          longest = span
          pixel = { x: x - Math.floor(span / 2), y }
        }
      }
    }
    return pixel
  }, job.path)
  assert.ok(pixel)
  const samples = {}
  for (const previewPass of passes.slice(2)) {
    const input = {jobId: job.jobId, previewIndex: 0, previewPass, pixel}
    const result = await call('get_model3d_render_job', input)
    const scripted = await script('preview', input)
    assert.deepEqual(result.pixel, scripted.pixel)
    assert.equal(result.preview.pass, previewPass)
    samples[previewPass] = result.pixel
    await writeFile(join(dir, previewPass + '.png'), Buffer.from(result.preview.pngBase64, 'base64'))
  }
  assert.equal(samples.objectId.identity[0], 'primary')
  assert.deepEqual(samples.materialId.identity.slice(0, 2), samples.objectId.identity)
  assert.ok(samples.depth.value > 0)
  assert.ok(Math.abs(Math.hypot(...samples.normal.value) - 1) < 1e-5)
  assert.ok(samples.visibleMask.value > .99)
  await evidence('ada-pixels', samples)
  const edit = await write('apply_model3d_render', { jobId: job.jobId, operation: 'add_layers',
    passes: ['beauty','visibleMask'], expectedOutputRevision: job.outputRevision })
  const {clips} = await script('composition', { jobId: job.jobId })
  const matte = clips.find(c => c.pass === 'visibleMask')
  assert.equal(matte.visible, false)
  const beauty = clips.find(c => c.pass === 'beauty')
  await script('edit', { jobId: job.jobId, operation: 'edit_clip', clipId: beauty.id,
    maskJobId: job.jobId, maskClipId: matte.id, expectedOutputRevision: edit.outputRevision })
  const saved = await call('get_model3d_render_job', { jobId: job.jobId })
  assert.equal(saved.clips.find(c => c.id === beauty.id).maskClipId, matte.id)

  const focused=await script('edit',{jobId:job.jobId,operation:'batch',expectedOutputRevision:saved.outputRevision,
    edits:[{operation:'edit_clip',clipId:beauty.id,focus:request.focus},{operation:'edit_clip',clipId:beauty.id,opacity:.85}]})
  const clip=focused.clips.find(item=>item.id===beauty.id)
  assert.deepEqual(clip.focus,request.focus)
  assert.equal(clip.opacity,.85)
  const persisted=await call('get_model3d_render_job',{jobId:job.jobId})
  assert.equal(persisted.outputRevision,focused.outputRevision)
  assert.deepEqual(persisted.clips.find(item=>item.id===beauty.id).focus,request.focus)
  await evidence('archive',{bytes:archive.bytes,sha256:archive.sha256,focus:clip.focus})

  // The reference shot is an axis-aligned orthographic camera in scene units.
  // Place a native occluder on the sampled ray in this disposable copy.
  const camera = ada.model3d.sceneObjects.objects.find(o => o.id === request.cameraId)
  assert.equal(camera.projection, 'orthographic')
  const objectId = 'foregroundProbe'
  const editObject = edit => ({name:'edit_model3d_object',arguments:{ownerId:ada.id,edit}})
  const scale = camera.orthoHeight / request.settings.height
  const position = {
    x: camera.position.x + (pixel.x + .5 - request.settings.width / 2) * scale,
    y: camera.position.y - (pixel.y + .5 - request.settings.height / 2) * scale,
    z: camera.position.z - samples.depth.value * .5,
  }
  await write('batch_actions', {actions:[
    editObject({ operation:'add_primitive',kind:'sphere',objectId }),
    ...Object.entries(position).map(([axis,value])=>editObject({
      operation:'set_channel',property:'model3d.modeling.objectsById.'+objectId+'.position.'+axis,value,
    })),
  ]})
  const covered = await render(call, request, 'ada-covered')
  const probe = previewPass => call('get_model3d_render_job', {jobId: covered.jobId, previewPass, pixel})
  const mask = await probe('visibleMask')
  const foreground = await probe('objectId')
  assert.deepEqual(foreground.pixel.identity, ['@primitive',objectId])
  assert.equal(mask.pixel.value, 0)
  await writeFile(join(dir, 'occlusion.png'), Buffer.from(mask.preview.pngBase64, 'base64'))
  await evidence('occlusion', { before: samples.visibleMask, after: mask.pixel, foreground: foreground.pixel })
}
