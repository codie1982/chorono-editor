import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS } from '@/components/physics/PhysicsViewportOverlayState'
import { requestFromRecord, type PhysicsBakeController } from '@/components/physics/usePhysicsBakeController'
import { emptyScene, newRectLayer, newTimeline } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { prepareFractureGeometry, type FractureGeometrySettings } from '@/lib/fracture/FractureGeometryAuthoring'
import { compileAppliedFractureBake, type AppliedFractureBakeInput } from '@/lib/physics/AppliedFractureBakeCompiler'
import { createRigidBodyAuthoring } from '@/lib/physics/PhysicsBakeRecipeFactory'
import type { ChronoScene } from '@/lib/types'
import { AppliedFractureFields } from './AppliedFractureFields'
import { AppliedFracturePhysics } from './AppliedFracturePhysics'

/** A real geometry-only group plus explicit world members for the form. */
function fixture() {
  const plate = { ...newRectLayer(), id: 'plate', name: 'Plate' }
  const ball = { ...newRectLayer(), id: 'ball', name: 'Moving body' }
  const floor = { ...newRectLayer(), id: 'floor', name: 'Floor' }
  const base = { ...emptyScene(), layers: [plate, ball, floor], timelines: [{ ...newTimeline(), id: 'main', durationMs: 1200 }] }
  const settings: FractureGeometrySettings = {
    sourceLayerId: plate.id, fragmentCount: 2, seed: 0,
    pattern: { kind: 'grid', schemaVersion: 1, angleDeg: 0, columns: 2, rows: 1 },
  }
  const preview = prepareFractureGeometry(base, settings)
  const applied = makeApplyFractureGeometryCmd(preview, settings).execute(base)
  const scene: ChronoScene = { ...applied, physics: { ...applied.physics!, world: {
    schemaVersion: 1, id: 'world', settings: { timelineId: base.timelines[0].id, startTimeMs: 0, durationMs: 1200,
      stepHz: 120, sampleFps: 30, pixelsPerMeter: 100, gravityX: 0, gravityY: 0 },
    bodies: [createRigidBodyAuthoring({ layerId: ball.id, motionType: 'dynamic' }, 'rectangle'),
      createRigidBodyAuthoring({ layerId: floor.id, motionType: 'static' }, 'rectangle')],
  } } }
  return { scene, generation: preview.generation }
}

/** Reuse the shared control surface without starting a solver in the form test. */
function controls(): PhysicsBakeController {
  return {
    snapshot: null, descriptor: null, start: vi.fn(), startRebake: vi.fn(), cancel: vi.fn(),
    discard: vi.fn(), checkSource: () => true, inspectBake: vi.fn(), clearBake: vi.fn(), commit: vi.fn(async () => {}),
  }
}

const viewportProps = {
  viewportOverlay: DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS,
  onViewportOverlayChange: () => {},
  onOpenPhysics: () => {},
}

it('selects the applied group from a fragment and submits fixed-step Time or explicit Impact inputs', () => {
  const { scene, generation } = fixture()
  const controller = controls()
  let view!: ReactTestRenderer
  act(() => { view = create(<AppliedFracturePhysics scene={scene} selectedLayerId={generation.fragments[0].id}
    canEdit controller={controller} {...viewportProps} />) })
  try {
    const find = (label: string) => view.root.findAll(node => node.props['aria-label'] === label).at(-1)!
    const preview = () => act(() => view.root.findAllByType('button').find(node => node.children.includes('Physics Preview'))!.props.onClick())
    expect(find('Applied fracture').props.value).toBe(generation.generationId)
    act(() => view.root.findByType(AppliedFractureFields).props.onChange({ timeMs: 14 }))
    preview()
    expect(controller.start).toHaveBeenLastCalledWith({ mode: 'applied-fracture', input: {
      generationId: generation.generationId, trigger: { kind: 'time', timeMs: 1000 / 60 }, waitForTrigger: true,
    } })

    act(() => find('Fracture trigger').props.onChange({ target: { value: 'impact' } }))
    expect(view.root.findAll(node => node.props['aria-label'] === 'Impact collider: Floor')).toHaveLength(0)
    act(() => find('Impact collider: Moving body').props.onChange({ target: { checked: true } }))
    act(() => find('Explosion').props.onChange({ target: { checked: true } }))
    act(() => find('Bonds').props.onChange({ target: { checked: true } }))
    preview()
    expect(controller.start).toHaveBeenLastCalledWith({ mode: 'applied-fracture', input: expect.objectContaining({
      generationId: generation.generationId, waitForTrigger: true,
      trigger: { kind: 'impact', colliderLayerIds: ['ball'], minimumRelativeNormalSpeedPxPerSecond: 120 },
      radialImpulse: expect.objectContaining({ impulseNewtonSeconds: 1 }),
      bonds: { defaults: expect.objectContaining({ impulseStrength: 40 }) },
    }) })
  } finally { act(() => view.unmount()) }
})

it('restores a portable applied profile for Re-bake and the same pending draft after remount', () => {
  const { scene, generation } = fixture()
  const input: AppliedFractureBakeInput = { generationId: generation.generationId,
    trigger: { kind: 'impact', colliderLayerIds: ['ball'], minimumRelativeNormalSpeedPxPerSecond: 240 },
    waitForTrigger: true, radialImpulse: { centerWorldPx: { x: 30, y: 40 }, radiusPx: 120, impulseNewtonSeconds: 5, falloff: 2 } }
  const recipe = compileAppliedFractureBake(scene, input)
  const request = requestFromRecord({ schemaVersion: 1, id: 'saved-bake', recipe, sampleCount: 37, tracks: [] })
  expect(request).toEqual({ mode: 'applied-fracture', replaceRecordId: 'saved-bake', input })
  if (request.mode !== 'applied-fracture') throw new Error('Expected applied fracture request')
  const controller: PhysicsBakeController = {
    ...controls(),
    descriptor: { mode: 'applied-fracture', sourceLayerId: recipe.appliedFracture!.groupLayerId,
      timelineId: recipe.timelineId, startTimeMs: recipe.startTimeMs, durationMs: recipe.durationMs,
      appliedFractureRequest: { request, documentSignal: new AbortController().signal } },
  }
  const html = renderToStaticMarkup(<AppliedFracturePhysics scene={scene} selectedLayerId={null}
    canEdit controller={controller} {...viewportProps} />)
  expect(html).toContain('aria-label="Impact collider: Moving body"')
  expect(html).toContain('aria-label="Minimum impact speed (px/s)"')
  expect(html).toContain('aria-label="Impulse (N·s)"')
  expect(html).toContain('value="240"')
  expect(html).not.toContain('aria-label="Trigger time (ms)"')
})
