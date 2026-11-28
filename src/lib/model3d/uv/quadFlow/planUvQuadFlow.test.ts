import { describe, expect, it } from 'vitest'
import { newPrimitive } from '../../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot } from '../../modeling/poly/meshSnapshot'
import type { UvPoint } from '../modelUvChannels'
import type { UvPosition } from '../uvProjection'
import { buildUvTopology, uvCornerPointId, uvEdgeId } from '../uvTopology'
import { primitiveUvProjectionFaces, primitiveUvSource } from '../primitiveUvChannels'
import { planUvQuadFlow } from './planUvQuadFlow'

const seed: readonly UvPoint[] = [[.125, .125], [.375, .125], [.375, .375], [.125, .375]]
const options = { activeFace: 'f0', length: 'even', direction: 'all' } as const

/** Independent corner handles let the test start with disconnected UVs. */
function mesh(positions: readonly UvPosition[], polygons: readonly (readonly number[])[], seams: readonly string[] = []) {
  let ordinal = 0
  const faces = polygons.map((vertices, index) => ({
    id: `f${index}`, corners: vertices.map(vertex => ({ id: `c${ordinal++}`, vertexId: `v${vertex}`, position: positions[vertex] })),
  }))
  const points = Object.fromEntries(faces.flatMap(face => face.corners.map(({ id }, i) => [
    id, face.id === 'f0' ? seed[i] : ([seed[i][0] + 2, seed[i][1]] as const),
  ])))
  const topology = buildUvTopology(faces, { id: 'uv_test', name: 'UV0', set: 0, points, seams }, corner => corner.id)
  return { topology, faceIds: Array.from(topology.faces.keys()), pins: {} }
}

describe('Quad Flow', () => {
  const strip = mesh([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [4, 0, 0], [3, 1, 0]],
    [[0, 1, 2, 3], [1, 4, 5, 2]])

  it.each([['even', .625, .625], ['length', 1.125, .875], ['average', 1, 1]] as const)(
    '%s derives a distinct transverse spacing and keeps the seed exactly', (length, bottom, top) => {
      const result = planUvQuadFlow({ ...strip, options: { ...options, length } })
      expect(result.corners).toEqual({ c4: seed[1], c5: [bottom, .125], c6: [top, .375], c7: seed[2] })
      expect(result.faceCount).toBe(2)
      expect(result.cuts).toEqual([])
      expect(strip.topology.faces.get('f0')?.corners.map(corner => corner.uv)).toEqual(seed)
    },
  )

  it('follows the chosen seed axis and rejects hard-pin edits', () => {
    expect(planUvQuadFlow({ ...strip, options: { ...options, direction: 'along' } }).faceCount).toBe(2)
    expect(() => planUvQuadFlow({ ...strip, options: { ...options, direction: 'across' } })).toThrow('chosen direction')
    expect(() => planUvQuadFlow({ ...strip, options, pins: { c5: { uv: [2, .125] } } })).toThrow('hard pin')
    expect(planUvQuadFlow({ ...strip, options, pins: { c5: { uv: [.625, .125] } } }).corners.c5).toEqual([.625, .125])
  })

  it('accepts consistent return paths at a regular four-quad vertex', () => {
    const vertices = Array.from({ length: 9 }, (_, i): UvPosition => [i % 3, Math.floor(i / 3), 0])
    const grid = mesh(vertices, [[0, 1, 4, 3], [1, 2, 5, 4], [3, 4, 7, 6], [4, 5, 8, 7]])
    const full = planUvQuadFlow({ ...grid, options })
    expect(full.faceCount).toBe(4)
    expect(full.corners.c14).toEqual([.625, .625])
    expect(full.corners.c12).toEqual(seed[2])
    expect(planUvQuadFlow({ ...grid, options: { ...options, direction: 'along' } }).faceCount).toBe(2)
  })

  it('diagnoses a closed ring and propagates after marking a seam', () => {
    const ring: UvPosition[] = []
    for (const height of [0, 1]) for (const [x, y] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) ring.push([x, y, height])
    const faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
    expect(() => planUvQuadFlow({ ...mesh(ring, faces), options })).toThrow('closure conflict')
    const seam = uvEdgeId('v0', 'v4')
    const result = planUvQuadFlow({ ...mesh(ring, faces, [seam]), options })
    expect(result.faceCount).toBe(4)
    expect(result.cuts).toEqual([seam])
    expect(result.corners.c13).toEqual([1.125, .125])
    expect(result.corners.c0).toBeUndefined()
  })

  it('diagnoses an interior quad pole and rejects a selected triangle', () => {
    const box = newPrimitive('box', 'quadBox'), mesh = primitiveMeshSnapshot(box.geometry)
    const channel = primitiveUvSource(box, mesh).channels[0]
    const topology = buildUvTopology(primitiveUvProjectionFaces(mesh), channel, corner => uvCornerPointId(channel, corner))
    expect(() => planUvQuadFlow({ topology, faceIds: Array.from(topology.faces.keys()), pins: {}, options })).toThrow(/pole .*3 quads/)
    const triangle = { ...strip.topology.faces.get('f1')!, corners: strip.topology.faces.get('f1')!.corners.slice(0, 3) }
    const mixed = { ...strip.topology, faces: new Map(strip.topology.faces).set('f1', triangle) }
    expect(() => planUvQuadFlow({ ...strip, topology: mixed, options })).toThrow(/Face f1 has 3 corners/)
  })
})
