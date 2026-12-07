import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { makeTransformMeshGeometryCmd } from '@/lib/editor/modifiers/commands'
import type { OverrideMap } from '@/lib/evaluator'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { SplineBoundaryMesh2DGenerator } from '@/lib/geometry/mesh2d'
import { ringArea } from '@/lib/geometry/planar/contours'
import { MeshDeformationClip } from '@/lib/mesh2d'
import { setMesh2DDeformation } from '@/lib/mesh2d/Mesh2DAuthoring'
import { mergeSplineData } from '@/lib/spline/factory/mergeSplineData'
import { createCircleSpline } from '@/lib/spline/primitives/createCircleSpline'
import type { ChronoScene, Layer } from '@/lib/types'
import { fractureFragmentColor, resolveAppliedFractureOverlay } from '../AppliedFractureOverlay'
import { prepareFractureGeometry } from '../FractureGeometryAuthoring'

/** Apply one static generation below a nontrivial but analytically simple transform. */
function fixture() {
  const shape = newRectLayer()
  const parent: Layer = { ...shape, id: 'assembly', type: 'group',
    transform: { x: 20, y: 35, anchorX: 0, anchorY: 0, scaleX: 2, scaleY: -0.5, rotationDeg: 90 } }
  const source: Layer = { ...shape, id: 'panel', parentId: parent.id, startMs: 20, endMs: 300,
    size: { width: 240, height: 90 }, style: { fill: { type: 'solid', color: '#3869ad' } },
    transform: { x: 100, y: 60, anchorX: 0, anchorY: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 } }
  const other = { ...shape, id: 'other' }
  const original: ChronoScene = { ...emptyScene(), layers: [parent, source, other] }
  const candidate = prepareFractureGeometry(original, { sourceLayerId: source.id, seed: 42, fragmentCount: 8 })
  const scene = makeApplyFractureGeometryCmd(candidate, candidate.settings).execute(original)
  const { generation } = candidate
  const fragment = generation.fragments[0]
  const part = scene.layers.find(layer => layer.id === fragment.id)!
  return { scene, generation, part, parent, other }
}

/** Replace one edited layer without transforming the persisted fragment manifest. */
function replaceLayer(scene: ChronoScene, changed: Layer): ChronoScene {
  return { ...scene, layers: scene.layers.map(layer => layer.id === changed.id ? changed : layer) }
}

describe('applied fracture inspection', () => {
  it('projects real triangles through ancestor transforms and preserves the source document', () => {
    const { scene, generation, part } = fixture()
    const serialized = JSON.stringify(scene)
    const display = resolveAppliedFractureOverlay(scene, 40, undefined, { includeTriangles: true })
    const geometry = part.mesh2d!.geometry
    const partFrame = display.find(item => item.id === part.id)!
    expect(display.map(item => item.id)).toEqual(generation.fragments.map(fragment => fragment.id))
    expect(partFrame.triangles).toHaveLength(geometry.topology.triangleIndices.length / 3)
    partFrame.triangles[0].forEach((vertex, i) => {
      const localIndex = 2 * geometry.topology.triangleIndices[i]
      // The parent rotates and reflects: x'=20+.5(y+60), y'=35+2(x+100).
      expect(vertex.x).toBeCloseTo(50 + geometry.positions[localIndex + 1] / 2, 8)
      expect(vertex.y).toBeCloseTo(235 + 2 * geometry.positions[localIndex], 8)
    })
    const overrides: OverrideMap = new Map([[`layers.${part.id}.transform.x`, 15]])
    const moved = resolveAppliedFractureOverlay(scene, 40, overrides).find(item => item.id === part.id)!
    expect(moved.rings[0][0].x).toBeCloseTo(partFrame.rings[0][0].x, 8)
    expect(moved.rings[0][0].y - partFrame.rings[0][0].y).toBeCloseTo(30, 8)
    expect(moved.triangles).toEqual([])
    expect(JSON.stringify(scene)).toBe(serialized)
  })

  it('uses independently colored manifest IDs across ordering, hidden pieces and portable reopen', () => {
    const { scene, generation, part } = fixture()
    const initial = resolveAppliedFractureOverlay(scene, 40)
    const colors = new Map(initial.map(item => [item.id, item.color]))
    expect(new Set(colors.values()).size).toBe(8)
    const hiddenPart = replaceLayer(scene, { ...part, hidden: true })
    const orderChanged = { ...hiddenPart, layers: [...hiddenPart.layers].reverse() }
    const selected = resolveAppliedFractureOverlay(parseSceneJson(JSON.stringify(orderChanged), true), 40)
    expect(selected.map(item => item.id)).not.toContain(part.id)
    expect(selected).toHaveLength(7)
    for (const item of selected) {
      expect(item.color).toBe(colors.get(item.id))
      expect(item.generationId).toBe(generation.generationId)
    }
    const bigPalette = Array.from({ length: 100 }, (_, ordinal) => (
      fractureFragmentColor(generation.generationId, `part-${ordinal}`, undefined, ordinal)
    ))
    expect(new Set(bigPalette).size).toBe(100)
    const hue = (value: string) => value.split(' ')[0]
    const clusterColors = ['part-a', 'part-b', 'part-c'].map(id => fractureFragmentColor('generation-a', id, 'component-a'))
    expect(new Set(clusterColors.map(hue)).size).toBe(1)
    expect(new Set(clusterColors).size).toBeGreaterThan(1)
    expect(hue(fractureFragmentColor('generation-a', 'part-a', 'other-component'))).not.toBe(hue(clusterColors[0]))
    expect(fractureFragmentColor('generation-b', 'part-a', undefined, 0)).not.toBe(
      fractureFragmentColor('generation-a', 'part-a', undefined, 0),
    )
  })

  it('omits stale, hidden, isolated, transparent and inactive identities while keeping locked visible parts', () => {
    const { scene, generation, part, parent, other } = fixture()
    const shown = (candidate: ChronoScene, timeMs = 40, overrides?: OverrideMap) =>
      resolveAppliedFractureOverlay(candidate, timeMs, overrides).map(item => item.id)
    expect(shown(scene)).toHaveLength(generation.fragments.length)
    expect(shown(scene, 19.999)).toEqual([])
    expect(shown(scene, 300)).toHaveLength(generation.fragments.length)
    expect(shown(scene, 300.001)).toEqual([])
    expect(shown(replaceLayer(scene, { ...parent, hidden: true }))).toEqual([])
    expect(shown(replaceLayer(scene, { ...other, solo: true }))).toEqual([])
    expect(shown(scene, 40, new Map([[`layers.${parent.id}.opacity`, 0]]))).toEqual([])
    expect(shown(replaceLayer(scene, { ...part, locked: true }))).toContain(part.id)
    expect(shown({ ...scene, layers: scene.layers.filter(layer => layer.id !== part.id) })).not.toContain(part.id)
    expect(shown({ ...scene, layers: scene.layers.filter(layer => layer.id !== part.parentId) })).toEqual([])
  })

  it('uses live edited mesh boundary and triangles, grouping outer and hole rings on the same piece', () => {
    const { scene, part } = fixture()
    const spline = mergeSplineData(createCircleSpline({ radius: 40 }), createCircleSpline({ radius: 10 }))
    spline.fillRule = 'evenodd'
    const geometry = new SplineBoundaryMesh2DGenerator().generate(part.id, spline).geometry
    const edited = replaceLayer(scene, { ...part, mesh2d: { ...part.mesh2d!, geometry } })
    const display = resolveAppliedFractureOverlay(edited, 40, undefined, { includeTriangles: true })
    const item = display.find(candidate => candidate.id === part.id)!
    expect(item.rings).toHaveLength(2)
    const signedAreas = item.rings.map(ringArea)
    // The parent reflects and scales by determinant -1, reversing both windings without changing areas.
    expect(signedAreas[0]).toBeLessThan(0)
    expect(signedAreas[1]).toBeGreaterThan(0)
    const filledArea = item.triangles.reduce((area, triangle) => area + Math.abs(ringArea(triangle)), 0)
    expect(filledArea).toBeCloseTo(Math.abs(signedAreas[0] + signedAreas[1]), 6)
    expect(filledArea).toBeCloseTo(Math.PI * (40 ** 2 - 10 ** 2), -2)
  })

  it('follows a native mesh edit stage and reports the original geometry after Undo', () => {
    const { scene, part } = fixture()
    const command = makeTransformMeshGeometryCmd(scene, part.id, 'inspect-mesh-edit', {
      x: 7, y: -4, scaleX: 1, scaleY: 1, rotation: 0, pivotX: 0, pivotY: 0,
    })
    const edited = command.execute(scene)
    const shape = (value: ChronoScene) => resolveAppliedFractureOverlay(value, 40).find(item => item.id === part.id)!
    const before = shape(scene), after = shape(edited)
    expect(after.rings[0][0].x - before.rings[0][0].x).toBeCloseTo(-2, 8)
    expect(after.rings[0][0].y - before.rings[0][0].y).toBeCloseTo(14, 8)
    expect(after.color).toBe(before.color)
    expect(edited.layers.find(layer => layer.id === part.id)?.mesh2d?.geometry.uvs).toEqual(part.mesh2d?.geometry.uvs)
    expect(shape(command.undo(edited))).toEqual(before)
  })

  it('uses the exact evaluated deformation time and gives missing bindings rest geometry', () => {
    const { scene, part } = fixture()
    const geometry = part.mesh2d!.geometry
    const clip = new MeshDeformationClip({
      topologyHash: geometry.topology.topologyHash,
      vertexCount: geometry.topology.vertexIds.length,
      componentCount: 2,
      sampleTimesMs: Float64Array.from([0, 100]),
      positions: Float32Array.from([...geometry.positions, ...geometry.positions.map((position, index) =>
        position + (index % 2 === 0 ? 20 : 0))]),
    })
    const binding = setMesh2DDeformation(part, 'inspection-clip', { startTimeMs: 125, playbackRate: 2 })
    const changed = replaceLayer(scene, binding)
    const rest = resolveAppliedFractureOverlay(changed, 145).find(item => item.id === part.id)!
    const animated = resolveAppliedFractureOverlay(changed, 145, undefined, {
      meshDeformations: { get: id => id === 'inspection-clip' ? clip : undefined },
    }).find(item => item.id === part.id)!
    // At local 40 ms the sample moves +8 local X, yielding +16 composition Y.
    expect(animated.rings[0][0].y - rest.rings[0][0].y).toBeCloseTo(16, 4)
    expect(animated.rings[0][0].x).toBeCloseTo(rest.rings[0][0].x, 4)
    expect(animated.color).toBe(rest.color)
  })
})
