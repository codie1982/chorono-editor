import { describe, expect, it } from 'vitest'
import { newStructuredGridMesh2DLayer } from '../../../registry/definitions/mesh2d/Mesh2DDefinition'
import { Matrix2D } from '../../Matrix2D'
import { MeshComponentSelection } from './MeshComponentSelection'
import { StructuredGridMesh2DGenerator } from '../StructuredGridMesh2DGenerator'
import { SplineBoundaryMesh2DGenerator } from '../SplineBoundaryMesh2DGenerator'
import { createDonutSpline } from '../../../spline/primitives/createDonutSpline'
import { newSplineLayerFromData } from '../../../defaults'

import { editMeshTopology } from '../edit/topologyEdit'
import type { Mesh2DGridDiagonal } from '@/lib/types/mesh2d'
describe('Mesh Point / Edge component selection', () => {
  it('picks evaluated world vertices and edges under a nonuniform rotated frame', () => {
    const geometry = newStructuredGridMesh2DLayer().mesh2d!.geometry, saved = structuredClone(geometry)
    const model = new MeshComponentSelection(geometry, Matrix2D.translation(100, 70).rotate(31).scale(1.7, .8))
    const point = model.points[0], edge = model.edges[0], a = model.points[edge.a], b = model.points[edge.b]
    expect(model.pick('point', point, 2)).toBe(point.id)
    expect(model.pick('edge', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 1)).toBe(edge.id)
    const ids = model.vertices('edge', model.edges.slice(0, 2).map(edge => edge.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(model.query('point', { kind: 'circle', cx: point.x, cy: point.y, r: 2 }, 'inside')).toEqual(new Set([point.id]))
    expect(geometry).toEqual(saved)
  })

  it('selects the entire perimeter from one boundary edge and excludes interior edges', () => {
    const geometry = new StructuredGridMesh2DGenerator().generate({ width: 120, height: 80, columns: 3, rows: 2 }).geometry
    const model = new MeshComponentSelection(geometry, Matrix2D.identity())
    const border = model.pick('border', { x: 20, y: 0 }, 1)!
    expect(model.allIds('border')).toEqual([border])
    expect(model.borderEdgeIds([border])).toHaveLength(10)
    expect(model.vertices('border', [border])).toHaveLength(10)
    expect(model.pick('edge', { x: 40, y: 20 }, 1)).not.toBeNull()
    expect(model.pick('border', { x: 40, y: 20 }, 1)).toBeNull()
    const region = { kind: 'circle', cx: 20, cy: 0, r: 1 } as const
    expect(model.query('border', region, 'touching')).toEqual(new Set([border]))
    expect(model.query('border', region, 'inside').size).toBe(0)
    const moved = { ...geometry, positions: geometry.positions.map(value => value + 5) }
    const after = new MeshComponentSelection(moved, Matrix2D.translation(20, 10))
    expect(after.allIds('border')).toEqual([border])
  })

  it('keeps hole and outer rings separate and selects whole geometry only from material', () => {
    const layer = newSplineLayerFromData(createDonutSpline({ innerRadius: 30, outerRadius: 80 }))
    const geometry = new SplineBoundaryMesh2DGenerator().generate(layer.id, layer.spline!).geometry
    const model = new MeshComponentSelection(geometry, Matrix2D.identity())
    const outer = model.pick('border', { x: 80, y: 0 }, 2)!
    const inner = model.pick('border', { x: 30, y: 0 }, 2)!
    expect(new Set(model.allIds('border'))).toEqual(new Set([outer, inner]))
    expect(outer).not.toBe(inner)
    expect(model.vertices('border', [outer]).some(id => model.vertices('border', [inner]).includes(id))).toBe(false)
    const object = model.pick('object', { x: 55, y: 0 }, 0)!
    expect(model.allIds('object')).toEqual([object])
    expect(model.vertices('object', [object])).toEqual(geometry.topology.vertexIds)
    expect(model.pick('object', { x: 0, y: 0 }, 100)).toBeNull()
    expect(model.query('object', { kind: 'circle', cx: 0, cy: 0, r: 2 }, 'touching').size).toBe(0)
    const material = { kind: 'box', x: 54, y: -1, w: 2, h: 2 } as const
    expect(model.query('object', material, 'touching')).toEqual(new Set([object]))
    expect(model.query('object', material, 'inside').size).toBe(0)
  })
})

describe('Mesh logical selection paths', () => {
  it.each(['topLeftToBottomRight', 'topRightToBottomLeft'] as const)('walks quad topology with the %s diagonal', diagonal => {
    const geometry = createGrid(diagonal)
    const model = new MeshComponentSelection(geometry, Matrix2D.translation(100, 70).rotate(31).scale(1.7, .8))
    const edge = (a: number, b: number) => model.edges.find(edge => edge.a === a && edge.b === b)!.id
    const verticalRing = [edge(5, 10), edge(6, 11), edge(7, 12), edge(8, 13), edge(9, 14)]
    const horizontalLoop = [edge(5, 6), edge(6, 7), edge(7, 8), edge(8, 9)]
    const faceStrip = model.faces.slice(4, 8).map(face => face.id)
    expect(model.range('edge', verticalRing[0], verticalRing.at(-1)!, 'auto')).toEqual({ status: 'found', ids: verticalRing })
    expect(model.range('edge', horizontalLoop[0], horizontalLoop.at(-1)!, 'loop')).toEqual({ status: 'found', ids: horizontalLoop })
    expect(model.range('edge', horizontalLoop[0], horizontalLoop.at(-1)!, 'ring')).toEqual({ status: 'none' })
    expect(model.range('face', faceStrip[0], faceStrip.at(-1)!, 'auto')).toEqual({ status: 'found', ids: faceStrip })
  })

  it('selects the inner and outer boundary independently and only picks Object over mesh material', () => {
    const geometry = createGrid('topLeftToBottomRight')
    const source = new MeshComponentSelection(geometry, Matrix2D.identity())
    const edit = editMeshTopology(geometry, {
      kind: 'deleteFace', ids: [source.faces[5].id], topologyHash: geometry.topology.topologyHash,
    })
    const model = new MeshComponentSelection(edit.geometry, Matrix2D.identity())
    expect(model.isBoundaryVertex('grid:0:0')).toBe(true)
    expect(model.isBoundaryVertex('grid:1:1')).toBe(true)
    expect(model.isBoundaryVertex('grid:1:3')).toBe(false)
    const outer = model.pick('border', { x: 20, y: 0 }, 1)!
    const inner = model.pick('border', { x: 60, y: 40 }, 1)!
    expect(outer).toBeTruthy()
    expect(inner).toBeTruthy()
    expect(inner).not.toBe(outer)
    const outerEdges = model.selectedEdges('border', [outer])
    expect(outerEdges).toHaveLength(14)
    expect(model.selectedEdges('border', [inner])).toHaveLength(4)
    expect(model.range('edge', outerEdges[0], outerEdges[7], 'loop')).toEqual({ status: 'ambiguous' })
    const left = model.edges.find(edge => edge.a === 5 && edge.b === 10)!.id
    const right = model.edges.find(edge => edge.a === 9 && edge.b === 14)!.id
    expect(model.range('edge', left, right, 'ring')).toEqual({ status: 'none' })
    expect(model.range('face', source.faces[4].id, source.faces[7].id, 'auto')).toEqual({ status: 'none' })
    expect(model.vertices('border', [inner])).toEqual(['grid:1:1', 'grid:1:2', 'grid:2:1', 'grid:2:2'])
    expect(model.pick('object', { x: 60, y: 60 }, 1)).toBeNull()
    const object = model.pick('object', { x: 20, y: 20 }, 1)!
    expect(model.vertices('object', [object])).toEqual(edit.geometry.topology.vertexIds)
  })
})

/** Four by three logical quads at forty local pixels per cell. */
function createGrid(diagonal: Mesh2DGridDiagonal) {
  return new StructuredGridMesh2DGenerator().generate({ width: 160, height: 120, columns: 4, rows: 3, diagonal }).geometry
}
