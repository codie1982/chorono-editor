import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { usePhysicsClothBake } from '@/components/physics/cloth/usePhysicsClothBake'
import { usePhysicsFluidBake } from '@/components/physics/fluid/usePhysicsFluidBake'
import { usePhysicsGasBake } from '@/components/physics/gas/usePhysicsGasBake'
import { usePhysicsRopeBake } from '@/components/physics/rope/usePhysicsRopeBake'
import { emptyScene, newTimeline } from '@/lib/defaults'
import { physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { compilePhysicsFluidBake } from '@/lib/simulation/fluid/PhysicsFluidBake'
import { compilePhysicsGasBake } from '@/lib/simulation/gas/PhysicsGasBake'
import { DEFAULT_FLAME_COMBUSTION } from '@/lib/simulation/gas/PhysicsGasAuthoring'
import type { ChronoScene } from '@/lib/types'
import type { SimulationFamily } from '@/lib/editor/physics/SimulationFamilyActions'
import { runSafeScript } from '../sandbox'
import { fakeEditor } from './support/fakeEditor'

const familyIds = { rope: 'test-rope', cloth: 'test-cloth', liquid: 'test-liquid', smoke: 'test-smoke' }
const createWorld = { kind: 'create', timelineId: 'main' }
const additions = [
  { family: 'rope', kind: 'add', id: familyIds.rope, startPx: { x: 40, y: 40 }, endPx: { x: 160, y: 40 } },
  { family: 'rope', kind: 'update', id: familyIds.rope, settings: { segments: 8, startPin: { kind: 'fixed' }, endPin: { kind: 'fixed' } } },
  { family: 'cloth', kind: 'add', id: familyIds.cloth, layerId: 'test-fabric' },
  { family: 'cloth', kind: 'pins', id: familyIds.cloth, preset: 'topCorners' },
  { family: 'liquid', kind: 'add', id: familyIds.liquid },
  { family: 'smoke', kind: 'add', id: familyIds.smoke },
]
const surface = { family: 'liquid', kind: 'surface', id: familyIds.liquid, settings: { enabled: true, radiusPx: 21 } }
const flame = { family: 'smoke', kind: 'combustion', id: familyIds.smoke, settings: DEFAULT_FLAME_COMBUSTION }
const look = { family: 'smoke', kind: 'look', id: familyIds.smoke, settings: { extinctionM2Kg: 2, flame: { gain: 2 } } }

function fixture(): ChronoScene {
  const scene = emptyScene()
  return { ...scene, composition: { ...scene.composition, width: 320, height: 240, durationMs: 300 },
    timelines: [{ ...newTimeline(), id: 'main', durationMs: 300 }],
    layers: [{ ...newStructuredGridMesh2DLayer(), id: 'test-fabric' }],
  }
}

it('uses the same native sources in MCP and QuickJS and separates Metaball/optics from physics revisions', async () => {
  const editor = fakeEditor()
  try {
    const base = fixture()
    editor.replaceDocument(base)
    await editor.call('edit_physics_world', { operation: createWorld })
    for (const operation of additions) await editor.call('edit_physics_simulation', { operation })
    const authored = editor.host.editor.getScene()
    const liquidRevision = compilePhysicsFluidBake(authored, familyIds.liquid).source.revision
    const smokeRevision = compilePhysicsGasBake(authored, familyIds.smoke).source.revision
    await editor.call('edit_physics_simulation', { operation: surface })
    await editor.call('edit_physics_simulation', { operation: look })
    expect(compilePhysicsFluidBake(editor.host.editor.getScene(), familyIds.liquid).source.revision).toBe(liquidRevision)
    expect(compilePhysicsGasBake(editor.host.editor.getScene(), familyIds.smoke).source.revision).toBe(smokeRevision)
    await editor.call('edit_physics_simulation', { operation: flame })
    const native = editor.host.editor.getScene()
    expect(compilePhysicsGasBake(native, familyIds.smoke)).toMatchObject({ solverVersion: 2 })
    expect(compilePhysicsGasBake(native, familyIds.smoke).source.revision).not.toBe(smokeRevision)
    const scripted = await runSafeScript([
      'scene.editPhysicsWorld(' + JSON.stringify(createWorld) + ')',
      ...[...additions, surface, look, flame].map(operation => 'scene.editPhysicsSimulation(' + JSON.stringify(operation) + ')'),
    ].join('\n'), base)
    const { ropes, cloths, fluids, gases } = native.physics!.world!
    expect(scripted.scene.physics!.world).toMatchObject({ ropes, cloths, fluids, gases })
    expect(scripted.scene.layers.find(layer => layer.simulationOutput === 'liquid')!.fluidSurface).toMatchObject(surface.settings)
    expect(scripted.scene.layers.find(layer => layer.simulationOutput === 'gas')!.gasLook).toMatchObject(look.settings)
    await expect(editor.call('edit_physics_simulation', { operation: { ...surface, settings: { radiusPx: 0 } } })).rejects.toThrow(/Metaball/)
    expect(editor.host.editor.getScene()).toEqual(native)
  } finally { await editor.close() }
})

/** Attach the production workspace hook owners to the broker's in-memory editor. */
function mountFamilyOwners(editor: ReturnType<typeof fakeEditor>) {
  const workspace = { ...editor.host.editor, getCommittedScene: editor.host.editor.getScene }
  function Owners() {
    editor.host.simulationFamilyBake = {
      rope: usePhysicsRopeBake(workspace), cloth: usePhysicsClothBake(workspace),
      liquid: usePhysicsFluidBake(workspace), smoke: usePhysicsGasBake(workspace),
    }
    return null
  }
  let mounted: ReactTestRenderer
  act(() => { mounted = create(<Owners />) })
  return () => act(() => mounted.unmount())
}

it.each(['MCP', 'QuickJS'] as const)('prepares and applies all native family bakes through %s', async surface => {
  const editor = fakeEditor()
  let unmount: (() => void) | undefined
  try {
    editor.replaceDocument(fixture())
    await editor.call('edit_physics_world', { operation: createWorld })
    await editor.call('edit_physics_world', { operation: { kind: 'settings', settings: {
      ...physicsWorldSettings(editor.host.editor.getScene()), stepHz: 120, sampleFps: 30, durationMs: 200,
    } } })
    for (const operation of additions) await editor.call('edit_physics_simulation', { operation })
    unmount = mountFamilyOwners(editor)
    for (const family of ['rope', 'cloth', 'liquid', 'smoke'] as const satisfies readonly SimulationFamily[]) {
      const request = { family, id: familyIds[family] }
      const before = editor.host.editor.getScene()
      const started = surface === 'MCP'
        ? await editor.call('prepare_physics_simulation_bake', request)
        : await editor.call('run_script', { code: 'scene.preparePhysicsSimulationBake(' + JSON.stringify(request) + ')' })
      const { jobId } = started.bakeJob
      await expect.poll(async () => (await editor.call('get_bake_job', { jobId })).bakeJob.status).toBe('preview-ready')
      expect(editor.host.editor.getScene()).toEqual(before)
      const { preview } = await editor.call('preview_bake_job', { jobId, timeMs: 100 })
      if (family === 'rope') {
        expect(preview.vertexCount).toBe(18)
        expect(preview.startCenterPx[0]).toBeCloseTo(40, 4)
        expect(preview.startCenterPx[1]).toBeCloseTo(40, 4)
        expect(preview.endCenterPx[0]).toBeCloseTo(160, 4)
        expect(preview.endCenterPx[1]).toBeCloseTo(40, 4)
      }
      if (family === 'cloth') {
        expect(preview.vertexCount).toBe(4)
        expect(preview.firstPositionPx).toEqual(before.layers[0].mesh2d!.geometry.positions.slice(0, 2))
      }
      if (family === 'liquid') {
        const source = before.physics!.world!.fluids![0]
        const spacingM = source.spacingPx / physicsWorldSettings(before).pixelsPerMeter
        expect(preview.active).toBeGreaterThan(0)
        expect(preview.massKg).toBeCloseTo(preview.active * source.restDensityKgM2 * 16 * Math.PI * spacingM * spacingM / 51, 8)
      }
      if (family === 'smoke') expect(preview.maximumSmokeKgM3).toBeGreaterThan(0)
      await editor.call('commit_bake_job', { jobId })
      expect(editor.host.editor.getScene().assets.at(-1)?.type).toBe(
        family === 'liquid' ? 'fluidPlayback' : family === 'smoke' ? 'gasPlayback' : 'meshDeformation')
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(before)
      await editor.call('discard_bake_job', { jobId })
    }
    await editor.call('edit_physics_simulation', { operation: { ...flame, settings: { ...flame.settings, ignitionK: 310 } } })
    await editor.call('edit_physics_simulation', { operation: { family: 'smoke', kind: 'update', id: familyIds.smoke, settings: { heatPerSecond: 1000 } } })
    const request = { family: 'smoke', id: familyIds.smoke }
    let started
    if (surface === 'MCP') started = await editor.call('prepare_physics_simulation_bake', request)
    else {
      const pending = await editor.call('run_script', { dryRun: true,
        code: 'scene.preparePhysicsSimulationBake(' + JSON.stringify(request) + ')' })
      started = await editor.rawCall('apply_script_plan', { planId: pending.planId, expectedRevision: pending.revision, readToken: pending.readToken })
    }
    const { jobId } = started.bakeJob
    await expect.poll(async () => (await editor.call('get_bake_job', { jobId })).bakeJob.status).toBe('preview-ready')
    const { preview } = await editor.call('preview_bake_job', { jobId, timeMs: 200 })
    expect(preview.maximumEmission).toBeGreaterThan(0)
    await editor.call('commit_bake_job', { jobId })
    expect(editor.host.editor.getScene().layers.find(layer => layer.simulationOutput === 'gas')?.gasPlayback?.solverVersion).toBe(2)
    await editor.call('discard_bake_job', { jobId })
  } finally {
    unmount?.()
    await editor.close()
  }
}, 20000)
