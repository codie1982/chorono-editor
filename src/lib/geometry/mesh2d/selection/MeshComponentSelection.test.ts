import { describe, expect, it } from 'vitest'
import { newStructuredGridMesh2DLayer } from '../../../registry/definitions/mesh2d/Mesh2DDefinition'
import { Matrix2D } from '../../Matrix2D'
import { MeshComponentSelection } from './MeshComponentSelection'
import { StructuredGridMesh2DGenerator } from '../StructuredGridMesh2DGenerator'
import { SplineBoundaryMesh2DGenerator } from '../SplineBoundaryMesh2DGenerator'
import { createDonutSpline } from '../../../spline/primitives/createDonutSpline'
import { newSplineLayerFromData } from '../../../defaults'

describe('Mesh component selection', () => {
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
