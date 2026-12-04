import { describe, expect, it } from 'vitest'
import { emptyScene, newImageLayer, newSplineLayerFromData } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { containsMesh2DPoint } from '@/lib/geometry/mesh2d'
import { DEFAULT_MESH2D_TEXTURE_TRANSFORM } from '@/lib/mesh2d/Mesh2DTextureMapping'
import { mergeSplineData } from '@/lib/spline/factory/mergeSplineData'
import { createCircleSpline } from '@/lib/spline/primitives/createCircleSpline'
import type { Asset, ChronoScene } from '@/lib/types'
import {
  fractureGeometrySourceInput, isCurrentFractureGeometry, prepareFractureGeometry, type FractureGeometrySettings,
} from '../FractureGeometryAuthoring'
import { splitFractureRegionByCrackPaths } from '../FractureOpenSplineCut'
import { FractureSourceRegionCompiler } from '../FractureSourceRegionCompiler'

const settings: FractureGeometrySettings = {
  sourceLayerId: 'plate', seed: 42, fragmentCount: 12,
  maskMap: { schemaVersion: 1, assetId: 'cracks', gapTolerancePx: 0, threshold: .6, transform: DEFAULT_MESH2D_TEXTURE_TRANSFORM },
}

/** A 100×40 textured plate with a separate 1:1 mapped crack image. */
function sceneFixture(): ChronoScene {
  const plate = { ...newImageLayer('paint', 100, 40), id: 'plate' }
  plate.transform = { x: 120, y: 30, anchorX: 0, anchorY: 0, scaleX: 1.5, scaleY: .5, rotationDeg: 90 }
  const imageAsset = (id: string): Asset => ({ id, name: id, type: 'image', url: `data:image/png;test,${id}`, width: 100, height: 40 })
  return { ...emptyScene(), assets: ['paint', 'cracks', 'unbound'].map(imageAsset), layers: [plate] }
}

/** Build detached RGBA8 using integer texel coordinates and known luma. */
function rasterFixture(scene: ChronoScene, paint: (x: number, y: number) => number, profile = settings) {
  const rgba = new Uint8ClampedArray(100 * 40 * 4)
  for (let y = 0; y < 40; y++) for (let x = 0; x < 100; x++) {
    const i = (y * 100 + x) * 4
    rgba[i] = rgba[i + 1] = rgba[i + 2] = paint(x, y)
    rgba[i + 3] = 255
  }
  return { width: 100, height: 40, rgba, assetRevision: fractureGeometrySourceInput(scene, profile).maskAssetRevision! }
}

const areas = (generation: ReturnType<typeof prepareFractureGeometry>['generation']) =>
  generation.fragments.map(fragment => fragment.areaPx2).sort((a, b) => a - b)

describe('Mask Map fracture authoring', () => {
  it('applies the exact worker geometry of a soft vertical stroke and saves its image revision', () => {
    const scene = sceneFixture()
    const raster = rasterFixture(scene, x => x === 49 || x === 50 ? 255 : x === 48 || x === 51 ? 140 : 0)
    const input = fractureGeometrySourceInput(scene, settings)
    expect(input.assets.map(asset => asset.id)).toEqual(['paint'])
    const preview = prepareFractureGeometry(structuredClone(input), settings, structuredClone(raster))
    expect(preview).toEqual(prepareFractureGeometry(scene, settings, raster))
    expect(areas(preview.generation)).toEqual([2000, 2000])
    expect(preview.generation.geometryAuthoring?.maskMap?.assetRevision).toBe(raster.assetRevision)
    expect(preview.maskCrackPreview?.flat().every(point => Math.abs(point.y - 105) < 1e-9)).toBe(true)
    for (const fragment of preview.generation.fragments) {
      fragment.geometry.uvs.forEach((value, index) => {
        expect(value).toBeCloseTo(fragment.geometry.positions[index] / (index % 2 === 0 ? 100 : 40), 10)
      })
    }
    const command = makeApplyFractureGeometryCmd(preview, settings)
    const applied = command.execute(scene)
    expect(applied.timelines).toBe(scene.timelines)
    expect(JSON.stringify(applied)).not.toContain('maskCrackPreview')
    expect(parseSceneJson(JSON.stringify(applied), true).physics?.fractureGenerations?.[0]).toEqual(preview.generation)
    expect(command.undo(applied)).toEqual(scene)
  })

  it('maps Flip X in the local footprint and requires a valid bridge for a short gap', () => {
    const scene = sceneFixture()
    const gapped = rasterFixture(scene, (x, y) => (x === 29 || x === 30) && (y < 18 || y >= 20) ? 255 : 0)
    expect(() => prepareFractureGeometry(scene, settings, gapped)).toThrow(/does not split/)
    const maskMap = { ...settings.maskMap!, gapTolerancePx: 5 }
    const bridged = prepareFractureGeometry(scene, { ...settings, maskMap }, gapped)
    const flipped = prepareFractureGeometry(scene,
      { ...settings, maskMap: { ...maskMap, transform: { ...maskMap.transform, flipX: true } } }, gapped)
    expect(areas(flipped.generation)).toEqual([1200, 2800])
    expect(bridged.generation.fragments.some(part => part.boundsPx.maxX === 30)).toBe(true)
    expect(flipped.generation.fragments.some(part => part.boundsPx.maxX === 70)).toBe(true)
    expect(flipped.maskCrackPreview?.flat().every(point => Math.abs(point.y - 135) < 1e-9)).toBe(true)
  })

  it('rejects an outdated image readback and invalidates an existing candidate on a same-ID relink', () => {
    const scene = sceneFixture()
    const raster = rasterFixture(scene, x => x === 49 || x === 50 ? 255 : 0)
    const preview = prepareFractureGeometry(scene, settings, raster)
    const relink = (id: string): ChronoScene => ({
      ...scene, assets: scene.assets.map(asset => asset.id === id ? { ...asset, url: asset.url + '-relinked' } : asset),
    })
    expect(isCurrentFractureGeometry(relink('unbound'), settings, preview)).toBe(true)
    expect(isCurrentFractureGeometry(relink('cracks'), settings, preview)).toBe(false)
    expect(() => prepareFractureGeometry(relink('cracks'), settings, raster)).toThrow(/image changed/)
    expect(() => makeApplyFractureGeometryCmd(preview, settings).execute(relink('cracks'))).toThrow(/changed/)
  })

  it('splits at a branch via a shared node while an additional dangling arm leaves all material covered', () => {
    const source = new FractureSourceRegionCompiler().compile(sceneFixture().layers[0])
    const pieces = splitFractureRegionByCrackPaths(source, [
      [{ x: 0, y: 20 }, { x: 100, y: 20 }],
      [{ x: 50, y: 20 }, { x: 50, y: 40 }],
      [{ x: 75, y: 20 }, { x: 75, y: 5 }],
    ], 'branch')
    expect(pieces.map(piece => piece.areaPx2).sort((a, b) => a - b)).toEqual([1000, 1000, 2000])
  })

  it('partitions into an interior plateau and exterior ring without filling an authored hole', () => {
    const spline = mergeSplineData(createCircleSpline({ radius: 40 }), createCircleSpline({ radius: 5 }))
    spline.fillRule = 'evenodd'
    const region = new FractureSourceRegionCompiler().compile(newSplineLayerFromData(spline))
    const corner = { x: -10, y: -10 }
    const pieces = splitFractureRegionByCrackPaths(region, [[corner, { x: 10, y: -10 },
      { x: 10, y: 10 }, { x: -10, y: 10 }, corner]], 'closed-around-hole')
    expect(pieces).toHaveLength(2)
    expect(pieces.every(item => !containsMesh2DPoint(item.geometry, 0, 0))).toBe(true)
    expect(pieces.reduce((sum, part) => sum + part.areaPx2, 0)).toBeCloseTo(region.areaPx2, 7)
    const inner = pieces.find(item => item.boundsPx.minX === -10)!
    const outerRingIndex = inner.boundaryRings.findIndex(ring => ring.role === 'outer')
    expect(outerRingIndex).toBeGreaterThanOrEqual(0)
    expect(inner.boundaryRings).toHaveLength(2)
    expect(inner.boundaryRings.find(ring => ring.role === 'hole')?.parentIndex).toBe(outerRingIndex)
    expect(inner.areaPx2).toBeCloseTo(400 + region.rings.find(ring => ring.role === 'hole')!.signedDoubleArea / 2, 7)
  })
})
