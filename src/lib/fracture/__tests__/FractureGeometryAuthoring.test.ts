import { describe, expect, it } from 'vitest'
import { emptyScene, newImageLayer, newRectLayer, newSplineLayerFromData, newTimeline } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { layerTransformMatrix } from '@/lib/geometry/layerTransformMatrix'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { createCircleSpline } from '@/lib/spline/primitives/createCircleSpline'
import { mergeSplineData } from '@/lib/spline/factory/mergeSplineData'
import type { ChronoScene, Layer } from '@/lib/types'
import {
  fractureGeometrySourceInput,
  isCurrentFractureGeometry,
  prepareFractureGeometry,
} from '../FractureGeometryAuthoring'

const settings = { sourceLayerId: 'panel', seed: 42, fragmentCount: 8 }

function fixture() {
  const back = { ...newRectLayer(), id: 'back' }
  const parent = { ...newRectLayer(), id: 'parent', type: 'group' as const }
  const panel: Layer = { ...newRectLayer(), id: 'panel', name: 'Panel', parentId: parent.id,
    style: { fill: { type: 'solid', color: '#3869ad' } }, size: { width: 240, height: 90 },
    transform: { x: 240, y: -30, anchorX: 120, anchorY: 45, rotationDeg: 32, scaleX: -1.4, scaleY: 0.8 },
    startMs: 20, endMs: 900 }
  const front = { ...newRectLayer(), id: 'front', parentId: parent.id }
  const empty = emptyScene()
  const scene: ChronoScene = { ...empty, layers: [back, parent, panel, front],
    timelines: [{ ...newTimeline(), layerIds: [panel.id], tracks: [
      { target: 'layers.front.opacity', keyframes: [{ id: 'unrelated-key', value: 0.8, timeMs: 440, easing: { type: 'linear' } }] },
    ] }] }
  return { scene, parent, panel, back, front }
}

describe('geometry-only Destruction', () => {
  it('previews a portable, deterministic seeded rectangle with independently known area', () => {
    const { scene } = fixture()
    const before = JSON.stringify(scene)
    const candidate = prepareFractureGeometry(scene, settings)
    const workerInput = JSON.parse(JSON.stringify(fractureGeometrySourceInput(scene, settings)))
    expect(prepareFractureGeometry(workerInput, settings)).toEqual(candidate)
    expect(JSON.stringify(scene)).toEqual(before)
    expect(candidate.generation.fragments).toHaveLength(8)
    expect(candidate.generation.fragments.reduce((area, fragment) => area + fragment.areaPx2, 0)).toBeCloseTo(240 * 90, 6)
    expect(prepareFractureGeometry(scene, { ...settings, seed: 43 }).generation.seeds).not.toEqual(candidate.generation.seeds)
  })

  it('applies the exact preview as editable parts with one undo and zero Timeline changes', () => {
    const { scene, panel, parent, back, front } = fixture()
    const preview = prepareFractureGeometry(scene, settings)
    const command = makeApplyFractureGeometryCmd(preview, settings)
    const applied = command.execute(scene)
    const [, , hidden, group] = applied.layers
    const sibling = applied.layers.at(-1)
    const fragments = applied.layers.slice(4, -1)
    expect(hidden).toEqual({ ...panel, hidden: true })
    expect(group).toMatchObject({ id: preview.generation.generationId + '-group', parentId: parent.id,
      type: 'group', transform: panel.transform })
    expect(sibling).toBe(front)
    expect(applied.layers[0]).toBe(back)
    expect(applied.timelines).toBe(scene.timelines)
    expect(applied.physics?.rigidBakes).toEqual([])
    expect(applied.physics?.fractureGenerations).toEqual([preview.generation])

    const sourceMatrix = layerTransformMatrix(panel.transform)
    expect(fragments).toHaveLength(preview.generation.fragments.length)
    fragments.forEach((layer, index) => {
      const fragment = preview.generation.fragments[index]
      expect(layer).toMatchObject({ id: fragment.id, parentId: group.id, mesh2d: {
        source: { kind: 'authored' },
        geometry: fragment.geometry,
      } })
      const point = fragment.boundaryRings[0].points[0]
      const actual = layerTransformMatrix(group.transform).applyToPoint(layerTransformMatrix(layer.transform).applyToPoint(point))
      const expected = sourceMatrix.applyToPoint(point)
      expect(actual.x).toBeCloseTo(expected.x, 9)
      expect(actual.y).toBeCloseTo(expected.y, 9)
    })
    const reloaded = parseSceneJson(JSON.stringify(applied), true)
    expect(reloaded.physics?.fractureGenerations).toEqual([preview.generation])
    expect(reloaded.layers.map(layer => layer.id)).toEqual(applied.layers.map(layer => layer.id))
    expect(command.undo(applied)).toEqual(scene)
    expect(command.execute(scene)).toEqual(applied)
  })

  it('invalidates source, parent and setting changes while retaining unrelated edits', () => {
    const { scene, panel, parent, front } = fixture()
    const preview = prepareFractureGeometry(scene, settings)
    const command = makeApplyFractureGeometryCmd(preview, settings)
    const replacing = (layer: Layer): ChronoScene => ({ ...scene, layers: scene.layers.map(existing => existing.id === layer.id ? layer : existing) })
    const changedPanel = replacing({ ...panel, size: { ...panel.size!, width: panel.size!.width + 1 } })
    const changedParent = replacing({ ...parent, transform: { ...parent.transform, x: parent.transform.x + 1 } })
    expect(() => command.execute(changedPanel)).toThrow(/prepare a new preview/i)
    expect(() => command.execute(changedParent)).toThrow(/prepare a new preview/i)
    expect(() => makeApplyFractureGeometryCmd(preview, { ...settings, fragmentCount: 9 }).execute(scene)).toThrow(/prepare a new preview/i)
    expect(isCurrentFractureGeometry(replacing({ ...front, locked: true }), settings, preview)).toBe(true)
    expect(changedPanel.physics).toBeUndefined()
    expect(command.undo(changedPanel)).toBe(changedPanel)
  })

  it('keeps an image texture in the complete source UV space after application', () => {
    const source = { ...newImageLayer('texture', 300, 200), id: 'panel' }
    const scene = { ...emptyScene(), layers: [source],
      assets: [{ id: 'texture', name: 'Pattern', type: 'image' as const, width: 144, height: 96, url: 'data:image/png;base64,AAAA' }] }
    const input = fractureGeometrySourceInput(scene, settings)
    expect(JSON.stringify(input)).not.toContain('base64')
    const preview = prepareFractureGeometry(input, settings)
    const applied = makeApplyFractureGeometryCmd(preview, settings).execute(scene)
    expect(applied.layers.slice(2)).toHaveLength(8)
    for (const layer of applied.layers.slice(2)) {
      const mesh = layer.mesh2d!
      expect(mesh.appearance).toMatchObject({ textureAssetId: 'texture', textureTransform: { fit: 'contain' } })
      expect(mesh.geometry.textureReferenceBounds).toEqual({ x: 0, y: 0, width: 300, height: 200 })
      const { positions, uvs } = mesh.geometry
      for (let offset = 0; offset < positions.length; offset += 2) {
        expect(uvs[offset]).toBeCloseTo(positions[offset] / 300, 9)
        expect(uvs[offset + 1]).toBeCloseTo(positions[offset + 1] / 200, 9)
      }
    }
  })

  it('preserves a closed filled spline hole during geometry publication', () => {
    const spline = mergeSplineData(createCircleSpline({ radius: 80 }), createCircleSpline({ radius: 30 }))
    spline.fillRule = 'evenodd'
    const source: Layer = { ...newSplineLayerFromData(spline), id: 'panel', style: {
      fill: { type: 'solid', color: '#2563EB' }, stroke: { type: 'none', color: '#000000', width: 3 },
    } }
    const scene = { ...emptyScene(), layers: [source] }
    const preview = prepareFractureGeometry(scene, { ...settings, minimumAreaRatio: 0 })
    expect(preview.generation.source.rings.map(ring => ring.role).sort()).toEqual(['hole', 'outer'])
    expect(preview.generation.source.areaPx2).toBeCloseTo(Math.PI * (80 ** 2 - 30 ** 2), -2)
    const applied = makeApplyFractureGeometryCmd(preview, preview.settings).execute(scene)
    expect(applied.layers.slice(2).map(layer => layer.mesh2d?.geometry)).toEqual(
      preview.generation.fragments.map(fragment => fragment.geometry),
    )
  })

  it('interpolates authored Mesh2D UVs when a cell crosses the source diagonal', () => {
    const layer = newStructuredGridMesh2DLayer()
    const mesh = layer.mesh2d!
    const source = { ...layer, id: 'panel', mesh2d: { ...mesh, geometry: {
      ...mesh.geometry,
      uvs: mesh.geometry.uvs.map((value, index) => index % 2 ? 0.2 + value * 0.5 : 0.1 + value * 0.8),
    } } }
    const scene = { ...emptyScene(), layers: [source] }
    const preview = prepareFractureGeometry(scene, settings)
    for (const fragment of preview.generation.fragments) {
      const { positions, uvs } = fragment.geometry
      for (let offset = 0; offset < positions.length; offset += 2) {
        expect(uvs[offset]).toBeCloseTo(0.1 + 0.8 * positions[offset] / layer.size!.width, 9)
        expect(uvs[offset + 1]).toBeCloseTo(0.2 + 0.5 * positions[offset + 1] / layer.size!.height, 9)
      }
    }
  })
})
