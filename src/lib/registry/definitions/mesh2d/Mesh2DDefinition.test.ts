import { describe, expect, it } from 'vitest'
import {
  canCreateShapeBoundaryMesh2D,
  isShapeBoundaryMesh2DCurrent,
  isSplineBoundaryMesh2DCurrent,
  mesh2DDefinition,
  newShapeBoundaryMesh2DLayer,
  newSplineBoundaryMesh2DLayer,
  newStructuredGridMesh2DLayer,
  regenerateShapeBoundaryMesh2DLayer,
  regenerateSplineBoundaryMesh2DLayer,
  regenerateStructuredGridMesh2DLayer,
} from './Mesh2DDefinition'
import { newLineLayer, newRectLayer, newRingLayer, newSplineLayerFromData } from '@/lib/defaults'
import { modifierStackService } from '@/lib/modifiers'
import { MeshUVMapModifier } from '@/lib/modifiers/mesh/MeshUVMapModifier'
import { selectMesh2DPinPreset, setMesh2DTexture } from '@/lib/mesh2d/Mesh2DAuthoring'
import { createRectangleSpline } from '@/lib/spline/primitives/createRectangleSpline'
import { MeshComponentSelection } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import { Matrix2D } from '@/lib/geometry/Matrix2D'

describe('structured-grid Mesh2D layer definition', () => {
  it('creates a complete validated default layer', () => {
    const layer = newStructuredGridMesh2DLayer()
    expect(layer.type).toBe('mesh2d')
    expect(layer.size).toEqual({ width: 240, height: 160 })
    expect(layer.transform.anchorX).toBe(120)
    expect(layer.transform.anchorY).toBe(80)
    expect(layer.mesh2d?.geometry.positions).toHaveLength(4 * 2)
    expect(layer.mesh2d?.geometry.topology.triangleIndices).toHaveLength(2 * 3)
    expect(layer.mesh2d?.geometry.topology.topologyHash).toMatch(/^[0-9a-f]{16}$/)
  })

  it('regenerates derived geometry as one immutable layer snapshot', () => {
    const original = newStructuredGridMesh2DLayer()
    const before = JSON.stringify(original)
    const horizontal = mesh2DDefinition.applyPropertyChange!(original, 'mesh2d.source.columns', 4)
    const updated = mesh2DDefinition.applyPropertyChange!(horizontal, 'mesh2d.source.rows', 3)
    expect(updated).not.toBe(original)
    expect(horizontal.mesh2d?.source).toMatchObject({ columns: 4, rows: 1 })
    expect(updated.mesh2d?.source).toMatchObject({ columns: 4, rows: 3 })
    const geometry = updated.mesh2d!.geometry
    const components = new MeshComponentSelection(geometry, Matrix2D.identity())
    // Four horizontal cells and three vertical cells have 16 horizontal and
    // 15 vertical segments. Renderer triangles do not add logical edges.
    expect([components.points.length, components.edges.length, components.faces.length]).toEqual([20, 31, 12])
    expect(geometry.topology.triangleIndices.length / 3).toBe(24)
    expect(components.points.length - components.edges.length + components.faces.length).toBe(1)
    expect(geometry.topology.topologyHash).not.toBe(original.mesh2d?.geometry.topology.topologyHash)
    expect(JSON.stringify(original)).toBe(before)
  })

  it('re-evaluates UV Map against the new grid and keeps the assigned texture', () => {
    const original = setMesh2DTexture(newStructuredGridMesh2DLayer(), 'fabric', 'nearest')
    const stack = { ...modifierStackService.stackFor(original), modifiers: [{
      id: 'uv', type: 'meshUVMap', version: 1 as const, enabled: true,
      settings: { ...MeshUVMapModifier.defaults(), offsetX: 24 },
    }] }
    const mapped = modifierStackService.execute(original, stack)
    const resized = mesh2DDefinition.applyPropertyChange!(mapped, 'mesh2d.source.rows', 3)
    expect(resized.mesh2d?.geometry.positions).toHaveLength(16)
    expect(resized.mesh2d?.geometry.uvs[0]).toBeCloseTo(-0.1)
    expect(resized.mesh2d?.appearance).toEqual(original.mesh2d?.appearance)
    expect(resized.modifierStack?.modifiers).toEqual(stack.modifiers)
    expect(resized.modifierStack?.source).toMatchObject({ mesh: { source: { rows: 3, columns: 1 } } })
  })

  it('preserves pinned rest geometry when a new subdivision is requested', () => {
    const grid = selectMesh2DPinPreset(newStructuredGridMesh2DLayer(), 'corners')
    expect(() => mesh2DDefinition.applyPropertyChange!(grid, 'mesh2d.source.columns', 2)).toThrow(/Detach pins/)
    expect(grid.mesh2d?.pins?.vertexIds).toHaveLength(4)
  })

  it('recentres a centred pivot on resize but preserves a custom pivot', () => {
    const original = newStructuredGridMesh2DLayer()
    const centred = mesh2DDefinition.applyPropertyChange!(original, 'mesh2d.source.width', 400)
    expect(centred.size?.width).toBe(400)
    expect(centred.transform.anchorX).toBe(200)
    expect(centred.mesh2d?.geometry.topology.topologyHash).toBe(original.mesh2d?.geometry.topology.topologyHash)

    const custom = { ...original, transform: { ...original.transform, anchorX: 10 } }
    if (custom.mesh2d!.source.kind !== 'structuredGrid') throw new Error('Expected structured-grid source')
    const resized = regenerateStructuredGridMesh2DLayer(custom, { ...custom.mesh2d!.source, width: 400 })
    expect(resized.transform.anchorX).toBe(10)
  })

  it('rejects fractional cell counts before changing the source layer', () => {
    const original = newStructuredGridMesh2DLayer()
    const before = JSON.stringify(original)
    expect(() => mesh2DDefinition.applyPropertyChange!(original, 'mesh2d.source.rows', 2.5))
      .toThrow(/positive safe integers/)
    expect(JSON.stringify(original)).toBe(before)
  })
})

describe('spline-boundary Mesh2D layer definition', () => {
  it('creates a separate linked layer and preserves the source', () => {
    const source = newSplineLayerFromData(createRectangleSpline({ width: 120, height: 80 }), {
      name: 'Badge', x: 320, y: 180,
    })
    const before = JSON.stringify(source)
    const mesh = newSplineBoundaryMesh2DLayer(source)

    expect(mesh.type).toBe('mesh2d')
    expect(mesh.name).toBe('Badge Mesh2D')
    expect(mesh.transform).toEqual(source.transform)
    expect(mesh.mesh2d?.source.kind).toBe('splineBoundary')
    if (mesh.mesh2d?.source.kind !== 'splineBoundary') throw new Error('Expected spline-boundary source')
    expect(mesh.mesh2d.source.sourceLayerId).toBe(source.id)
    expect(mesh.mesh2d.geometry.topology.triangleIndices).toHaveLength(6)
    expect(JSON.stringify(source)).toBe(before)
    expect(isSplineBoundaryMesh2DCurrent(mesh, source)).toBe(true)
  })

  it('detects source edits and regenerates geometry in one immutable snapshot', () => {
    const source = newSplineLayerFromData(createRectangleSpline({ width: 120, height: 80 }))
    const mesh = newSplineBoundaryMesh2DLayer(source)
    const pointId = Object.keys(source.spline!.points)[0]
    const edited = {
      ...source,
      spline: {
        ...source.spline!,
        points: {
          ...source.spline!.points,
          [pointId]: { ...source.spline!.points[pointId], x: source.spline!.points[pointId].x - 20 },
        },
      },
    }

    expect(isSplineBoundaryMesh2DCurrent(mesh, edited)).toBe(false)
    const regenerated = regenerateSplineBoundaryMesh2DLayer(mesh, edited)
    expect(regenerated).not.toBe(mesh)
    expect(isSplineBoundaryMesh2DCurrent(regenerated, edited)).toBe(true)
    expect(regenerated.mesh2d?.source.kind).toBe('splineBoundary')
    expect(mesh.mesh2d?.source.kind).toBe('splineBoundary')
    if (regenerated.mesh2d?.source.kind !== 'splineBoundary' || mesh.mesh2d?.source.kind !== 'splineBoundary') {
      throw new Error('Expected spline-boundary sources')
    }
    expect(regenerated.mesh2d.source.sourceFingerprint).not.toBe(mesh.mesh2d.source.sourceFingerprint)
  })
})

describe('shape-boundary Mesh2D layer definition', () => {
  it('creates a separate linked layer while preserving the parametric source', () => {
    const source = newRectLayer()
    source.name = 'Parametric Badge'
    const before = JSON.stringify(source)
    const mesh = newShapeBoundaryMesh2DLayer(source)

    expect(canCreateShapeBoundaryMesh2D(source)).toBe(true)
    expect(mesh.name).toBe('Parametric Badge Mesh2D')
    expect(mesh.transform).toEqual(source.transform)
    expect(mesh.mesh2d?.source.kind).toBe('shapeBoundary')
    if (mesh.mesh2d?.source.kind !== 'shapeBoundary') throw new Error('Expected shape-boundary source')
    expect(mesh.mesh2d.source.sourceLayerId).toBe(source.id)
    expect(isShapeBoundaryMesh2DCurrent(mesh, source)).toBe(true)
    expect(JSON.stringify(source)).toBe(before)
  })

  it('preserves ring holes and regenerates after parametric edits', () => {
    const source = newRingLayer()
    const mesh = newShapeBoundaryMesh2DLayer(source)
    const edited = { ...source, shapeParams: { ...source.shapeParams!, innerRadius: 20 } }

    expect(isShapeBoundaryMesh2DCurrent(mesh, edited)).toBe(false)
    const regenerated = regenerateShapeBoundaryMesh2DLayer(mesh, edited)
    expect(regenerated).not.toBe(mesh)
    expect(isShapeBoundaryMesh2DCurrent(regenerated, edited)).toBe(true)
  })

  it('does not advertise open line shapes as Mesh2D surfaces', () => {
    const line = newLineLayer()
    expect(canCreateShapeBoundaryMesh2D(line)).toBe(false)
    expect(() => newShapeBoundaryMesh2DLayer(line)).toThrow(/open or unsupported/)
  })
})
