import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import {
  makeAddPhysicsFluidCmd, makeApplyPhysicsFluidBakeCmd, makeClearPhysicsFluidBakeCmd, makeUpdatePhysicsFluidCmd,
} from '@/lib/editor/physics/fluidCommands'
import { acquirePortableScene } from '@/lib/export/portable'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { VisualMediaSession } from '@/lib/render/media/VisualMediaSession'
import type { ChronoScene } from '@/lib/types'
import { compilePhysicsFluidBake, createPhysicsFluidBakeAsset, isPhysicsFluidBakeCurrent, preparePhysicsFluidBake } from './PhysicsFluidBake'
import { defaultFluidSurfaceSettings } from './surface/FluidSurfaceSettings'

/** A 400 ms, 120 Hz recipe with three initial particles and two scheduled
 * births. Gravity is zero so all five masses can be reconciled exactly. */
function project(): ChronoScene {
  const scene: ChronoScene = { ...emptyScene(), timelines: [
    { id: 'time', durationMs: 1000, tracks: [], loop: false, autoplay: false, layerIds: [] },
  ], physics: { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'tanked', bodies: [],
    settings: { timelineId: 'time', startTimeMs: 200, durationMs: 400, stepHz: 120, sampleFps: 30,
      pixelsPerMeter: 100, gravityX: 0, gravityY: 0 } } } }
  const source = makeAddPhysicsFluidCmd('liquid').execute(scene)
  const fluid = source.physics!.world!.fluids![0]
  return makeUpdatePhysicsFluidCmd({ ...fluid, emitterPx: { ...fluid.emitterPx, rate: 5, initialCount: 3 } }).execute(source)
}

it('round trips a complete accepted generation through portable source and shared visual media ownership', async () => {
  const scene = project()
  expect(scene.timelines[0].layerIds).toEqual(['liquid-output'])
  const recipe = compilePhysicsFluidBake(scene, 'liquid')
  expect(recipe.input.emitter.rate).toBe(5)
  const preview = await preparePhysicsFluidBake(recipe, { signal: new AbortController().signal, reportProgress() {} })
  const publication = createPhysicsFluidBakeAsset(preview, { assetId: 'capture', name: 'Tank' })
  const media = new VisualMediaSession()
  try {
    const apply = makeApplyPhysicsFluidBakeCmd(recipe, publication.asset)
    const fluid = scene.physics!.world!.fluids![0]
    const changed = makeUpdatePhysicsFluidCmd({ ...fluid, iterations: fluid.iterations + 1 }).execute(scene)
    expect(isPhysicsFluidBakeCurrent(changed, recipe)).toBe(false)
    expect(() => apply.execute(changed)).toThrow(/source changed/)
    const surface = { ...defaultFluidSurfaceSettings(fluid.spacingPx), enabled: true, threshold: .2 }
    const styled = { ...scene, layers: scene.layers.map(layer => ({ ...layer, opacity: .4, fluidSurface: surface })) }
    expect(isPhysicsFluidBakeCurrent(styled, recipe)).toBe(true)
    const committed = apply.execute(styled)
    expect(apply.undo(committed)).toBe(styled)
    const held = await acquirePortableScene(committed)
    try {
      const reopened = parseSceneJson(JSON.stringify(held.value), true)
      expect(reopened.assets[0].url.startsWith('data:application/x-chorono-fluid-playback;base64,')).toBe(true)
      expect(reopened.layers[0].fluidPlayback?.startTimeMs).toBe(200)
      expect(reopened.layers[0].fluidSurface).toEqual(surface)
      media.start()
      media.setDemand([{ asset: reopened.assets[0], key: 'capture', required: true }])
      await media.ready()
      const snapshot = media.elements()
      const clip = snapshot.fluidPlaybackForAsset?.('capture')
      expect(clip?.statisticsAt(400)).toEqual({ emitted: 5, drained: 0, active: 5,
        massKg: 5 * preview.clip.massKg })
      expect(clip?.frameAt(0).ids).toEqual(Uint32Array.of(1, 2, 3))
      expect(clip?.frameAt(400).ids).toEqual(Uint32Array.of(1, 2, 3, 4, 5))
      media.setDemand([])
      expect(snapshot.fluidPlaybackForAsset?.('capture')).toBeUndefined()
    } finally { held.release() }
    const clear = makeClearPhysicsFluidBakeCmd('liquid')
    const cleared = clear.execute(committed)
    expect(cleared.assets).toEqual([])
    expect(cleared.layers[0].fluidPlayback).toBeUndefined()
    expect(clear.undo(cleared)).toBe(committed)
  } finally {
    media.stop()
    publication.release()
    preview.release()
  }
})
