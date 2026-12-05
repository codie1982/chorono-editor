import { describe, it, expect } from 'vitest'
import { StructuredGridMesh2DGenerator } from '../StructuredGridMesh2DGenerator'
import { MeshComponentSelection } from '../selection/MeshComponentSelection'
import { Matrix2D } from '../../Matrix2D'
import { editMeshTopology, meshFaceFillEdges } from './topologyEdit'
import { Mesh2DTopologyHasher } from '../Mesh2DTopologyHasher'
import { Mesh2DBoundaryRingExtractor } from '../Mesh2DBoundaryRingExtractor'
import {
  makeExecuteModifierStackCmd,
  makeMeshTopologyCmd,
  makeTransformMeshGeometryCmd,
} from '../../../editor/modifiers/commands'
import { emptyScene } from '../../../defaults'
import { newStructuredGridMesh2DLayer } from '../../../registry/definitions/mesh2d/Mesh2DDefinition'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'

const grid = () =>
  new StructuredGridMesh2DGenerator().generate({
    width: 160,
    height: 120,
    columns: 4,
    rows: 3,
    diagonal: 'topLeftToBottomRight',
  })
const model = (g: ReturnType<typeof grid>['geometry']) => new MeshComponentSelection(g, Matrix2D.identity())

describe('Mesh sub-object topology operations', () => {
  it('replays split then vertex move in one stage with independent Undo and portable IDs', () => {
    const mesh = grid(),
      layer = { ...newStructuredGridMesh2DLayer(), mesh2d: mesh },
      scene = { ...emptyScene(), layers: [layer] }
    const edge = model(mesh.geometry).edges.find((e) => e.a === 6 && e.b === 7)!
    const cmd = makeMeshTopologyCmd(scene, layer.id, 'edit', {
      kind: 'splitEdge',
      topologyHash: mesh.geometry.topology.topologyHash,
      ids: [edge.id],
      t: 0.25,
      vertexId: 'new',
    })
    expect(cmd.changes.replacements.edges.get(edge.id)).toHaveLength(2)
    expect(Array.from(cmd.changes.replacements.faces.values()).map((ids) => ids.length)).toEqual([2, 2])
    const split = cmd.execute(scene),
      g = split.layers[0].mesh2d!.geometry
    expect(g.topology.vertexIds).toHaveLength(21)
    expect(model(g).faces.filter((f) => f.kind === 'quad')).toHaveLength(12)
    expect(model(g).faces.filter((f) => f.kind === 'triangle')).toHaveLength(2)
    expect(g.uvs.at(-2)).toBeCloseTo(mesh.geometry.uvs[12] * 0.75 + mesh.geometry.uvs[14] * 0.25)
    const move = makeTransformMeshGeometryCmd(
      split,
      layer.id,
      'edit',
      { x: 1, y: 2, scaleX: 1, scaleY: 1, pivotX: 0, pivotY: 0, rotation: 0 },
      ['new'],
    )
    const moved = move.execute(split),
      restored = parseSceneJson(JSON.stringify(moved))
    expect(moved.layers[0].modifierStack!.modifiers).toHaveLength(1)
    expect(makeExecuteModifierStackCmd(restored, layer.id).execute(restored).layers[0].mesh2d).toEqual(
      moved.layers[0].mesh2d,
    )
    expect(move.undo(moved)).toEqual(split)
    expect(cmd.undo(split)).toEqual(scene)
  })
  it('fills only the removed central quad and rejects incomplete or exterior loops', () => {
    const g = grid().geometry,
      before = model(g),
      face = before.faces[5]
    const del = editMeshTopology(g, { kind: 'deleteFace', ids: [face.id], topologyHash: g.topology.topologyHash })
    const hole = del.geometry,
      boundary = model(hole)
        .edges.filter((e) => face.vertices.includes(e.a) && face.vertices.includes(e.b))
        .map((e) => e.id)
    expect(new Mesh2DBoundaryRingExtractor().extract(hole).filter((r) => r.role === 'hole')).toHaveLength(1)
    const fill = (ids: string[]) =>
      editMeshTopology(hole, { kind: 'fill', ids, topologyHash: hole.topology.topologyHash })
    expect(() => fill(boundary.slice(1))).toThrow(/hole/)
    expect(
      model(fill(boundary).geometry)
        .faces.map((f) => f.id)
        .sort(),
    ).toEqual(before.faces.map((f) => f.id).sort())
    expect(() =>
      editMeshTopology(g, {
        kind: 'deleteFace',
        ids: before.faces.map((f) => f.id),
        topologyHash: g.topology.topologyHash,
      }),
    ).toThrow(/Layer mode/)
  })
  it('flips only an interior triangle pair and preserves all UVs', () => {
    const mesh = grid(),
      topology = { ...mesh.geometry.topology, quadIndices: undefined }
    const g = { ...mesh.geometry, topology: { ...topology, topologyHash: new Mesh2DTopologyHasher().hash(topology) } }
    const before = model(g),
      diagonal = before.edges.find((e) => e.a === 0 && e.b === 6)!
    const flip = (id: string) =>
      editMeshTopology(g, { kind: 'flipEdge', ids: [id], topologyHash: g.topology.topologyHash })
    expect(flip(diagonal.id).geometry.uvs).toEqual(g.uvs)
    expect(flip(diagonal.id).changes.removedEdges).toEqual([diagonal.id])
    expect(() => flip(before.edges.find((e) => e.a === 0 && e.b === 1)!.id)).toThrow(/adjacent/)
  })
  it('resolves every selected adjacent face of one hole and rejects partial or ambiguous coverage', () => {
    const g = new StructuredGridMesh2DGenerator().generate({ width: 240, height: 120, columns: 6, rows: 3 }).geometry
    const faces = model(g).faces
    const holes = [faces[7], faces[10]]
    const deleted = editMeshTopology(g, { kind: 'deleteFace', ids: holes.map(face => face.id), topologyHash: g.topology.topologyHash }).geometry
    const neighbors = (i: number) => [i - 6, i - 1, i + 1, i + 6].map(index => faces[index].id)
    const first = neighbors(7), second = neighbors(10)
    expect(() => meshFaceFillEdges(deleted, first.slice(1))).toThrow(/complete hole/)
    expect(() => meshFaceFillEdges(deleted, [...first, ...second])).toThrow(/just one hole/)
    expect(() => meshFaceFillEdges(deleted, [holes[0].id])).toThrow(/no longer exists/)
    const ids = meshFaceFillEdges(deleted, first)
    expect(ids).toHaveLength(4)
    const filled = editMeshTopology(deleted, { kind: 'fill', ids, topologyHash: deleted.topology.topologyHash }).geometry
    expect(model(filled).faces.map(face => face.id).sort()).toEqual(faces.filter(face => face.id !== holes[1].id).map(face => face.id).sort())
    expect(filled.uvs).toEqual(g.uvs)
  })
})

it('refuses locks and stale targets without changing topology or bound data', () => {
  const mesh = grid(),
    layer = { ...newStructuredGridMesh2DLayer(), mesh2d: mesh },
    scene = { ...emptyScene(), layers: [layer] }
  const action = {
    kind: 'deleteFace' as const,
    topologyHash: mesh.geometry.topology.topologyHash,
    ids: [model(mesh.geometry).faces[5].id],
  }
  expect(() =>
    makeMeshTopologyCmd({ ...scene, layers: [{ ...layer, locked: true }] }, layer.id, 'edit', action),
  ).toThrow(/unlocked/)
  const pins = {
    schemaVersion: 1 as const,
    topologyHash: action.topologyHash,
    vertexIds: [mesh.geometry.topology.vertexIds[0]],
  }
  expect(() =>
    makeMeshTopologyCmd({ ...scene, layers: [{ ...layer, mesh2d: { ...mesh, pins } }] }, layer.id, 'edit', action),
  ).toThrow(/pins/)
  expect(() => makeMeshTopologyCmd(scene, layer.id, 'edit', { ...action, topologyHash: 'stale' })).toThrow(/changed/)
})

it('fills a selected hole around a material island and leaves other holes open', () => {
  const g = new StructuredGridMesh2DGenerator().generate({ width: 180, height: 140, columns: 9, rows: 7 }).geometry
  const faces = model(g).faces
  const ids = faces
    .filter((_, i) => {
      const x = i % 9,
        y = Math.floor(i / 9)
      return (x === 7 && y === 3) || (x >= 1 && x <= 5 && y >= 1 && y <= 5 && (x !== 3 || y !== 3))
    })
    .map((f) => f.id)
  const cut = editMeshTopology(g, { kind: 'deleteFace', ids, topologyHash: g.topology.topologyHash }).geometry
  const rings = new Mesh2DBoundaryRingExtractor().extract(cut),
    ring = rings.find((r) => r.role === 'hole' && r.vertexIndices.length > 4)!
  const edges = ring.vertexIndices.map((a, i) => {
    const b = ring.vertexIndices[(i + 1) % ring.vertexIndices.length]
    return JSON.stringify([cut.topology.vertexIds[Math.min(a, b)], cut.topology.vertexIds[Math.max(a, b)]])
  })
  const filled = editMeshTopology(cut, { kind: 'fill', ids: edges, topologyHash: cut.topology.topologyHash }).geometry
  expect(new Mesh2DBoundaryRingExtractor().extract(filled).filter((r) => r.role === 'hole')).toHaveLength(1)
  const selection = model(filled)
  expect(selection.pick('face', { x: 150, y: 70 }, 0)).toBeNull()
  expect(selection.pick('face', { x: 70, y: 70 }, 0)).toBe(faces[30].id)
})

it.each(['splitEdge', 'deleteFace', 'fill', 'flipEdge'] as const)(
  '%s round-trips the exact connectivity and UVs through history and portable stack execution',
  (kind) => {
    const mesh = grid()
    let geometry = mesh.geometry
    const face = model(geometry).faces[5]
    let ids = [face.id]
    if (kind === 'fill') {
      geometry = editMeshTopology(geometry, {
        kind: 'deleteFace',
        ids,
        topologyHash: geometry.topology.topologyHash,
      }).geometry
      ids = model(geometry)
        .edges.filter((e) => face.vertices.includes(e.a) && face.vertices.includes(e.b))
        .map((e) => e.id)
    } else if (kind === 'flipEdge') {
      const topology = { ...geometry.topology, quadIndices: undefined }
      geometry = { ...geometry, topology: { ...topology, topologyHash: new Mesh2DTopologyHasher().hash(topology) } }
      ids = [model(geometry).edges.find((e) => e.a === 0 && e.b === 6)!.id]
    } else if (kind === 'splitEdge') ids = [model(geometry).edges[0].id]
    const layer = {
      ...newStructuredGridMesh2DLayer(),
      mesh2d: { ...mesh, source: { kind: 'authored' as const, schemaVersion: 1 as const }, geometry },
    }
    const scene = { ...emptyScene(), layers: [layer] }
    const command = makeMeshTopologyCmd(scene, layer.id, 'mesh-edit', {
      kind,
      ids,
      topologyHash: geometry.topology.topologyHash,
      ...(kind === 'splitEdge' ? { t: 0.25, vertexId: 'inserted' } : {}),
    })
    const after = command.execute(scene)
    expect(command.execute(command.undo(after))).toEqual(after)
    const reopened = parseSceneJson(JSON.stringify(after), true)
    const replayed = makeExecuteModifierStackCmd(reopened, layer.id).execute(reopened)
    expect(replayed.layers[0].mesh2d!.geometry).toEqual(after.layers[0].mesh2d!.geometry)
    expect(replayed.layers[0].transform).toEqual(layer.transform)
    expect(replayed.layers[0].modifierStack?.modifiers.map((record) => record.type)).toEqual(['meshTransform'])
  },
)

describe('Mesh vertex operations', () => {
  it('averages separate groups in local pixels and remaps selections to kept stable IDs', () => {
    const g = grid().geometry
    const ids = [g.topology.vertexIds[19], g.topology.vertexIds[1], g.topology.vertexIds[18], g.topology.vertexIds[0]]
    const result = editMeshTopology(g, { kind: 'weldVertices', ids, topologyHash: g.topology.topologyHash, tolerance: 41 })
    const points = result.geometry.topology.vertexIds
    expect(points).toHaveLength(g.topology.vertexIds.length - 2)
    expect(result.changes.replacements.vertices.get(ids[1])).toEqual([ids[3]])
    expect(result.changes.replacements.vertices.get(ids[0])).toEqual([ids[2]])
    expect(result.geometry.positions.slice(points.indexOf(ids[3]) * 2, points.indexOf(ids[3]) * 2 + 2))
      .toEqual([20, 0])
    expect(result.geometry.positions.slice(points.indexOf(ids[2]) * 2, points.indexOf(ids[2]) * 2 + 2))
      .toEqual([140, 120])
    expect(() => editMeshTopology(g, { kind: 'weldVertices', ids, topologyHash: g.topology.topologyHash, tolerance: 39 }))
      .toThrow(/within the Weld distance/)
  })

  it('preserves the picked Target Weld position and UV, independent of vertex order', () => {
    const g = grid().geometry
    const [moving, target] = g.topology.vertexIds
    const result = editMeshTopology(g, { kind: 'targetWeld', ids: [moving, target], topologyHash: g.topology.topologyHash })
    const kept = result.geometry.topology.vertexIds.indexOf(target)
    expect(result.changes.replacements.vertices.get(moving)).toEqual([target])
    expect(result.geometry.positions.slice(kept * 2, kept * 2 + 2)).toEqual([40, 0])
    expect(result.geometry.uvs.slice(kept * 2, kept * 2 + 2)).toEqual([0.25, 0])
  })

  it('rejects coincident vertices with incompatible UVs at a disconnected seam', () => {
    const topology = { schemaVersion: 1 as const, vertexIds: ['a', 'b', 'c', 'd', 'e', 'f'],
      triangleIndices: [0, 1, 2, 3, 4, 5] }
    const geometry = {
      ...grid().geometry,
      topology: { ...topology, topologyHash: new Mesh2DTopologyHasher().hash(topology) },
      positions: [0, 0, 40, 0, 0, 40, 40, 0, 80, 0, 40, 40],
      uvs: [0, 0, .5, 0, 0, 1, .8, 0, 1, 0, .8, 1],
    }
    const original = structuredClone(geometry)
    const selection = { ids: ['b', 'd'], topologyHash: geometry.topology.topologyHash }
    expect(() => editMeshTopology(geometry, { ...selection, kind: 'weldVertices', tolerance: 0 })).toThrow(/different UVs/)
    expect(() => editMeshTopology(geometry, { ...selection, kind: 'targetWeld' })).toThrow(/different UVs/)
    expect(geometry).toEqual(original)
  })

  it('adds the extruded silhouette and extends its affine UV field', () => {
    const mesh = new StructuredGridMesh2DGenerator().generate({ width: 40, height: 40, columns: 1, rows: 1 })
    const g = mesh.geometry
    const edited = editMeshTopology(g, {
      kind: 'extrudeVertex', ids: [g.topology.vertexIds[0]], topologyHash: g.topology.topologyHash,
      distance: Math.SQRT2 * 5, vertexId: 'tip',
    })
    expect(edited.changes.addedVertices).toEqual(['tip'])
    expect(edited.geometry.positions.slice(-2)).toEqual([-5, -5])
    expect(edited.geometry.uvs.slice(-2)).toEqual([-0.125, -0.125])
    expect(renderedArea(edited.geometry)).toBeCloseTo(1800)
  })

  it('clips the corner without changing its UV interpolation and replays through portable save and Undo', () => {
    const mesh = new StructuredGridMesh2DGenerator().generate({ width: 40, height: 40, columns: 1, rows: 1 })
    const layer = { ...newStructuredGridMesh2DLayer(), mesh2d: mesh }, scene = { ...emptyScene(), layers: [layer] }, g = mesh.geometry
    const edit = {
      kind: 'chamferVertex' as const, ids: [g.topology.vertexIds[0]], topologyHash: g.topology.topologyHash,
      distance: 10, vertexId: 'corner',
    }
    const command = makeMeshTopologyCmd(scene, layer.id, 'edit', edit)
    const after = command.execute(scene), geometry = after.layers[0].mesh2d!.geometry
    expect(renderedArea(geometry)).toBeCloseTo(1550)
    expect(command.changes.addedVertices).toHaveLength(3)
    expect(command.changes.replacements.vertices.get(edit.ids[0])).toEqual(command.changes.addedVertices)
    command.changes.addedVertices.forEach(id => {
      const offset = geometry.topology.vertexIds.indexOf(id) * 2
      expect(geometry.positions[offset] + geometry.positions[offset + 1]).toBeCloseTo(10)
      expect(geometry.uvs[offset]).toBeCloseTo(geometry.positions[offset] / 40)
      expect(geometry.uvs[offset + 1]).toBeCloseTo(geometry.positions[offset + 1] / 40)
    })
    const restored = parseSceneJson(JSON.stringify(after))
    expect(makeExecuteModifierStackCmd(restored, layer.id).execute(restored).layers[0].mesh2d?.geometry).toEqual(geometry)
    expect(command.undo(after)).toBe(scene)
    expect(() => editMeshTopology(g, { ...edit, distance: 40 })).toThrow(/adjacent edge/)
  })
})

/** Independent triangle-area oracle in local square pixels. */
function renderedArea(geometry: ReturnType<typeof grid>['geometry']) {
  const { positions: xy, topology: { triangleIndices: indices } } = geometry
  let area = 0
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3).map(index => 2 * index)
    area += ((xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) - (xy[b + 1] - xy[a + 1]) * (xy[c] - xy[a])) / 2
  }
  return area
}
