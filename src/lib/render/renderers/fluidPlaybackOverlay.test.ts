import { expect, it, vi } from 'vitest'
import { emptyScene, newTimeline } from '@/lib/defaults'
import { makeAddPhysicsFluidCmd, makeUpdatePhysicsFluidCmd } from '@/lib/editor/physics/fluidCommands'
import { makeEditPhysicsWorldCmd } from '@/lib/editor/physics/worldCommands'
import type { RenderContext } from '../RenderContext'
import { particleRendererPlugin } from './ParticleRendererPlugin'

it('draws only selected editor Liquid guides in composition space, independent of output movement', () => {
  const scene = { ...emptyScene(), timelines: [{ ...newTimeline(), id: 'main' }] }
  const world = makeEditPhysicsWorldCmd({ kind: 'create', timelineId: 'main' }).execute(scene)
  const withLiquid = makeAddPhysicsFluidCmd('liquid-test').execute(world)
  const source = withLiquid.physics!.world!.fluids![0]
  const drain = { x: source.boundsPx.x + 20, y: source.boundsPx.y + 30, width: 4, height: 6 }
  const authored = makeUpdatePhysicsFluidCmd({ ...source, drainPx: drain }).execute(withLiquid)
  const original = authored.layers.find(item => item.id === source.layerId)!
  const layer = { ...original, transform: { ...original.transform, x: 73, y: 18, scaleX: 2, scaleY: 3 } }
  const canvas = { save: vi.fn(), restore: vi.fn(), transform: vi.fn(), setLineDash: vi.fn(), strokeRect: vi.fn(),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1 }) }
  const ctx = { scene: { ...authored, layers: [layer] }, sourceScene: authored, timeMs: 0,
    renderMode: 'editor', isSelected: () => true, canvas, overrides: new Map() } as unknown as RenderContext
  const draw = particleRendererPlugin.renderEditorOverlay!
  draw({ ...ctx, renderMode: 'preview' }, layer, {})
  draw({ ...ctx, isSelected: () => false }, layer, {})
  expect(canvas.strokeRect).not.toHaveBeenCalled()

  draw(ctx, layer, {})
  const inverse = canvas.transform.mock.calls[0]
  expect(inverse[0]).toBeCloseTo(.5)
  expect(inverse[3]).toBeCloseTo(1 / 3)
  expect(inverse[4]).toBeCloseTo(-36.5)
  expect(inverse[5]).toBeCloseTo(-6)
  expect(canvas.strokeRect.mock.calls).toEqual([source.boundsPx, source.emitterPx, drain]
    .map(item => [item.x, item.y, item.width, item.height]))
  expect(canvas.setLineDash.mock.calls).toEqual([[[]], [[6, 3]], [[2, 4]]])
  expect(canvas.save).toHaveBeenCalledOnce()
  expect(canvas.restore).toHaveBeenCalledOnce()
})
