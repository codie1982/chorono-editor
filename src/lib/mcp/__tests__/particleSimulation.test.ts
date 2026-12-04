import { assetSourcePool } from '@/lib/asset/sources'
import { describe, expect, it, vi } from 'vitest'
import { fakeEditor } from './support/fakeEditor'
import { particle2DFixture } from '@/lib/particles/__tests__/particle2DFixture'
import { particle3DFixture } from '@/lib/particles/__tests__/particle3DFixture'
import { particleSessionForDocument } from '@/lib/particles/editor/ParticleDocumentSessions'
import { particleEmissionFixture } from '@/lib/particles/__tests__/particleEmissionFixture'
import { accelerationPath, particleTimelineFixture, particleTimelineId, ratePath } from '@/lib/particles/__tests__/particleTimelineFixture'

/** Real broker → source authorization → editor dispatch → document-owned runtime/Bake, using the same tools advertised to MCP clients. */
describe('phase-one particle MCP workflows', () => {
  it.each(['MCP', 'QuickJS'] as const)('records exact particles and applies/undoes playback prepared by %s', async surface => {
    const editor = fakeEditor('Particle acceptance')
    editor.replaceDocument(particle2DFixture())
    // The tiny broker host has no React history owner. Adopt source URLs at
    // the same synchronous dispatch boundary as the real editor history.
    const pins: ReturnType<typeof assetSourcePool.retainAssets>[] = []
    const dispatch = editor.host.editor.dispatchCommand
    editor.host.editor.dispatchCommand = command => { dispatch(command); pins.push(assetSourcePool.retainAssets(editor.host.editor.getScene().assets, { transferCreators: true })) }
    try {
      const first = await editor.call('inspect_particle_simulation', { layerId: 'emitter', timeMs: 0, particleId: '501' })
      expect(first.particles[0].particleId).toBe('501')
      const captureRequest = { layerId: 'emitter', operation: 'start', startTick: 0, endTick: 6, maxBytes: 16 * 1024 ** 2, maxEvents: 10000 }
      if (surface === 'MCP') {
        await editor.call('control_particle_capture', captureRequest)
      } else {
        const dry = await editor.call('run_script', { dryRun: true,
          code: 'scene.controlParticleCapture(' + JSON.stringify(captureRequest) + ')' })
        expect(dry).toMatchObject({ pendingParticleCapture: 'control_particle_capture', commandCount: 0 })
        expect(await editor.call('inspect_particle_simulation', { layerId: 'emitter', recordedTick: 0 }))
          .toMatchObject({ status: 'not-recorded' })
        const started = await editor.call('apply_script_plan', { planId: dry.planId,
          readToken: dry.readToken, expectedRevision: dry.revision })
        expect(started).toMatchObject({ particleCapture: { status: { capture: { state: 'recording' } } }, commandCount: 0 })
      }
      const exact = await editor.call('inspect_particle_simulation', { layerId: 'emitter', timeMs: 500, particleId: '501' })
      expect(exact.particles[0].position[0]).toBeCloseTo(.849, 7)
      expect(exact.particles[0].velocity[0]).toBeCloseTo(-1, 7)
      expect(exact.hits[0]).toMatchObject({ targetObjectId: 'wall', normal: [-1, 0] })
      expect(exact.hits[0].timeSeconds).toBeCloseTo(.45, 7)
      const contact = await editor.call('measure_particle_geometry', { layerId: 'emitter', recordedTick: 5,
        particleId: '501', target: { kind: 'collider', id: 'wall' } })
      expect(contact).toMatchObject({ snapshotId: exact.snapshotId, tick: 5, status: 'found', measurement: { intersects: false, nearestPoint: [1, 1] } })
      expect(contact.measurement.centerDistanceMeters).toBeCloseTo(.151, 7)
      expect(contact.measurement.clearanceMeters).toBeCloseTo(.051, 7)
      const request = { layerId: 'emitter', recordedTick: 5, particleId: '501' }
      const captured = surface === 'MCP' ? await editor.call('inspect_particle_simulation', request)
        : (await editor.call('run_script', { code: 'scene.inspectParticleSimulation(' + JSON.stringify(request) + ')' })).particleRead
      expect(captured.snapshotId).toBe(exact.snapshotId)
      await editor.call('inspect_particle_simulation', { layerId: 'emitter', timeMs: 600, particleId: '501' })
      const stop = { layerId: 'emitter', operation: 'stop' }
      const stopped = surface === 'MCP' ? await editor.call('control_particle_capture', stop)
        : (await editor.call('run_script', { code: 'scene.controlParticleCapture(' + JSON.stringify(stop) + ')' })).particleCapture
      expect(stopped.status.capture).toMatchObject({ state: 'complete', lastCompleteTick: 6 })
      const exported = await editor.call('export_particle_capture', { layerId: 'emitter', format: 'json' })
      expect(JSON.parse(Buffer.from(exported.data, 'base64').toString()).frames).toHaveLength(7)
      const before = editor.host.editor.getScene(), history = editor.historyLength()
      await expect(editor.rawCall('prepare_particle_bake', { layerId: 'emitter', firstTick: 0, lastTick: 5 })).rejects.toMatchObject({ code: 'EXPECTED_REVISION_REQUIRED' })
      const options = { layerId: 'emitter', firstTick: 0, lastTick: 5, maxBytes: 4 * 1024 ** 2 }
      let prepared
      if (surface === 'MCP') {
        prepared = await editor.call('prepare_particle_bake', options)
      } else {
        const dry = await editor.call('run_script', { dryRun: true,
          code: 'scene.prepareParticleBake(' + JSON.stringify(options) + ')' })
        expect(dry).toMatchObject({ pendingBake: 'prepare_particle_bake', commandCount: 0 })
        expect((await editor.call('get_particle_bake')).bakeJob).toBeNull()
        prepared = await editor.call('apply_script_plan', { planId: dry.planId,
          readToken: dry.readToken, expectedRevision: dry.revision })
      }
      const { bakeJob: { jobId } } = prepared
      let job
      for (let i = 0; i < 100; i++) {
        job = (await editor.call('get_particle_bake')).bakeJob
        if (!['queued', 'running'].includes(job.status)) break
        await new Promise(resolve => setTimeout(resolve, 5))
      }
      expect(job.status, job.error).toBe('preview-ready')
      expect(editor.host.editor.getScene()).toBe(before)
      expect(editor.historyLength()).toBe(history)
      const preview = await editor.call('get_particle_bake', { jobId, tick: 5 })
      expect(preview.bakeJob.frame.particles[500].particleId).toBe('501')
      await expect(editor.call('commit_particle_bake', { jobId: 'different-job' })).rejects.toThrow(/candidate changed/)
      await editor.call('commit_particle_bake', { jobId })
      expect(editor.host.editor.getScene().layers[1].particleEmitter?.playback?.enabled).toBe(true)
      expect(editor.historyLength()).toBe(history + 1)
      const playback = await editor.call('inspect_particle_simulation', { layerId: 'emitter', timeMs: 500, particleId: '501' })
      expect(playback.runtime.playback).toBe(true)
      expect(playback.particles[0].position[0]).toBeCloseTo(.849, 7)
      const reset = { layerId: 'emitter', operation: 'reset' }
      const resetCapture = () => surface === 'MCP' ? editor.call('control_particle_capture', reset)
        : editor.call('run_script', { code: 'scene.controlParticleCapture(' + JSON.stringify(reset) + ')' })
      await expect(resetCapture()).rejects.toThrow(/Clear applied playback/)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(before)
      await resetCapture()
      expect(editor.host.editor.getScene()).toBe(before)
      expect(editor.historyLength()).toBe(history)
    } finally { await editor.close(); pins.forEach(pin => pin.release()) }
  }, 15000)

  it('authors particle artwork and exact query-only geometry with the native and QuickJS surfaces', async () => {
    const editor = fakeEditor('Particle appearance and measurement')
    const fixture = particle2DFixture(1), wall = fixture.layers[0]
    editor.replaceDocument({ ...fixture, layers: [...fixture.layers,
      { ...wall, id: 'near-wall', transform: { ...wall.transform, x: 5 } }] })
    try {
      await editor.call('set_particle_appearance', { layerId: 'emitter', source: { kind: 'sceneLayer', layerId: 'wall' },
        displayLimits: { viewport: 0, final: 100 } })
      const source = await editor.call('get_scene')
      expect(source.scene.layers[1].particleEmitter.rendering).toMatchObject({ prototype: { kind: 'sceneLayer', layerId: 'wall' },
        displayLimits: { viewport: 0, final: 100 } })
      expect((await editor.call('validate_scene')).errors?.join(' ')).not.toMatch(/Unsafe property|appearance prototype/)
      const result = await editor.call('measure_particle_geometry', { layerId: 'emitter', timeMs: 0,
        particleId: '1', target: { kind: 'layer', id: 'near-wall' } })
      expect(result).toMatchObject({ status: 'found', tick: 0, measurement: { intersects: true } })
      expect(result.measurement.centerDistanceMeters).toBeCloseTo(.05, 12)
      expect(result.measurement.clearanceMeters).toBeCloseTo(-.05, 12)
      const read = await editor.call('run_script', { code: `scene.measureParticleGeometry({layerId:'emitter',timeMs:0,particleId:'1',target:{kind:'layer',id:'near-wall'}})` })
      expect(read).toMatchObject({ commandCount: 0, revision: source.revision, particleRead: result })
      const pending = await editor.call('run_script', { dryRun: true,
        code: `scene.inspectParticleSimulation({layerId:'emitter',timeMs:0,particleId:'1'})` })
      expect(pending).toMatchObject({ pendingParticleRead: 'inspect_particle_simulation', commandCount: 0 })
      const applied = await editor.call('apply_script_plan', { planId: pending.planId, expectedRevision: pending.revision, readToken: pending.readToken })
      expect(applied.particleRead).toMatchObject({ status: 'found', tick: 0, particles: [{ particleId: '1' }] })
      await expect(editor.call('run_script', { code: `scene.inspectParticleSimulation({layerId:'emitter'}); scene.add('rect')` }))
        .rejects.toThrow(/separate script/)
      await expect(editor.call('run_script', { code: `scene.get('emitter').particles.rendering({prototype:{kind:'primitive'}})` }))
        .rejects.toThrow(/Unsafe property 'prototype'/)
      await editor.call('run_script', { code: `scene.get('emitter').particles.appearance({source:{kind:'primitive'},displayLimits:{viewport:1,final:100}}).seed(7)` })
      expect(editor.host.editor.getScene().layers[1].particleEmitter).toMatchObject({ rendering: { prototype: { kind: 'primitive' },
        displayLimits: { viewport: 1, final: 100 } }, simulation: { instance: { seed: 7 } } })
      await expect(editor.call('set_particle_appearance', { layerId: 'emitter', source: { kind: 'image', assetId: 'missing' } }))
        .rejects.toThrow(/existing image asset/)
      await expect(editor.call('run_script', { code: `scene.prepareParticleBake({layerId:'emitter'}); scene.add('rect')` }))
        .rejects.toThrow(/separate script/)
      editor.interceptJobs(job => {
        if (job.method !== 'inspect_particle_simulation') return
        editor.interceptJobs(undefined)
        editor.replaceDocument(editor.host.editor.getScene(), editor.host.editor.getRevision())
      })
      await expect(editor.call('run_script', { code: `scene.inspectParticleSimulation({layerId:'emitter'})` }))
        .rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_CHANGED' })
    } finally { await editor.close() }
  })

  it('refuses to replace capture if the source changes during a QuickJS start request', async () => {
    const editor = fakeEditor('Particle capture revision guard')
    const original = particle2DFixture(1)
    editor.replaceDocument(original)
    const session = particleSessionForDocument(editor.host.editor.getDocumentSignal())
    const prepare = session.prepareFrame.bind(session)
    const deferred = vi.spyOn(session, 'prepareFrame').mockImplementationOnce(async (...args) => {
      const frame = await prepare(...args)
      editor.host.editor.dispatchCommand({
        label: 'Resize composition while preparing capture',
        execute: scene => ({ ...scene, composition: { ...scene.composition, width: scene.composition.width + 1 } }),
        undo: () => original,
      })
      return frame
    })
    try {
      await expect(editor.call('run_script', { code: `scene.controlParticleCapture({
        layerId:'emitter', operation:'start', startTick:0, endTick:5, maxBytes:4194304, maxEvents:10000
      })` })).rejects.toMatchObject({ code: 'SOURCE_REVISION_CONFLICT' })
      expect(session.capture('emitter')).toBeUndefined()
      expect(editor.historyLength()).toBe(1)
    } finally {
      deferred.mockRestore()
      await editor.close()
    }
  }, 15000)

  it.each(['MCP', 'QuickJS'] as const)('authors an animated emission surface through %s', async surface => {
    const editor = fakeEditor('Particle emission source')
    const before = particleEmissionFixture()
    editor.replaceDocument(before)
    try {
      const inspect = async (timeMs: number) => {
        const args = { layerId: 'emitter', timeMs, particleId: '1' }
        if (surface === 'MCP') return editor.call('inspect_particle_simulation', args)
        const result = await editor.call('run_script', { code: 'scene.inspectParticleSimulation(' + JSON.stringify(args) + ')' })
        return result.particleRead
      }
      const setFollow = async (followSurface: boolean) => {
        const edit = { kind: 'parameters', nodeId: 'emit',
          patch: { shape: 'path', sourceLayerId: 'moving-mesh', boundary: 'fill', followSurface } }
        if (surface === 'MCP') await editor.call('edit_particle_graph', { layerId: 'emitter', edit })
        else await editor.call('run_script', { code: "scene.get('emitter').particles.editGraph(" + JSON.stringify(edit) + ')' })
      }
      await setFollow(true)
      const birth = (await inspect(0)).particles[0]
      const attached = (await inspect(500)).particles[0]
      expect(attached.particleId).toBe(birth.particleId)
      // Translation is 80 px/s with 100 px/m, so half a second moves 0.4 m.
      expect(attached.position[0] - birth.position[0]).toBeCloseTo(.4, 12)
      await setFollow(false)
      expect((await inspect(500)).particles[0].position).toEqual(birth.position)
      await editor.call('undo')
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(before)
    } finally { await editor.close() }
  }, 15000)

  it.each(['MCP', 'QuickJS'] as const)('keys fixed-step rate and acceleration on the second Timeline through %s', async surface => {
    const editor = fakeEditor('Particle Timeline parity')
    const fixture = particleTimelineFixture()
    // The fixture has two visual/physical clocks. Write the reviewed physical
    // keys through the public action or script instead of relying on fixture data.
    const timeline = fixture.timelines[1]
    const before = { ...fixture, timelines: [fixture.timelines[0], { ...timeline, tracks: timeline.tracks.slice(2) }] }
    editor.replaceDocument(before)
    const fields = [
      { layerId: 'particle-rate', property: ratePath.slice('layers.particle-rate.'.length), values: [10, 20] },
      { layerId: 'particle-force', property: accelerationPath.slice('layers.particle-force.'.length), values: [2, 4] },
    ]
    try {
      for (const { layerId, property, values } of fields) {
        const keys = values.map((value, index) => ({ timeMs: index === 0 ? 100 : 600, value, easing: { type: 'hold' } }))
        if (surface === 'MCP') {
          await editor.call('set_keyframes', { timelineId: particleTimelineId, layerId, property, keyframes: keys })
        } else {
          const code = keys.map(key => 'timeline.key(' + [layerId, property, key.timeMs, key.value, key.easing].map(value => JSON.stringify(value)).join(',') + ')').join(';')
          await editor.call('run_script', { code: 'const timeline = scene.timeline(' + JSON.stringify(particleTimelineId) + ');' + code })
        }
      }
      const atEnd = await editor.call('inspect_particle_simulation', { layerId: 'particle-rate', timeMs: 1100 })
      const force = await editor.call('inspect_particle_simulation', { layerId: 'particle-force', timeMs: 1100, particleId: '1' })
      // Left-endpoint integration gives (10×0.5)+(20×0.5) births. With
      // semi-implicit Euler at 10 Hz, velocity finishes at 3 and x at 1.9 m.
      expect(atEnd.particles).toHaveLength(15)
      expect(force.particles[0].position[0]).toBeCloseTo(1.9, 12)
      expect(force.particles[0].velocity[0]).toBeCloseTo(3, 12)
      expect(editor.host.editor.getScene().timelines[0]).toEqual(before.timelines[0])
      expect(editor.host.editor.getScene().layers).toEqual(before.layers)

      const authored = editor.host.editor.getScene()
      const track = authored.timelines[1].tracks.find(item => item.target === accelerationPath)!
      const edit = { operation: 'delete', keys: [{ target: track.target, keyId: track.keyframes[1].id }] }
      if (surface === 'MCP') await editor.call('edit_timeline_keys', { timelineId: particleTimelineId, edit })
      else await editor.call('run_script', { code: 'scene.timeline(' + JSON.stringify(particleTimelineId) + ').editKeys(' + JSON.stringify(edit) + ')' })
      const changed = await editor.call('inspect_particle_simulation', { layerId: 'particle-force', timeMs: 1100, particleId: '1' })
      expect(changed.particles[0].velocity[0]).toBeCloseTo(2, 12)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(authored)
    } finally { await editor.close() }
  }, 15000)

  it('edits graph through native transactions and QuickJS, and inspects a 3D proxy with XYZ normals', async () => {
    const editor = fakeEditor('Particle graph acceptance')
    try {
      await editor.call('run_script', { code: `const emitter=scene.addEmitter('magicDust');emitter.particles.simulation('plane2d').seed(17).editGraph({kind:'parameters',nodeId:'emit',patch:{rate:5}});` })
      const layer = editor.host.editor.getScene().layers[0]
      expect(layer.particleEmitter?.simulation?.instance.seed).toBe(17)
      const before = editor.host.editor.getScene()
      await editor.call('edit_particle_graph', { layerId: layer.id, edit: { kind: 'move', positions: { emit: { x: 100, y: 20 } } } })
      expect(editor.host.editor.getScene().layers[0].particleEmitter?.simulation?.asset.positions.emit.x).toBe(100)
      await editor.call('undo'); expect(editor.host.editor.getScene()).toEqual(before)
      const three = particle3DFixture(); editor.replaceDocument(three)
      const exact = await editor.call('inspect_particle_simulation', { layerId: 'emitter', timeMs: 700, particleId: '1' })
      expect(exact.hits[0].normal).toEqual([-1, 0, 0]); expect(exact.hits[0].targetObjectId).toBe('model')
    } finally { await editor.close() }
  })
})
