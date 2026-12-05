import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import type { ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import type { ChronoScene, Layer } from '@/lib/types'
import type { FractureVariableDistribution } from '@/lib/types/fracture'
import {
  fractureGeometrySourceInput, isCurrentFractureGeometry, prepareFractureGeometry, sameFractureGeometrySettings,
  type FractureGeometrySettings,
} from '../FractureGeometryAuthoring'
import { FractureSourceRegionCompiler } from '../FractureSourceRegionCompiler'
import { FractureVariableSeedSampler, normalizeFractureVariableDistribution } from '../FractureVariableDistribution'

const settings = { sourceLayerId: 'panel', seed: 42, fragmentCount: 100, minimumAreaRatio: 0 }
const profile: FractureVariableDistribution = {
  kind: 'variable', schemaVersion: 1, sizing: 'count', minSizePx: 12, maxSizePx: 50,
  guides: [{ helperId: 'left', radiusPx: 100, strength: 1 }, { helperId: 'right', radiusPx: 100, strength: 1 }],
}
const left = { x: 105, y: 120 }, right = { x: 315, y: 120 }

/** An axis-aligned 100,800 px² source, with two known composition-space Point centers. */
function fixture(): ChronoScene {
  const source: Layer = { ...newRectLayer(), id: 'panel', size: { width: 420, height: 240 },
    style: { fill: { type: 'solid', color: '#3869ad' } },
    transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0, rotationDeg: 0 },
  }
  return { ...emptyScene(), layers: [source], editorGuides: { version: 1, guides: [], helpers: [
    { id: 'left', kind: 'point', points: [left] },
    { id: 'right', kind: 'point', points: [right] },
    { id: 'unrelated', kind: 'point', points: [{ x: 500, y: 500 }] },
  ] } }
}

/** Preserve the scene Guide record and replace only the referenced authored helper. */
function editHelper(scene: ChronoScene, id: string, patch: Partial<ViewportHelper>): ChronoScene {
  return { ...scene, editorGuides: { ...scene.editorGuides!, helpers: scene.editorGuides!.helpers!.map(helper =>
    helper.id === id ? { ...helper, ...patch } : helper) } }
}

/** Geometric median for a nonempty independent assertion group. */
function median(values: number[]): number {
  expect(values.length).toBeGreaterThan(3)
  values.sort((a, b) => a - b)
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2
}

describe('Variable fracture distribution', () => {
  it('keeps omitted and explicit Uniform on the legacy random stream and topology hash', () => {
    const source = fixture()
    const fixedCount = { ...settings, fragmentCount: 8 }
    const omitted = prepareFractureGeometry(source, fixedCount)
    expect(prepareFractureGeometry(source, { ...fixedCount, distribution: { kind: 'uniform' } })).toEqual(omitted)
    expect(prepareFractureGeometry(editHelper(source, 'left', { points: [{ x: 22, y: 30 }] }), fixedCount)).toEqual(omitted)
    expect(omitted.generation.seeds.slice(0, 4).map(({ x, y }) => [x, y])).toEqual([
      [40.68669453263283, 35.88013954460621],
      [403.13314623199403, 185.5722556449473],
      [71.04319038335234, 39.46819134056568],
      [231.8850216642022, 102.752930726856],
    ])
    expect(omitted.distributionDiagnostics).toBeUndefined()
    expect(omitted.generation.geometryAuthoring?.distribution).toBeUndefined()
  })

  it('makes both Point neighborhoods finer and conserves the exact source area', () => {
    const source = fixture()
    const guided = { ...settings, distribution: profile }
    const { generation, distributionDiagnostics } = prepareFractureGeometry(source, guided)
    const cells = generation.fragments.map(fragment => ({ area: fragment.areaPx2, site: generation.seeds[fragment.cellIndex] }))
    const distance = (a: typeof left, b: typeof left) => Math.hypot(a.x - b.x, a.y - b.y)
    const nearLeft = median(cells.filter(cell => distance(cell.site, left) < 55).map(cell => cell.area))
    const nearRight = median(cells.filter(cell => distance(cell.site, right) < 55).map(cell => cell.area))
    const outside = median(cells.filter(cell => distance(cell.site, left) >= 100 && distance(cell.site, right) >= 100)
      .map(cell => cell.area))
    expect(nearLeft).toBeLessThan(outside * 0.7)
    expect(nearRight).toBeLessThan(outside * 0.7)
    expect(cells.reduce((sum, cell) => sum + cell.area, 0)).toBeCloseTo(100800, 5)
    expect(distributionDiagnostics).toMatchObject({ requestedSiteCount: 100, siteCount: 100, fragmentCount: 100 })
    expect(distributionDiagnostics!.realizedMinSizePx).toBeLessThan(distributionDiagnostics!.realizedMedianSizePx)
    expect(distributionDiagnostics!.realizedMaxSizePx).toBeGreaterThan(distributionDiagnostics!.realizedMedianSizePx)
  })

  it('uses a six-coefficient comp transform, quadratic default falloff and strongest overlapping guide', () => {
    const scene = fixture()
    const original = scene.layers[0]
    const scaled = { ...scene, layers: [{ ...original,
      transform: { ...original.transform, x: 100, y: 200, scaleX: 2, scaleY: 0.5 } }] }
    const source = editHelper(editHelper(scaled, 'left', { points: [{ x: 100, y: 200 }] }),
      'right', { points: [{ x: 100, y: 200 }] })
    const ramps: FractureVariableDistribution = { ...profile, minSizePx: 10, maxSizePx: 20, guides: [
      { helperId: 'left', radiusPx: 50, strength: 1 },
      { helperId: 'right', radiusPx: 50, strength: 0.6, falloff: 1 },
    ] }
    const snapshot = fractureGeometrySourceInput(source, { ...settings, distribution: ramps }).distributionSnapshot!
    expect(snapshot.localToComposition).toEqual([2, 0, 0, 0.5, 100, 200])
    const sampler = new FractureVariableSeedSampler(new FractureSourceRegionCompiler().compile(source.layers[0]),
      normalizeFractureVariableDistribution(ramps), snapshot, 42)
    expect(sampler.targetSize({ x: 0, y: 0 })).toBe(10)
    // At d=25 comp px, the linear 0.6·0.5 guide wins over quadratic 0.5².
    expect(sampler.targetSize({ x: 12.5, y: 0 })).toBe(17)
    expect(sampler.targetSize({ x: 0, y: 50 })).toBe(17)
    expect(sampler.targetSize({ x: 25, y: 0 })).toBe(20)
    expect(sampler.targetSize({ x: 0, y: 100 })).toBe(20)
  })

  it('keeps high contrast usable when the guides cannot reach the authored minimum', () => {
    const farAway = editHelper(fixture(), 'left', { points: [{ x: 900, y: 400 }] })
    const offSource: FractureVariableDistribution = { ...profile, minSizePx: 1, maxSizePx: 1000,
      guides: [{ helperId: 'left', radiusPx: 50, strength: 1 }] }
    const fixed = { ...settings, fragmentCount: 8, distribution: offSource }
    const count = prepareFractureGeometry(farAway, fixed)
    expect(count.generation.seeds).toHaveLength(8)
    expect(count.distributionDiagnostics?.warnings.join(' ')).not.toMatch(/sampling budget/)
    const sized = prepareFractureGeometry(farAway, { ...fixed, distribution: { ...offSource, sizing: 'targetSize' } })
    // The whole rectangle is outside the radius: L=1000 everywhere and 100800/L² rounds to zero.
    expect(sized.distributionDiagnostics).toMatchObject({ requestedSiteCount: 0, siteCount: 2 })
    const weak = { ...offSource, guides: [{ helperId: 'right', radiusPx: 50, strength: 0.1 }] }
    expect(prepareFractureGeometry(farAway, { ...fixed, distribution: weak }).generation.seeds).toHaveLength(8)
    expect(prepareFractureGeometry(farAway, { ...fixed, distribution: { ...offSource, guides: [] } }).generation.seeds).toHaveLength(8)
  })

  it('derives count from absolute sizes and diagnoses the site and realized-area limits', () => {
    const scene = fixture()
    const sizeSettings = (side: number): FractureGeometrySettings => ({ ...settings, fragmentCount: 8, distribution: {
      ...profile, sizing: 'targetSize', minSizePx: side, maxSizePx: side, guides: [],
    } })
    // A / L²: exactly 28 sites at 60 local px, 7 at 120 local px.
    const finer = prepareFractureGeometry(scene, sizeSettings(60))
    expect(finer.generation.requestedFragmentCount).toBe(28)
    expect(finer.distributionDiagnostics?.requestedSiteCount).toBe(28)
    const differentRememberedCount = { ...sizeSettings(60), fragmentCount: 40 }
    expect(prepareFractureGeometry(scene, differentRememberedCount)).toEqual(finer)
    expect(isCurrentFractureGeometry(scene, differentRememberedCount, finer)).toBe(true)
    expect(prepareFractureGeometry(scene, sizeSettings(120)).distributionDiagnostics?.siteCount).toBe(7)
    const coarse = prepareFractureGeometry(scene, sizeSettings(1000)).distributionDiagnostics!
    expect(coarse).toMatchObject({ requestedSiteCount: 0, siteCount: 2 })
    expect(coarse.warnings.join(' ')).toMatch(/geometry limit.*cannot fit/)
    expect(makeApplyFractureGeometryCmd(finer, sizeSettings(60)).execute(scene).physics?.fractureGenerations?.[0])
      .toEqual(finer.generation)
  })

  it('preserves canonical settings across worker transfer, reorder and portable save with exact stale checks', () => {
    const scene = fixture()
    const guided = { ...settings, fragmentCount: 16, distribution: profile }
    const candidate = prepareFractureGeometry(scene, guided)
    const reordered = { ...guided, distribution: { ...profile, guides: [...profile.guides].reverse() } }
    const workerInput = structuredClone(fractureGeometrySourceInput(scene, reordered))
    expect(JSON.stringify(workerInput)).not.toContain('unrelated')
    expect(prepareFractureGeometry(workerInput, reordered)).toEqual(candidate)
    expect(sameFractureGeometrySettings(reordered, candidate.settings)).toBe(true)
    expect(isCurrentFractureGeometry(editHelper(scene, 'left', { locked: true, hidden: true }), guided, candidate)).toBe(true)
    expect(isCurrentFractureGeometry(editHelper(scene, 'unrelated', { points: [{ x: 5, y: 5 }] }), guided, candidate)).toBe(true)
    expect(isCurrentFractureGeometry(editHelper(scene, 'left', { points: [{ x: 160, y: 120 }] }), guided, candidate)).toBe(false)
    expect(isCurrentFractureGeometry(editHelper(scene, 'left', { kind: 'box' }), guided, candidate)).toBe(false)
    const changedRadius = { ...guided, distribution: { ...profile, guides: [
      { ...profile.guides[0], radiusPx: 150 }, profile.guides[1],
    ] } }
    expect(isCurrentFractureGeometry(scene, changedRadius, candidate)).toBe(false)
    const command = makeApplyFractureGeometryCmd(candidate, guided)
    const applied = command.execute(scene)
    expect(parseSceneJson(JSON.stringify(applied), true).physics?.fractureGenerations?.[0]).toEqual(candidate.generation)
    expect(command.undo(applied)).toEqual(scene)
    expect(() => command.execute(editHelper(scene, 'left', { points: [{ x: 160, y: 120 }] }))).toThrow(/prepare a new preview/i)
  })

  it('varies density without a Point and rejects ambiguous or live guide inputs', () => {
    const original = fixture()
    const unstaged = { ...settings, fragmentCount: 16, distribution: { ...profile, guides: [] } }
    const field = prepareFractureGeometry(original, unstaged)
    expect(prepareFractureGeometry(original, unstaged)).toEqual(field)
    expect(prepareFractureGeometry(original, { ...unstaged, distribution: undefined }).generation.seeds).not.toEqual(field.generation.seeds)
    expect(prepareFractureGeometry(original, { ...unstaged, seed: 44 }).generation.seeds).not.toEqual(field.generation.seeds)
    const invalid = { ...profile, guides: [...profile.guides, profile.guides[0]] }
    expect(() => prepareFractureGeometry(original, { ...settings, distribution: invalid })).toThrow(/unique Point/)
    expect(() => prepareFractureGeometry(editHelper(original, 'right', { kind: 'circle' }),
      { ...settings, distribution: profile })).toThrow(/missing or invalid/)
    const source = original.layers[0]
    const parent: Layer = { ...source, id: 'parent', type: 'group' }
    const movingParent: ChronoScene = { ...original, layers: [parent, { ...source, parentId: parent.id }],
      timelines: [{ ...original.timelines[0], tracks: [{ target: 'layers.parent.transform.x',
        keyframes: [{ timeMs: 0, value: 0, easing: { type: 'linear' }, id: 'move-parent' }] }] }],
    }
    expect(() => prepareFractureGeometry(movingParent, { ...settings, distribution: profile })).toThrow(/ancestor transforms/)
    expect(() => prepareFractureGeometry(movingParent, unstaged)).not.toThrow()
  })
})
