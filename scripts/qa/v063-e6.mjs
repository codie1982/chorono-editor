import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { openGraphicsCanvas, resizeWindow, smoke } from '../../packages/desktop/smoke.mjs'

const root = await mkdtemp(resolve('build/qa-v063-e6-'))
const fixture = process.argv[2]
assert.ok(fixture, 'Pass the portable Ada source project.')
console.log(root)

/** Reuse the rig test asset. The second actor exercises a real blend shape
 * even when the production character contains only body skinning. */
async function secondActor(projects) {
  const outfile = join(root, 'fixture.cjs')
  await build({ stdin: { contents: `
    export { animatedModelBytes } from './src/lib/model3d/__tests__/animatedModel'
    export { emptyScene } from './src/lib/defaults'
    export { newModelLayer } from './src/lib/model3d/source/modelDefaults'
  `, resolveDir: process.cwd() }, bundle: true, platform: 'node', packages: 'external', outfile })
  const { emptyScene, newModelLayer, animatedModelBytes } = createRequire(import.meta.url)(outfile)
  const scene = emptyScene()
  const bytes = Buffer.from(animatedModelBytes(true)).toString('base64')
  scene.assets = [{ id: 'actor', name: 'Expression', type: 'model3d', url: 'data:model/gltf+json;base64,' + bytes }]
  scene.layers = [newModelLayer('face', 'actor')]
  await writeFile(join(projects, 'Expression.chorono.json'), JSON.stringify(scene))
}

/** Exercise guarded authoring, portable save/reopen and a real package
 * export inside the private Electron smoke profile. Keep only test evidence. */
await smoke(async ctx => {
  const { page, profile, port, application } = ctx
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.on('will-prevent-unload', event => event.preventDefault()) && true)
  await beginFolder(ctx, 'E6 acceptance')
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
      await writeFile(join(projects, 'Ada-E6.chorono.json'), JSON.stringify(sample))
      await secondActor(projects)
      await write('load_project', { name: 'Ada-E6' })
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
      await call('save_project', { name: 'Linked', expectedRevision: (await read()).revision })
      await write('load_project', { name: 'Linked' })
      await call('render_preview', { timeMs: 42 * 1000 / 24, width: 640 })
      for (const [frame, id] of [[43, 'close'], [44, camera.id], [159, camera.id], [160, 'bank']]) {
        const timeMs = frame * 1000 / 24
        const linked = await call('get_model3d_character', { ...address, timeMs })
        assert.equal(linked.camera.cameraId, id)
        const [{ link, position }] = linked.followers
        assert.equal(link.jointId, bone.id)
        assert.equal(link.xyMode, 'pin')
        assert.equal(position.visible, true)
        const { anchorX, anchorY } = scene.layers.find(l => l.id === layerId).transform
        const x = (position.x + anchorX) * .75, y = (position.y + anchorY) * .75
        console.log('Preview', frame, id, x, y)
        // Reference from decoding the original glTF clip at 44/24 seconds
        // and applying its orthographic lens and box affine at 960x540.
        if (frame === 44) assert.ok(Math.hypot(x - 272.44143, y - 254.93807) <= .5)
        const image = await call('render_preview', { timeMs, width: 960 })
        await writeFile(join(root, 'frame-' + frame + '.png'), Buffer.from(image.data, 'base64'))
      }
      await attach({ kind: 'clear_link', layerId })
      await attach({ kind: 'clear_cuts' })
      assert.deepEqual(flight((await read()).scene), flight(scene))
      assert.equal((await call('get_model3d_character', address)).followers.length, 0)
      console.log('Ada', ada.diagnostic, bone.name, 'flight restored')
      await write('load_project', { name: 'Expression' })
      const actor = { ownerId: 'face', instanceId: 'primary' }
      const inspect = () => call('get_model3d_character', actor)
      const { morphs: [{ nodeId, index }], assetRevision } = await inspect()
      const edit = edit => write('edit_model3d_character', { ...actor, assetRevision, edit })
      await edit({ kind: 'bind_face', morphs: { 'viseme.AA': { nodeId, index } } })
      await edit({ kind: 'pose', values: { 'viseme.AA': .8 } })
      await edit({ kind: 'save_pose', name: 'AA' })
      await edit({ kind: 'neutral' })
      assert.equal((await inspect()).face.values['viseme.AA'], 0)
      const out = await call('export_model3d_character', { ...actor, assetRevision, rate: 24, name: 'Expression', write: true })
      const file = JSON.parse(await readFile(out.path, 'utf8'))
      assert.equal(file.baked.rate, 24)
      assert.equal(file.editable.projectModelScenes[0].model3d.content.instances.primary.poseLibrary[0].face['viseme.AA'], .8)
      console.log('Expression', out.format, out.rate, out.poses, out.bytes)

      // Leave the body channel underneath an expression-only strip. The
      // incoming clip deliberately contains a conflicting translation.
      const animate = edit => write('edit_model3d_animation', { ownerId: actor.ownerId, edit })
      const sampleClip = async clipId => JSON.parse((await call('get_model3d_animation', {
        ownerId: actor.ownerId, clipId, timeMs: 500,
      })).content)
      const x = 'model3d.position.x'
      const mouth = 'model3d.content.instances.primary.face.values.viseme.AA'
      for (const [clipId, value] of [['body', 2], ['vowel', 8]]) {
        await animate({ operation: 'create_clip', clipId, durationMs: 1000 })
        await animate({ operation: 'upsert_keys', clipId, property: x, keys: [{ timeMs: 0, value: 0 }, { timeMs: 1000, value }] })
      }
      await animate({ operation: 'upsert_keys', clipId: 'vowel', property: mouth,
        keys: [{ timeMs: 0, value: 0 }, { timeMs: 1000, value: 1 }] })
      const original = (await sampleClip('body')).clip
      const strip = { startMs: 0, inMs: 0, outMs: 1000, speed: 1, repeats: 1, fadeMs: 0, curve: 'linear' }
      await animate({ operation: 'mixdown', clipId: 'mixed', name: 'Body with voice', fps: 24,
        mix: { root: 'clip', strips: [{ ...strip, clipId: 'body' }, { ...strip, clipId: 'vowel', mask: [mouth] }] } })
      const { values } = await sampleClip('mixed')
      assert.equal(values[x], 1)
      assert.equal(values[mouth], .5)
      assert.deepEqual((await sampleClip('body')).clip, original)
      console.log('Preserved body', values[x], 'masked AA', values[mouth])
    })
  } catch (error) {
    await page.screenshot({ path: join(root, 'error.png'), timeout: 4000 }).catch(() => {})
    throw error
  }
})
