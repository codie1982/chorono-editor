import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { openGraphicsCanvas, resizeWindow, smoke } from '../../packages/desktop/smoke.mjs'

const root = await mkdtemp(resolve('build/qa-v063-e7-'))
const fixture = process.argv[2]
assert.ok(fixture, 'Pass the portable Ada source project.')
console.log(root)

/** Exercise guarded authoring, portable save/reopen and a real package
 * export inside the private Electron smoke profile. Keep only test evidence. */
await smoke(async ctx => {
  const { page, profile, port, application } = ctx
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.on('will-prevent-unload', event => event.preventDefault()) && true)
  await beginFolder(ctx, 'E7 acceptance')
  await openGraphicsCanvas(page)
  await resizeWindow(application, page, 1440, 900)
  try {
    await exerciseDesktopMCP(page, profile, root, port, async call => {
      const read = () => call('get_scene', {})
      const write = async (name, input = {}) => {
        console.log('Editing', name, input.edit?.kind ?? input.name)
        const { revision, readToken } = await read()
        return call(name, { ...input, expectedRevision: revision, readToken })
      }
      const projects = join(profile, 'mcp', 'projects')
      await mkdir(projects, { recursive: true })
      // Keep both original flight tracks and wing playback. Add two distinct
      // cameras only in the isolated test copy. The middle shot retains the
      // source lens and placement for the independent projection check.
      const sample = JSON.parse(await readFile(fixture, 'utf8'))
      const objects = sample.layers.find(l => l.type === 'model3d').model3d.sceneObjects.objects
      const camera = objects.find(item => item.kind === 'camera')
      for (const [id, dx] of [['close', -.04], ['bank', .05]]) {
        const move = p => ({ ...p, x: p.x + dx })
        objects.push({ ...camera, id, name: id, position: move(camera.position), target: move(camera.target) })
      }
      await writeFile(join(projects, 'Ada-E7.chorono.json'), JSON.stringify(sample))
      await write('load_project', { name: 'Ada-E7' })
      const { scene } = await read()
      const address = { ownerId: scene.layers.find(l => l.type === 'model3d').id, instanceId: 'primary' }
      const ada = await call('get_model3d_character', address)
      assert.deepEqual(ada.roles, [])
      assert.match(ada.diagnostic, /No facial morphs/)
      const bone = ada.bones.find(b => /RightHandIndex3/i.test(b.name))
      assert.ok(bone)
      const layerId = scene.layers.find(l => l.type === 'frameSequence').id
      const attach = edit => write('edit_model3d_character', { ...address, assetRevision: ada.assetRevision, edit })
      const flight = doc => doc.timelines[0].tracks.filter(t => ['x', 'y'].some(
        axis => t.target === 'layers.' + layerId + '.transform.' + axis))
      assert.deepEqual(flight(scene).map(t => t.keyframes.length), [192, 192])
      await attach({ kind: 'camera_cuts', fps: 24, shots: [
        { firstFrame: 0, lastFrame: 44, cameraId: 'close' },
        { firstFrame: 44, lastFrame: 160, cameraId: camera.id },
        { firstFrame: 160, lastFrame: 191, cameraId: 'bank' },
      ] })
      await attach({ kind: 'attach', layerId, jointId: bone.id, xyMode: 'pin', socket: { x: 0, y: 0, z: 0 } })
      const material = await call('get_model3d_material', address)
      const { nodeId, slotId, materialId } = material.slots[0]
      const slot = { ...address, nodeId, slotId }
      const edges = { version: 1, silhouette: true, depth: true, normal: true, depthPercent: 1.2, normalDegrees: 47 }
      const toon = { family: 'celToon', bands: 3, threshold: .37, stops: [.72], keyGain: 1, fillGain: .8,
        castShadow: false, receiveShadow: false, specular: 0, rim: 0, outline: 1, view: 'composite', edges }
      await write('edit_model3d_material', { ...slot, materialId, assetRevision: material.assetRevision, edit: { kind: 'surface', toon } })
      const memory = () => application.evaluate(({ app }) =>
        app.getAppMetrics().reduce((sum, process) => sum + process.memory.workingSetSize, 0))
      const preview = async frame => {
        const start = performance.now()
        const image = await call('render_preview', { timeMs: frame * 1000 / 24, width: 640 })
        const bytes = Buffer.from(image.data, 'base64')
        const hash = createHash('sha256').update(bytes).digest('hex')
        console.log('Frame', frame, hash, Math.round(performance.now() - start), 'ms', await memory(), 'KiB Electron working set')
        await writeFile(join(root, frame + '-' + hash.slice(0, 8) + '.png'), bytes)
        return hash
      }
      await preview(42)
      const before = await preview(44)
      const rows = [
        ['filmGrade', { warmth: .1, ev: .25, saturation: 1.1 }],
        ['filmLight', { sourceId: layerId, gain: .8, spanX: .12, spanY: .18 }],
        ['filmVignette', { strength: .3 }],
        ['filmLines', { channel: 'luma', opacity: .3, edgeThreshold: .2 }],
      ]
      const effect = (owner, type, params) => ({ name: 'edit_2d_effect_stack',
        arguments: { layerId: owner, operation: { kind: 'add', id: type, type, params } } })
      await write('batch_actions', { actions: [
        ...rows.map(([type, params]) => effect(address.ownerId, type, params)),
        effect(layerId, 'filmOutline', { widthPx: 2 }),
      ] })
      await call('save_project', { name: 'Look', expectedRevision: (await read()).revision })
      const after = await preview(44)
      assert.notEqual(before, after)
      await write('load_project', { name: 'Look' })
      assert.deepEqual((await call('get_model3d_material', slot)).surface.toon.edges, edges)
      const model = (await read()).scene.layers.find(l => l.id === address.ownerId)
      assert.deepEqual(model.effectsChain.slice(-4).map(row => row.type), rows.map(([type]) => type))
      await preview(42)
      const cuts = new Map()
      for (const [frame, id] of [[0,'close'],[43,'close'],[44,camera.id],[159,camera.id],[160,'bank'],[191,'bank']]) {
        const pose = await call('get_model3d_character', { ...address, timeMs: frame * 1000 / 24 })
        assert.equal(pose.camera.cameraId, id)
        cuts.set(frame, await preview(frame))
      }
      assert.equal(cuts.get(44), after)
      for (const frame of [160, 44, 43, 159]) assert.equal(await preview(frame), cuts.get(frame))
      assert.notEqual(cuts.get(43), cuts.get(44))
      assert.notEqual(cuts.get(159), cuts.get(160))
      const script = (method, args) => write('run_script', { code: 'scene.render.' + method + '(' + JSON.stringify(args) + ')' })
      const passes = ['beauty', 'clean', 'outline', 'depth']
      const request = { layerId: model.id, timeMs: 500, cameraId: camera.id, background: 'transparent',
        target: { mode: 'only', instanceId: 'primary' }, passes,
        settings: { ...model.model3d.render, width: 640, height: 360, device: 'cpu', shader: 'toon', samples: 4, format: 'png' } }
      const caps = await script('capabilities', request)
      for (const pass of passes) assert.ok(caps.supportedPasses.includes(pass))
      let job = await call('start_model3d_render', request)
      const { jobId } = job
      for (let i=0; i<500 && job.state === 'rendering'; i++) {
        await delay(300)
        job = await call('get_model3d_render_job', { jobId })
      }
      assert.equal(job.state, 'complete', job.error)
      const originals = new Set()
      for (const previewPass of passes) {
        const { preview } = await call('get_model3d_render_job', { jobId, previewIndex: 0, previewPass })
        originals.add(preview.pngBase64)
        await writeFile(join(root, previewPass + '.png'), Buffer.from(preview.pngBase64, 'base64'))
      }
      assert.equal(originals.size, passes.length)
      const added = await write('apply_model3d_render', { jobId, expectedOutputRevision: job.outputRevision,
        operation: 'add_layers', passes: ['beauty'] })
      const clipId = added.clips.find(clip => clip.pass === 'beauty').id
      const ink = { opacity: .55, color: '#512a48' }
      const patch = { jobId, operation: 'edit_clip', clipId, expectedOutputRevision: added.outputRevision }
      const edited = await script('edit', { ...patch, ink })
      assert.deepEqual((await script('composition', { jobId })).clips.find(c => c.id === clipId).ink, ink)
      await assert.rejects(write('apply_model3d_render', { ...patch, ink }), /outputRevision/)
      const restored = await write('apply_model3d_render', { ...patch, expectedOutputRevision: edited.outputRevision, clearInk: true })
      assert.equal(restored.clips.find(c => c.id === clipId).ink, undefined)
      console.log('Portable look, camera cuts, independent frames, CPU passes and ink verified.')
    })
  } catch (error) {
    await page.screenshot({ path: join(root, 'error.png'), timeout: 4000 }).catch(() => {})
    throw error
  }
})
