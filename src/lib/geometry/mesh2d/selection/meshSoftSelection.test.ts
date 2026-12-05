import { describe, expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { makeTransformMeshGeometryCmd } from '@/lib/editor/modifiers/commands'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { StructuredGridMesh2DGenerator } from '../StructuredGridMesh2DGenerator'
import { defaultMeshSoftSelection, meshSoftInfluence, meshSoftWeights } from './meshSoftSelection'

describe('Mesh Soft Selection', () => {
  it('keeps curve endpoints exact while Pinch and Bubble change the interior', () => {
    const settings = { ...defaultMeshSoftSelection, enabled: true }
    expect(meshSoftInfluence(0, settings)).toBe(1)
    expect(meshSoftInfluence(.5, settings)).toBe(.5625)
    expect(meshSoftInfluence(1, settings)).toBe(0)
    expect(meshSoftInfluence(.5, { ...settings, pinch: 1 })).toBe(.31640625)
    expect(meshSoftInfluence(.5, { ...settings, bubble: .5 })).toBe(.8125)
  })

  it('weights a native viewport transform and restores the original scene on Undo', () => {
    const mesh2d = new StructuredGridMesh2DGenerator().generate({ width: 40, height: 20, columns: 4, rows: 1 })
    const layer = { ...newStructuredGridMesh2DLayer(), mesh2d }
    const scene = { ...emptyScene(), layers: [layer] }
    const weights = meshSoftWeights(mesh2d.geometry, ['grid:0:0'], {
      ...defaultMeshSoftSelection, enabled: true, falloff: 20,
    })!
    expect(Array.from(weights.entries())).toEqual([['grid:0:0', 1], ['grid:0:1', .5625]])
    const command = makeTransformMeshGeometryCmd(scene, layer.id, 'edit', {
      x: 0, y: -8, rotation: 0, scaleX: 1, scaleY: 1, pivotX: 0, pivotY: 0,
    }, Array.from(weights.keys()), weights)
    const edited = command.execute(scene)
    expect(edited.layers[0].mesh2d!.geometry.positions.slice(0, 6)).toEqual([0, -8, 10, -4.5, 20, 0])
    expect(command.undo(edited)).toEqual(scene)
  })
})
