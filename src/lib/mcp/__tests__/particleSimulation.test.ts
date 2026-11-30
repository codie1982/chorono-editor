import { assetSourcePool } from '@/lib/asset/sources'
import { describe, expect, it } from 'vitest'
import { fakeEditor } from './support/fakeEditor'
import { particle2DFixture } from '@/lib/particles/__tests__/particle2DFixture'
import { particle3DFixture } from '@/lib/particles/__tests__/particle3DFixture'

/** Real broker → source authorization → editor dispatch → document-owned runtime/Bake, using the same tools advertised to MCP clients. */
describe('phase-one particle MCP workflows', () => {
  it('reads exact off-page ID/hit, records all ticks, prepares and explicitly applies/undoes playback', async () => {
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
      await editor.call('control_particle_capture', { layerId: 'emitter', operation: 'start', startTick: 0, endTick: 5, maxBytes: 16 * 1024 ** 2, maxEvents: 10000 })
      const exact = await editor.call('inspect_particle_simulation', { layerId: 'emitter', timeMs: 500, particleId: '501' })
      expect(exact.particles[0].position[0]).toBeCloseTo(.849, 7)
      expect(exact.hits[0]).toMatchObject({ targetObjectId: 'wall', normal: [-1, 0] })
      expect(exact.hits[0].timeSeconds).toBeCloseTo(.45, 7)
      const captured = await editor.call('inspect_particle_simulation', { layerId: 'emitter', recordedTick: 5, particleId: '501' })
      expect(captured.snapshotId).toBe(exact.snapshotId)
      const exported = await editor.call('export_particle_capture', { layerId: 'emitter', format: 'json' })
      expect(JSON.parse(Buffer.from(exported.data, 'base64').toString()).frames).toHaveLength(6)
      const before = editor.host.editor.getScene(), history = editor.historyLength()
      await expect(editor.rawCall('prepare_particle_bake', { layerId: 'emitter', firstTick: 0, lastTick: 5 })).rejects.toMatchObject({ code: 'EXPECTED_REVISION_REQUIRED' })
      await editor.call('prepare_particle_bake', { layerId: 'emitter', firstTick: 0, lastTick: 5, maxBytes: 4 * 1024 ** 2 })
      let job
      for (let i = 0; i < 100; i++) {
        job = (await editor.call('get_particle_bake')).bakeJob
        if (!['queued', 'running'].includes(job.status)) break
        await new Promise(resolve => setTimeout(resolve, 5))
      }
      expect(job.status, job.error).toBe('preview-ready')
      expect(editor.host.editor.getScene()).toBe(before)
      expect(editor.historyLength()).toBe(history)
      const preview = await editor.call('get_particle_bake', { tick: 5 })
      expect(preview.bakeJob.frame.particles[500].particleId).toBe('501')
      await editor.call('commit_particle_bake')
      expect(editor.host.editor.getScene().layers[1].particleEmitter?.playback?.enabled).toBe(true)
      expect(editor.historyLength()).toBe(history + 1)
      const playback = await editor.call('inspect_particle_simulation', { layerId: 'emitter', timeMs: 500, particleId: '501' })
      expect(playback.runtime.playback).toBe(true)
      expect(playback.particles[0].position[0]).toBeCloseTo(.849, 7)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(before)
    } finally { await editor.close(); pins.forEach(pin => pin.release()) }
  })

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
