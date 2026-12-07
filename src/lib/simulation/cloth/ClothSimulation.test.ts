import { describe, expect, it } from 'vitest'
import { Mesh2DTopologyHasher, StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d'
import type { Mesh2DGeometry, Mesh2DGridDiagonal } from '@/lib/types/mesh2d'
import { simulatePhysicsCloth, type ClothSimulationInput } from './ClothSimulation'
import { compileClothTopology } from './ClothTopology'

const generator = new StructuredGridMesh2DGenerator()
const hasher = new Mesh2DTopologyHasher()
const material = { surfaceDensityKgPerSquareMeter: 1, stretchCompliance: .01, shearCompliance: .02, bendCompliance: .04 }
const identity = [1, 0, 0, 1, 0, 0] as const
const authored = { kind: 'authored', schemaVersion: 1 } as const

/** Reuse the actual Mesh2D generator for physical source profiles. */
function grid(columns: number, rows: number, diagonal: Mesh2DGridDiagonal = 'topLeftToBottomRight') {
  return generator.generate({ width: 100, height: 100, columns, rows, diagonal })
}

/** Build metre-space test input before any solver is constructed. */
function topology(geometry: Mesh2DGeometry, meshSource: ClothSimulationInput['meshSource'], pins: readonly string[] = []) {
  return compileClothTopology({ geometry, meshSource, cloth: material, pinVertexIds: pins,
    restPositionsMeters: Float64Array.from(geometry.positions, coordinate => coordinate / 100) })
}

/** Stable analytic source, with independent gravity/wind/pose overrides. */
function recipe(overrides: Partial<ClothSimulationInput> = {}): ClothSimulationInput {
  const mesh = grid(2, 2)
  return {
    geometry: mesh.geometry, meshSource: mesh.source, pinVertexIds: [],
    localToWorld: identity, worldToLocal: identity, scale: 1, colliders: [], accelerations: [],
    cloth: { ...material, schemaVersion: 1, id: 'fixture-cloth', layerId: 'fixture-mesh',
      iterations: 22, dampingPerSecond: 0, collisionRadiusPx: 0 },
    world: { timelineId: 'main', startTimeMs: 0, durationMs: 500, stepHz: 120, sampleFps: 30,
      pixelsPerMeter: 100, gravityX: 0, gravityY: 4 },
    ...overrides,
  }
}

/** Read a packed baked vertex without interpretation or live rendering. */
function point(samples: Float32Array, geometry: Mesh2DGeometry, sample: number, vertex: number): [number, number] {
  const offset = sample * geometry.positions.length + vertex * 2
  return [samples[offset], samples[offset + 1]]
}

describe('planar cloth constraints against authoritative Mesh2D', () => {
  it('has 12 stretch, 8 shear and 6 bend pairs for either grid diagonal', () => {
    const first = grid(2, 2)
    const alternate = grid(2, 2, 'topRightToBottomLeft')
    const explicit = topology(first.geometry, first.source)
    const opposing = topology(alternate.geometry, alternate.source)
    expect(explicit.stretch).toHaveLength(12)
    expect(explicit.shear).toHaveLength(8)
    expect(explicit.bend).toHaveLength(6)
    expect(opposing.stretch).toEqual(explicit.stretch)
    expect(opposing.shear).toEqual(explicit.shear)
    expect(opposing.bend).toEqual(explicit.bend)
    const { quadIndices: _quads, ...legacyTopology } = alternate.geometry.topology
    const legacy = { ...alternate.geometry, topology: { ...legacyTopology, topologyHash: hasher.hash(legacyTopology) } }
    expect(topology(legacy, alternate.source)).toEqual(opposing)
    expect(explicit.massesKg.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 12)
  })

  it('lumps each triangle mass onto its authored vertices and preserves the binary pin index', () => {
    const mesh = grid(1, 1)
    const physical = topology(mesh.geometry, mesh.source, ['grid:0:1'])
    const expected = [1 / 3, 1 / 6, 1 / 6, 1 / 3]
    physical.massesKg.forEach((mass, index) => expect(mass).toBeCloseTo(expected[index], 12))
    expect(physical.pinIndices).toEqual([1])
    expect(Array.from(physical.inverseMasses)).toEqual([3, 0, 6, 3])
    expect(() => topology(mesh.geometry, mesh.source, ['stale'])).toThrow(/pins.*vertex ids/)
  })

  it('uses the opposing interior shear chord for authored triangles with no logical quad', () => {
    const { geometry } = grid(1, 1)
    const { quadIndices: _quads, ...triangles } = geometry.topology
    const physical = topology({ ...geometry, topology: { ...triangles, topologyHash: hasher.hash(triangles) } }, authored)
    expect(physical.stretch).toHaveLength(5)
    expect(physical.shear).toMatchObject([{ a: 1, b: 2, complianceMetersPerNewton: material.shearCompliance }])
    expect(physical.shear[0].restLengthMeters).toBeCloseTo(Math.sqrt(2), 12)
    expect(physical.bend).toHaveLength(0)
  })

  it('diagnoses a duplicated UV seam and preserves separate vertex arrays', () => {
    const topologyData = { schemaVersion: 1 as const, vertexIds: ['a', 'b', 'c', 'a-uv', 'c-uv', 'd'],
      triangleIndices: [0, 1, 2, 3, 4, 5] }
    const seam = { positions: [0, 0, 100, 0, 100, 100, 0, 0, 100, 100, 0, 100],
      uvs: [0, 0, .5, 0, .5, 1, .5, 0, 1, 1, .5, 1],
      topology: { ...topologyData, topologyHash: hasher.hash(topologyData) } }
    const before = structuredClone(seam)
    expect(() => topology(seam, authored)).toThrow(/coincident boundary edges/)
    expect(seam).toEqual(before)
  })

  it('rejects an isolated authored vertex before division by its zero area', () => {
    const mesh = grid(1, 1)
    const unused = { ...mesh.geometry.topology, vertexIds: [...mesh.geometry.topology.vertexIds, 'orphan'] }
    const isolated = { positions: [...mesh.geometry.positions, 20, 20], uvs: [...mesh.geometry.uvs, .2, .2],
      topology: { ...unused, topologyHash: hasher.hash(unused) } }
    expect(() => topology(isolated, authored)).toThrow(/not referenced by any triangle/)
  })
})

describe('fixed-step planar cloth samples', () => {
  it('matches independent free fall in a rotated scale-2 frame and preserves all UVs', async () => {
    const input = recipe({ localToWorld: [0, 2, -2, 0, 210, 45], worldToLocal: [0, -.5, .5, 0, -22.5, 105], scale: 2 })
    const before = structuredClone(input.geometry)
    const first = await simulatePhysicsCloth(input)
    const second = await simulatePhysicsCloth(input)
    expect(first.positions).toEqual(second.positions)
    const displacementX = 4 * (1 / 120) ** 2 * 60 * 61 / 2 * 100 / 2
    input.geometry.topology.vertexIds.forEach((_, vertex) => {
      const rest = point(first.positions, input.geometry, 0, vertex)
      const end = point(first.positions, input.geometry, 15, vertex)
      expect(rest[0]).toBe(input.geometry.positions[vertex * 2])
      expect(end[0] - rest[0]).toBeCloseTo(displacementX, 5)
      expect(end[1]).toBeCloseTo(rest[1], 7)
    })
    expect(first.maxStretchErrorMeters).toBeLessThan(1e-11)
    expect(first.peakInvertedTriangleCount).toBe(0)
    expect(input.geometry).toEqual(before)
  })

  it('keeps linked pins separated by their authored offset across a nonzero bake start', async () => {
    const base = recipe()
    const input = recipe({ pinVertexIds: ['grid:0:0', 'grid:0:2'],
      world: { ...base.world, startTimeMs: 200, durationMs: 600 },
      pinMotion: { layerId: 'hanger', anchorPx: { x: 25, y: 11 },
        motion: { x: 10, y: 50, rotationDeg: 0, tracks: [{ target: 'layers.hanger.transform.x', keyframes: [
          { id: 'start', timeMs: 0, value: 10, easing: { type: 'linear' } },
          { id: 'end', timeMs: 1000, value: 100, easing: { type: 'linear' } },
        ] }] } },
    })
    const result = await simulatePhysicsCloth(input)
    expect(point(result.positions, input.geometry, 0, 0)).toEqual([0, 0])
    expect(point(result.positions, input.geometry, 0, 2)).toEqual([100, 0])
    expect(point(result.positions, input.geometry, 18, 0)).toEqual([54, 0])
    expect(point(result.positions, input.geometry, 18, 2)).toEqual([154, 0])
  })

  it('holds two fixed corners while shared Wind deforms a sheet against radius-aware Ground', async () => {
    const mesh = generator.generate({ width: 160, height: 100, columns: 8, rows: 5 })
    const input = recipe({ geometry: mesh.geometry, meshSource: mesh.source,
      pinVertexIds: ['grid:0:0', 'grid:0:8'],
      colliders: [{ kind: 'box', centerMeters: { x: .8, y: 1.22 }, halfExtentMeters: { x: 2, y: .1 }, angleRadians: 0 }],
      accelerations: [{ id: 'wind', kind: 'wind', acceleration: { x: 3, y: 0 }, originMeters: { x: 0, y: 0 } }],
    })
    const result = await simulatePhysicsCloth({
      ...input, world: { ...input.world, durationMs: 1200, gravityY: 9.81 },
      cloth: { ...input.cloth, dampingPerSecond: 2, collisionRadiusPx: 2 },
    })
    let maxX = -Infinity, maxY = -Infinity
    for (let i = 0; i < result.positions.length; i += 2) {
      maxX = Math.max(maxX, result.positions[i])
      maxY = Math.max(maxY, result.positions[i + 1])
    }
    expect(maxX).toBeGreaterThan(165)
    // Ground top=112px and a node radius=2px give a maximum centre y of 110px.
    expect(maxY).toBeCloseTo(110, 6)
    expect(result.maxPenetrationMeters).toBeLessThan(1e-8)
    expect(result.peakInvertedTriangleCount).toBe(0)
    expect(result.maxStretchErrorMeters).toBeLessThan(.06)
    for (let sample = 0; sample <= 36; sample++) {
      expect(point(result.positions, mesh.geometry, sample, 0)).toEqual([0, 0])
      expect(point(result.positions, mesh.geometry, sample, 8)).toEqual([160, 0])
    }
  })

  it('scales a local collision radius with the cloth frame', async () => {
    const base = recipe()
    const input = recipe({ scale: 2, localToWorld: [2, 0, 0, 2, 0, 0], worldToLocal: [.5, 0, 0, .5, 0, 0],
      cloth: { ...base.cloth, collisionRadiusPx: 5 },
      colliders: [{ kind: 'box', centerMeters: { x: 1, y: 2.3 }, halfExtentMeters: { x: 3, y: .1 }, angleRadians: 0 }],
    })
    const result = await simulatePhysicsCloth(input)
    const maxY = result.positions.reduce((maximum, y, i) => i % 2 ? Math.max(maximum, y) : maximum, -Infinity)
    // A 5px local radius makes 0.1m at 2× / 100ppm. The ground starts at 2.2m.
    expect(maxY).toBeCloseTo(105, 5)
    expect(result.maxPenetrationMeters).toBeLessThan(1e-8)
  })

  it('reports cancellation without installing a partial mesh sample', async () => {
    const controller = new AbortController()
    const input = recipe()
    await expect(simulatePhysicsCloth({ ...input, world: { ...input.world, durationMs: 1000 } },
      { signal: controller.signal, onProgress: () => controller.abort() })).rejects.toMatchObject({ name: 'AbortError' })
  })
})
