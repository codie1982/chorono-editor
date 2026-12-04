import { describe, expect, it, vi } from 'vitest'
import { RigidBodyBakeAdapter } from '@/lib/bake/adapters/RigidBodyBakeAdapter'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { makeApplyRigidBodyBakeCmd, makeReplaceRigidBodyBakeCmd } from '@/lib/editor/commands-rigid-body-bake'
import { evaluateNumericTrack } from '@/lib/evaluator'
import { exportToRuntime } from '@/lib/export/runtimeExport'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { FractureBondOverlayResolver } from '@/lib/fracture/FractureBondOverlayResolver'
import { prepareFractureGeometry } from '@/lib/fracture/FractureGeometryAuthoring'
import { FractureOverlayGeometryResolver } from '@/lib/fracture/FractureOverlayGeometryResolver'
import { ChronoPlayer } from '@/lib/player/ChronoPlayer'
import { ResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '@/lib/types'
import type { PhysicsWorldBody } from '@/lib/types/physics'
import {
  appliedFractureBakeInput, compileAppliedFractureBake, isAppliedFractureBakeCurrent, type AppliedFractureBakeInput,
} from '../AppliedFractureBakeCompiler'
import { RigidBakeOwnershipInspector } from '../RigidBakeOwnership'
import { clearRigidBakeOwnedContent } from '../RigidBakeSceneMutation'

const material = { densityKgPerSquareMeter: 1, friction: 0, restitution: 0, airFriction: 0 }

/** The plate covers 160×80 composition pixels in a 90° rotated, 2× group.
 * Left and right centres are (210, 80) and (210, 160). A 40px blast centred
 * at (210,110) only affects the first, with J = 32(1−30/40)² = 2 N·s. */
function appliedFixture() {
  const plate = { ...newRectLayer(), id: 'plate', size: { width: 80, height: 40 },
    style: { fill: { type: 'solid' as const, color: '#2972de' }, cornerRadius: 0 },
    transform: { x: 250, y: 40, anchorX: 0, anchorY: 0, scaleX: 2, scaleY: 2, rotationDeg: 90 } }
  const base = emptyScene()
  const body: PhysicsWorldBody = { layerId: plate.id, motionType: 'dynamic', collider: 'rectangle', material, massKg: 2,
    initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0 }
  const artwork: ChronoScene = { ...base, layers: [plate], timelines: [
    { id: 'main', durationMs: 1000, tracks: [], layerIds: [], autoplay: false, loop: false },
  ], physics: { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'world', bodies: [body],
    settings: { timelineId: 'main', startTimeMs: 0, durationMs: 1000, stepHz: 120, sampleFps: 30,
      pixelsPerMeter: 100, gravityX: 0, gravityY: 0 } } } }
  const settings = { sourceLayerId: plate.id, seed: 13, fragmentCount: 2,
    pattern: { schemaVersion: 1 as const, kind: 'grid' as const, rows: 1, columns: 2, angleDeg: 0 } }
  const prepared = prepareFractureGeometry(artwork, settings)
  const { generation } = prepared
  const applied = makeApplyFractureGeometryCmd(prepared, settings).execute(artwork)
  const input: AppliedFractureBakeInput = { generationId: generation.generationId, waitForTrigger: true, trigger: { kind: 'time', timeMs: 225 },
    radialImpulse: { centerWorldPx: { x: 210, y: 110 }, radiusPx: 40, impulseNewtonSeconds: 32, falloff: 2 } }
  return { applied, input, generation }
}

/** Use the actual Matter adapter, with an editor-sized preview reservation. */
function preparePreview(recipe: ReturnType<typeof compileAppliedFractureBake>) {
  return new RigidBodyBakeAdapter({ allocator: new ResourceBudget({ maxBytes: 8 * 1024 ** 2 }) })
    .prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
}

describe('Bake applied fracture geometry', () => {
  it('owns local poses only, exact fixed-tick keys and the expected external impulse', async () => {
    const { applied, input, generation } = appliedFixture()
    const recipe = compileAppliedFractureBake(applied, input)
    expect(compileAppliedFractureBake(applied, appliedFractureBakeInput(recipe))).toEqual(recipe)
    expect(recipe.fractureEvents?.[0].tick).toBe(27)
    const preview = await preparePreview(recipe)
    try {
      expect(preview.report.sampleCount).toBe(31)
      expect(preview.clip.sampleCount).toBe(32)
      expect(preview.clip.sampleTimesMs().some(timeMs => Math.abs(timeMs - 225) < 1e-9)).toBe(true)
      const xTrack = (id: string) => preview.tracks.find(track => track.target === `layers.${id}.transform.x`)!
      const [left, right] = [...generation.fragments].sort((a, b) => a.centroidPx.x - b.centroidPx.x)
      expect(preview.tracks).toHaveLength(6)
      const keys = xTrack(left.id).keyframes
      const eventIndex = keys.findIndex(key => Math.abs(key.timeMs - 225) < 1e-9)
      expect(eventIndex).toBeGreaterThan(0)
      expect(keys[eventIndex - 1].easing).toEqual({ type: 'hold' })
      expect(evaluateNumericTrack(xTrack(left.id), 200)).toBeCloseTo(0, 8)
      // J=32(1−30/40)²=2 N·s, 1 kg → −200 composition px/s at 100 ppm.
      // Group scale 2 turns the 100 ms motion into −10 local x pixels.
      expect(evaluateNumericTrack(xTrack(left.id), 325)).toBeCloseTo(-10, 5)
      expect(evaluateNumericTrack(xTrack(right.id), 325)).toBeCloseTo(0, 7)

      const command = makeApplyRigidBodyBakeCmd({ recipe: preview.recipe, tracks: preview.tracks,
        sampleCount: preview.report.sampleCount, recordId: 'installed' })
      const baked = command.execute(applied)
      expect(baked.layers).toBe(applied.layers)
      expect(baked.physics?.fractureGenerations).toBe(applied.physics?.fractureGenerations)
      expect(baked.timelines[0].layerIds).toEqual(generation.fragments.map(fragment => fragment.id))
      expect(new RigidBakeOwnershipInspector().inspect(baked, 'installed')).toMatchObject({
        canSafelyMutate: true, sourceState: 'current', generation,
      })
      const supported = new FractureOverlayGeometryResolver()
      expect(supported.resolve(baked, 'installed', 0)).toMatchObject({ phase: 'source', appliedGeometry: true })
      expect(supported.resolve(baked, 'installed', 225)).toMatchObject({ atEvent: true, eventTick: 27 })
      expect(parseSceneJson(JSON.stringify(baked), true)).toEqual(baked)
      const runtime = exportToRuntime(baked)
      const runtimePlayer = new ChronoPlayer(runtime, null, { loop: false })
      const appliedPlayer = new ChronoPlayer(baked, null, { loop: false })
      const solver = vi.spyOn(RigidBodyBakeAdapter.prototype, 'prepare')
      try {
        for (const time of [400, 0, 225, 900, 80]) {
          const playerValues = runtimePlayer.tick(time).overrides
          const sourceValues = appliedPlayer.tick(time).overrides
          expect(Array.from(playerValues.keys())).toEqual(Array.from(sourceValues.keys()))
          for (const [key, value] of Array.from(sourceValues.entries())) {
            if (typeof value === 'number') expect(playerValues.get(key)).toBeCloseTo(value, 10)
            else expect(playerValues.get(key)).toEqual(value)
          }
        }
        expect(solver).not.toHaveBeenCalled()
      } finally { solver.mockRestore() }
      expect(command.undo(baked)).toEqual(applied)
      expect(clearRigidBakeOwnedContent(baked, 'installed')).toEqual(applied)
      const replace = makeReplaceRigidBodyBakeCmd({ existingRecordId: 'installed', recipe: preview.recipe,
        tracks: preview.tracks, sampleCount: preview.report.sampleCount })
      const updated = replace.execute(baked)
      expect(updated).toEqual(baked)
      expect(replace.undo(updated)).toBe(baked)
    } finally { preview.release() }
  })

  it('keeps a missed moving-body impact intact and reports a stale source after a scene edit', async () => {
    const { applied, input, generation } = appliedFixture()
    const obstacle = { ...newRectLayer(), id: 'striker', size: { width: 20, height: 20 },
      transform: { ...applied.layers[0].transform, x: 40, y: 100, rotationDeg: 0, scaleX: 1, scaleY: 1 } }
    const striker: PhysicsWorldBody = { layerId: obstacle.id, motionType: 'dynamic', collider: 'rectangle', material,
      initialVelocityPxPerSecond: { x: 240, y: 0 }, initialAngularVelocityDegPerSecond: 0 }
    const world = applied.physics!.world!
    const scene = { ...applied, layers: [...applied.layers, obstacle],
      physics: { ...applied.physics!, world: { ...world, bodies: [...world.bodies, striker] } } }
    const recipe = compileAppliedFractureBake(scene, { ...input, radialImpulse: undefined,
      trigger: { kind: 'impact', colliderLayerIds: [striker.layerId], minimumRelativeNormalSpeedPxPerSecond: 10_000 }, bonds: {} })
    const preview = await preparePreview(recipe)
    try {
      expect(preview.recipe.fractureEvents?.[0]).toMatchObject({ outcome: 'not-triggered', tick: 0, timeMs: 0 })
      const command = makeApplyRigidBodyBakeCmd({ recipe: preview.recipe, tracks: preview.tracks,
        sampleCount: preview.report.sampleCount, recordId: 'miss' })
      const baked = command.execute(scene)
      const inspect = new FractureOverlayGeometryResolver()
      expect(inspect.resolve(baked, 'miss', 750)).toMatchObject({ phase: 'source', missedImpact: true, atEvent: false })
      const bond = new FractureBondOverlayResolver().resolve(baked, 'miss', 750)?.bonds[0]
      expect(bond?.state).toBe('intact')
      expect(bond?.midpoint).toEqual({ x: 210, y: 120 })
      expect(parseSceneJson(JSON.stringify(baked), true).physics?.rigidBakes[0].recipe.fractureEvents?.[0].outcome).toBe('not-triggered')
      const groupId = generation.generationId + '-group'
      const moved = { ...scene, layers: scene.layers.map(layer => layer.id === groupId
        ? { ...layer, transform: { ...layer.transform, x: layer.transform.x + 1 } } : layer) }
      expect(isAppliedFractureBakeCurrent(moved, preview.recipe)).toBe(false)
      expect(() => command.execute(moved)).toThrow(/source changed/)
    } finally { preview.release() }
  })

  it('simulates a complete child generation with no collider for its hidden ancestor', () => {
    const { applied, input, generation } = appliedFixture()
    const parent = generation.fragments[0]
    const childSettings = { sourceLayerId: parent.id, seed: 21, fragmentCount: 2,
      pattern: { schemaVersion: 1 as const, kind: 'grid' as const, rows: 2, columns: 1, angleDeg: 0 } }
    const prepared = prepareFractureGeometry(applied, childSettings)
    const subdivided = makeApplyFractureGeometryCmd(prepared, childSettings).execute(applied)
    expect(() => compileAppliedFractureBake(subdivided, input)).toThrow(/complete fragment group/)
    const recipe = compileAppliedFractureBake(subdivided, { ...input, generationId: prepared.generation.generationId })
    expect(recipe.bodies.map(body => body.layerId)).toEqual([parent.id, ...prepared.generation.fragments.map(part => part.id)])
    expect(recipe.appliedFracture?.groupAngleDeg).toBe(90)
    expect(isAppliedFractureBakeCurrent(subdivided, recipe)).toBe(true)
  })
})
