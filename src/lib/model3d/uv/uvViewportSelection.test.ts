import { expect, it } from 'vitest'
import type { SelectionRegion } from '../../selection/selectionGesture'
import type { ModelUvScreenFace } from '../inspection/modelUvLayout'
import type { ModelUvChannel, UvPoint } from './modelUvChannels'
import { pickUvViewportComponent, uvViewportComponentsInRegion } from './uvViewportSelection'
import { buildUvTopology, uvCornerPointId, type UvMeshFace } from './uvTopology'

const coordinates: readonly UvPoint[] = [[0, 0], [1, 0], [1, 1], [0, 1]]
const mesh: readonly UvMeshFace[] = [[0, 1, 2], [0, 2, 3]].map((indices, face) => ({
  id: `f${face}`,
  corners: indices.map((vertex, corner) => ({
    id: `c${face * 3 + corner}`, vertexId: `v${vertex}`, position: [...coordinates[vertex], 0],
  })),
}))
const channel: ModelUvChannel = {
  id: 'uv_fixture', name: 'UV0', set: 0, points: Object.fromEntries(coordinates.map((point, index) => [`p${index}`, point])),
}
const topology = buildUvTopology(mesh, channel, corner => uvCornerPointId(channel, corner))
const projected: readonly ModelUvScreenFace[] = mesh.map(({ id, corners }) => ({
  id, corners: corners.map(corner => ({ id: corner.id, x: corner.position[0] * 100, y: 100 - corner.position[1] * 100 })),
}))

it('maps box and circle selection to exact UV IDs with separate window and crossing semantics', () => {
  const lowerRight: SelectionRegion = { kind: 'box', x: 90, y: 90, w: 20, h: 20 }
  for (const containment of ['inside', 'touching'] as const) {
    expect(uvViewportComponentsInRegion(topology, 'point', projected, lowerRight, containment)).toEqual(new Set(['p1']))
  }
  expect(uvViewportComponentsInRegion(topology, 'edge', projected, lowerRight, 'touching')).toEqual(new Set(['v0_v1', 'v1_v2']))
  expect(uvViewportComponentsInRegion(topology, 'edge', projected, lowerRight, 'inside')).toEqual(new Set())
  const center: SelectionRegion = { kind: 'circle', cx: 65, cy: 65, r: 4 }
  expect(uvViewportComponentsInRegion(topology, 'face', projected, center, 'touching')).toEqual(new Set(['f0']))
  expect(uvViewportComponentsInRegion(topology, 'face', projected, center, 'inside')).toEqual(new Set())
})

it('keeps complete-island window selection and excludes unsupported projected faces', () => {
  const lasso: SelectionRegion = { kind: 'lasso', points: [{ x: -4, y: 104 }, { x: 104, y: 104 }, { x: 104, y: -4 }] }
  expect(uvViewportComponentsInRegion(topology, 'face', projected, lasso, 'inside')).toEqual(new Set(['f0']))
  expect(uvViewportComponentsInRegion(topology, 'island', projected, lasso, 'inside')).toEqual(new Set())
  expect(uvViewportComponentsInRegion(topology, 'island', projected, lasso, 'touching')).toEqual(new Set(['i0']))
  const flipped = { ...projected[1], corners: projected[1].corners.map(corner => ({ ...corner, x: 100 - corner.x })) }
  const mismatched = { ...projected[0], corners: projected[0].corners.map(corner => ({ ...corner, id: 'stale' })) }
  const all: SelectionRegion = { kind: 'box', x: -5, y: -5, w: 110, h: 110 }
  expect(uvViewportComponentsInRegion(topology, 'face', [flipped, mismatched], all, 'touching')).toEqual(new Set())
  expect(pickUvViewportComponent(topology, 'point', 'f0', projected[0], 100, 100)).toBe('p1')
  expect(pickUvViewportComponent(topology, 'face', 'stale', undefined, 100, 100)).toBeUndefined()
})
