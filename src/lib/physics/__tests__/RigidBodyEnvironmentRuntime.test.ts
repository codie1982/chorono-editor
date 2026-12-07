import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import type { ChronoScene } from '@/lib/types'
import { MatterPhysicsBackend } from '../MatterPhysicsBackend'
import { PhysicsBakeRecipeFactory } from '../PhysicsBakeRecipeFactory'

it('applies SI Wind within its helper radius and linked Gravity in place of baseline gravity', () => {
  const a = { ...newRectLayer(), id: 'a', size: { width: 20, height: 20 },
    transform: { x: 0, y: 0, rotationDeg: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 } }
  const b = { ...a, id: 'b', transform: { ...a.transform, x: 200 } }
  const base = emptyScene()
  const scene: ChronoScene = {
    ...base, layers: [a, b],
    timelines: [{ id: 'main', durationMs: 1000, loop: false, autoplay: false, tracks: [] }],
    editorGuides: { version: 1, guides: [], helpers: [
      { id: 'gravity', kind: 'gravity', points: [{ x: 0, y: 0 }, { x: 0, y: 100 }], physics: { magnitude: 4 } },
      { id: 'wind', kind: 'wind', points: [{ x: 10, y: 10 }, { x: 100, y: 10 }], physics: { magnitude: 1, radiusPx: 50 } },
    ] },
  }
  const recipe = new PhysicsBakeRecipeFactory().compileRigid(scene, {
    timelineId: 'main', durationMs: 1000, stepHz: 60, sampleFps: 30, pixelsPerMeter: 100,
    bodies: [{ layerId: 'a', motionType: 'dynamic' }, { layerId: 'b', motionType: 'dynamic' }],
    environmentHelperIds: ['gravity', 'wind'],
  })
  const backend = new MatterPhysicsBackend()
  backend.initialize(recipe)
  try {
    backend.step(1000 / 60)
    // A first Verlet step from rest moves a × Δt². Composition is 100px/m.
    expect(backend.readPose('rigid:a').centerX).toBeCloseTo(10 + 100 / 3600, 10)
    expect(backend.readPose('rigid:b').centerX).toBe(210)
    for (const id of ['rigid:a', 'rigid:b'])
      expect(backend.readPose(id).centerY).toBeCloseTo(10 + 400 / 3600, 10)
  } finally { backend.dispose() }
})
