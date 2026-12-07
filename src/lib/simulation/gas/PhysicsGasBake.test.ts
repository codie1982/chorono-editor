import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { makeAddPhysicsGasCmd, makeApplyPhysicsGasBakeCmd, makeClearPhysicsGasBakeCmd, makeUpdatePhysicsGasCmd } from '@/lib/editor/physics/gasCommands'
import { acquirePortableScene } from '@/lib/export/portable'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { VisualMediaSession } from '@/lib/render/media/VisualMediaSession'
import { webPlaybackRequirements } from '@/lib/player/PlaybackCompatibility'
import type { ChronoScene } from '@/lib/types'
import { flameOpticalAlpha, smokeOpticalAlpha } from './GasOptics'
import { GasPlaybackClip } from './GasPlaybackClip'
import { compilePhysicsGasBake, createPhysicsGasBakeAsset, isPhysicsGasBakeCurrent, preparePhysicsGasBake } from './PhysicsGasBake'

/** Four by four aligned cells, one 1m² emitter and zero heat/velocity.
 * At 200 ms with concentration rate 2 kg/m³/s, its cell contains .4 kg/m³. */
function sourceProject(): ChronoScene {
  const scene: ChronoScene = { ...emptyScene(), timelines: [
    { id: 'time', durationMs: 400, tracks: [], loop: false, autoplay: false, layerIds: [] },
  ], physics: { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'room', bodies: [],
    settings: { timelineId: 'time', startTimeMs: 200, durationMs: 200, stepHz: 120, sampleFps: 30,
      pixelsPerMeter: 20, gravityX: 0, gravityY: 0 } } } }
  const added = makeAddPhysicsGasCmd('smoke').execute(scene)
  const gas = added.physics!.world!.gases![0]
  return makeUpdatePhysicsGasCmd({ ...gas, domainPx: { x: 10, y: 20, width: 80, height: 80 },
    emitterPx: { x: 30, y: 60, width: 20, height: 20 }, cellSizePx: 20, smokePerSecond: 2, heatPerSecond: 0,
    emitterVelocityX: 0, emitterVelocityY: 0, smokeDecay: 0, cooling: 0, thermalLift: 0, smokeWeight: 0,
    ambientK: 300, openTop: false }).execute(added)
}

it('verifies an independent uniform optical slab through the shared Beer–Lambert profile', () => {
  expect(smokeOpticalAlpha(2, 3, .25)).toBeCloseTo(.7768698398515702, 14)
  expect(smokeOpticalAlpha(0, 3, 12)).toBe(0)
  expect(smokeOpticalAlpha(2, 3, .5)).toBeCloseTo(1 - Math.exp(-3), 14)
  expect(flameOpticalAlpha(2, .5, 3, .25, .8))
    .toBeCloseTo(1 - Math.exp(-1.6 * (1 - Math.exp(-.375)) / 1.5), 14)
  expect(flameOpticalAlpha(2, 0, 3, .25, .8)).toBeCloseTo(1 - Math.exp(-.4), 14)
})

it('accepts a version 2 flame through existing gas history while optical edits preserve the field identity', async () => {
  const smoke = sourceProject(), previous = smoke.physics!.world!.gases![0]
  const flame = makeUpdatePhysicsGasCmd({ ...previous, smokePerSecond: 0,
    combustion: { fuelPerSecond: .5, ignitionK: 300, burnRate: 4, heatReleaseK: 400, smokeYield: .25 } }).execute(smoke)
  const recipe = compilePhysicsGasBake(flame, 'smoke')
  expect(recipe.solverVersion).toBe(2)
  expect(recipe.source.revision).not.toBe(compilePhysicsGasBake(smoke, 'smoke').source.revision)
  const preview = await preparePhysicsGasBake(recipe, { signal: new AbortController().signal, reportProgress() {} })
  const asset = createPhysicsGasBakeAsset(preview, { assetId: 'flame-frame', name: 'Flame' })
  try {
    const clip = preview.withEncodedBytes(bytes => {
      expect(new TextDecoder().decode(bytes.slice(0, 8))).toBe('CHGS2D02')
      return GasPlaybackClip.decode(bytes)
    })
    const dt = 1 / 120, retention = Math.exp(-4 * dt)
    const fuelAt = (steps: number) => .5 * dt * retention * (1 - retention ** steps) / (1 - retention)
    const burned = .1 - fuelAt(24)
    const lastBurn = fuelAt(23) + .5 * dt - fuelAt(24)
    expect(clip.frameAt(200).fuel?.[9]).toBeCloseTo(fuelAt(24), 6)
    expect(clip.frameAt(200).emission?.[9]).toBeCloseTo(lastBurn / dt, 6)
    expect(clip.frameAt(200).temperature[9]).toBeCloseTo(300 + 400 * burned, 4)
    expect(clip.frameAt(200).smoke[9]).toBeCloseTo(.25 * 1.2 * burned, 6)
    expect(clip.diagnostics.burnedFuelKgPerMeter).toBeCloseTo(1.2 * burned, 12)
    const applied = makeApplyPhysicsGasBakeCmd(recipe, asset.asset).execute(flame)
    expect(applied.layers[0].gasPlayback?.solverVersion).toBe(2)
    expect(webPlaybackRequirements(applied).features).toContain('flame-playback-2d-v2')
    const tinted = { ...applied, layers: applied.layers.map(layer => ({ ...layer,
      gasLook: { schemaVersion: 1 as const, depthM: 2, extinctionM2Kg: 3, flame: { color: '#ff8000', gain: .5 } },
    })) }
    expect(isPhysicsGasBakeCurrent(tinted, recipe)).toBe(true)
    expect(tinted.layers[0].gasPlayback).toBe(applied.layers[0].gasPlayback)
  } finally {
    asset.release()
    preview.release()
  }
})

it('publishes smoke fields through portable and borrowed media without re-solving, preserving exact asset Undo', async () => {
  const source = sourceProject()
  expect(source.timelines[0].layerIds).toEqual(['smoke-output'])
  const recipe = compilePhysicsGasBake(source, 'smoke')
  expect(recipe.input.domain).toEqual({ x: .5, y: 1, width: 4, height: 4 })
  const preview = await preparePhysicsGasBake(recipe, { signal: new AbortController().signal, reportProgress() {} })
  const output = createPhysicsGasBakeAsset(preview, { assetId: 'smoke-frame', name: 'Room' })
  const media = new VisualMediaSession()
  try {
    expect(preview.clip.frameAt(200).smoke[9]).toBeCloseTo(.4, 6)
    expect(preview.clip.diagnostics.injectedSmokeKgPerMeter).toBeCloseTo(.4, 12)
    const changed = makeUpdatePhysicsGasCmd({ ...recipe.gas, smokePerSecond: 1 }).execute(source)
    const apply = makeApplyPhysicsGasBakeCmd(recipe, output.asset)
    expect(isPhysicsGasBakeCurrent(changed, recipe)).toBe(false)
    expect(() => apply.execute(changed)).toThrow(/source changed/)
    const look = { schemaVersion: 1 as const, depthM: .7, extinctionM2Kg: 5 }
    const styled = { ...source, layers: source.layers.map(layer => ({ ...layer, gasLook: look })) }
    const applied = apply.execute(styled)
    const lease = await acquirePortableScene(applied)
    try {
      const opened = parseSceneJson(JSON.stringify(lease.value), true)
      expect(opened.layers[0].gasLook).toEqual(look)
      expect(opened.layers[0].gasPlayback?.startTimeMs).toBe(200)
      expect(opened.assets[0].type).toBe('gasPlayback')
      expect(opened.assets[0].url.startsWith('data:application/x-chorono-gas-playback;base64,')).toBe(true)
      media.start()
      media.setDemand([{ key: 'smoke-frame', asset: opened.assets[0], required: true }])
      await media.ready()
      const map = media.elements()
      const clip = map.gasPlaybackForAsset?.('smoke-frame')
      expect(clip?.frameAt(200).smoke).toEqual(preview.clip.frameAt(200).smoke)
      expect(clip?.frameAt(0).temperature.every(value => value === 300)).toBe(true)
      media.setDemand([])
      expect(map.gasPlaybackForAsset?.('smoke-frame')).toBeUndefined()
    } finally { lease.release() }
    const clear = makeClearPhysicsGasBakeCmd('smoke')
    const cleared = clear.execute(applied)
    expect(cleared.assets).toEqual([])
    expect(cleared.layers[0].gasPlayback).toBeUndefined()
    expect(clear.undo(cleared)).toBe(applied)
    expect(apply.undo(applied)).toBe(styled)
  } finally {
    media.stop()
    output.release()
    preview.release()
  }
})
