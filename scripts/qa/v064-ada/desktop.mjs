import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { smoke, openGraphicsCanvas, chooseCommand } from '../../../packages/desktop/smoke.mjs'
import { beginFolder } from '../../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../../packages/desktop/mcp-smoke.mjs'
import { digest } from './rig.mjs'

const [, , directory, target] = process.argv
const input = resolve(directory, 'Ada-Face64.chorono.json'), output = resolve(target)
const report = JSON.parse(await readFile(join(directory, 'rig.json')))
const address = { ownerId: 'ada', instanceId: 'primary' }
const getModel = scene => scene.layers.find(layer => layer.id === address.ownerId).model3d.content.instances.primary
const actorOnly = process.argv.includes('--actor')
await mkdir(output, { recursive: false })

/** Check the saved copy in an isolated real editor. Only change the test
 * document after saving. Each change requires a fresh, matching read. */
await smoke(async ctx => {
  await beginFolder(ctx, 'Ada Face 64')
  await openGraphicsCanvas(ctx.page)
  await exerciseDesktopMCP(ctx.page, ctx.profile, output, ctx.port, async call => {
    const read = async () => {
      const { documentEpoch, revision, readToken, scene } = await call('get_scene')
      return { documentEpoch, revision, readToken, count: scene.layers.length, model: scene.layers.length ? getModel(scene) : null }
    }
    const projects = join(ctx.profile, 'mcp', 'projects')
    await mkdir(projects, { recursive: true })
    // A separate pose/Undo test avoids transferring the 23 MB movie scene
    // for every edit. Leave all the actor's data and transforms in place.
    const source = JSON.parse(await readFile(input))
    if (actorOnly) {
      source.assets = source.assets.filter(asset => asset.id === 'ada_face64_glb')
      source.layers = source.layers.filter(layer => layer.id === 'ada')
      for (const timeline of source.timelines)
        timeline.tracks = timeline.tracks.filter(track => track.target.startsWith('layers.ada.'))
    }
    await writeFile(join(projects, 'FaceInput.chorono.json'), JSON.stringify(source), { flag: 'wx' })
    const initial = await read()
    assert.equal(initial.count, 0)
    await call('load_project', { name: 'FaceInput', expectedRevision: initial.revision, readToken: initial.readToken })
    const character = () => call('get_model3d_character', address)
    const loaded = await character()
    assert.equal(loaded.assetRevision, report.revision)
    assert.deepEqual(loaded.roles, ['jawOpen', 'eyeLookX', 'eyeLookY', ...Object.keys(report.binding.morphs)])
    assert.equal(loaded.bones.length, 69)
    for (const { nodeId } of report.mapping)
      assert.equal(loaded.bones.find(bone => bone.id === nodeId).parentId, 'n2')
    // On reopen, wait for the embedded video to decode. The first raster can
    // have the actor and firefly over the flat fallback colour. Keep the
    // exact full-frame comparison and fail if the forest never appears.
    const preview = async (name, expected) => {
      for (let attempt = 0; attempt < 8; ++attempt) {
        const frame = await call('render_preview', { timeMs: 750, timelineIds: ['ada_timeline'], width: 1280 })
        assert.equal(frame.mimeType, 'image/png')
        const png = Buffer.from(frame.data, 'base64')
        if (expected ? digest(png) === expected : actorOnly || png.length > 800000) {
          await writeFile(join(output, name + '.png'), png, { flag: 'wx' })
          console.log(name, digest(png))
          return digest(png)
        }
        await delay(450)
      }
      throw Error('Could not verify all layers for ' + name)
    }
    const validate = async () => {
      const result = await call('validate_scene')
      const codes = result.errors.map(item => item.code)
      assert.ok(codes.every(code => code === 'UNSUPPORTED_3D'), JSON.stringify(codes))
      return codes
    }
    const codes = await validate()
    const original = await preview('neutral')
    const save = async () => {
      const { model, revision } = await read()
      assert.equal(model.revision, report.revision)
      return call('save_project', { name: 'Ada-Face64', expectedRevision: revision })
    }
    const saved = await save()
    const bytes = await readFile(saved.path)
    const data = JSON.parse(bytes)
    assert.deepEqual(getModel(data), getModel(source))
    assert.ok(isDeepStrictEqual(data, source), 'Saved project differs from the tested source')
    assert.equal(digest(Buffer.from(data.assets.find(item => item.id === 'ada_face64_glb').url.split(',')[1], 'base64')), report.revision)
    await writeFile(join(output, 'Ada-Face64.chorono.json'), bytes, { flag: 'wx' })
    const write = async (name, args) => {
      const { documentEpoch, revision, readToken, model } = await read()
      assert.equal(model.revision, report.revision)
      assert.equal(documentEpoch, epoch)
      return call(name, { ...args, expectedRevision: revision, readToken })
    }
    let epoch = (await read()).documentEpoch
    await write('load_project', { name: 'Ada-Face64' })
    epoch = (await read()).documentEpoch
    assert.deepEqual((await character()).face, loaded.face)
    assert.equal(await preview('reopened', original), original)
    if (!actorOnly) {
      await writeFile(join(output, 'desktop.json'), JSON.stringify({ codes, reopened: true, neutral: original,
        revision: report.revision, saved: digest(bytes) }, null, 2), { flag: 'wx' })
      return
    }
    const poses = [['jaw', { jawOpen: 1 }], ['gaze', { eyeLookX: 1, eyeLookY: .6 }]]
    if (report.geometry) poses.push(['blink', { 'eyeBlink.L': 1 }], ['round', { 'viseme.O': 1 }])
    for (const [name, values] of poses) {
      await write('edit_model3d_character', { ...address, assetRevision: report.revision, edit: { kind: 'pose', values } })
      const current = (await character()).face.values
      for (const [key, value] of Object.entries(values)) assert.equal(current[key], value)
      assert.notEqual(await preview(name), original)
      const checkpoint = await read()
      assert.equal(checkpoint.documentEpoch, epoch)
      assert.deepEqual(checkpoint.model.face.values, current)
      await chooseCommand(ctx.page, 'Edit', 'Undo')
      assert.deepEqual((await character()).face, loaded.face)
    }
    assert.equal(await preview('restored', original), original)
    const result = { roles: loaded.roles, revision: report.revision, sourceRevision: (await read()).revision,
      codes, reopened: true, undo: true, neutral: original, saved: digest(bytes) }
    await writeFile(join(output, 'desktop.json'), JSON.stringify(result, null, 2), { flag: 'wx' })
    console.log(result)
  })
})
