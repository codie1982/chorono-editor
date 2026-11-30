import { Matrix4 } from 'three'
import { describe, expect, it } from 'vitest'
import { defaultUvProjectionFrame, projectUvInFrame } from './uvProjectionFrame'
import type { UvProjectionFace, UvPosition } from './uvProjection'

const corners: readonly UvPosition[] = [[-.5, -.5, 0], [.5, -.5, 0], [.5, .5, 0], [-.5, .5, 0]]
const faces: readonly UvProjectionFace[] = [{ id: 'f0', corners: corners.map((position, i) => ({ id: `c${i}`, position })) }]
const selected = new Set(['f0'])

describe('UV projection framing', () => {
  it('preserves square texels in a rectangular texture', () => {
    const uv = projectUvInFrame(faces, selected, { kind: 'planar', axis: 'z' }, { ...defaultUvProjectionFrame, aspect: [2048, 1024] })
    expect(uv.c0).toEqual([.25, 0])
    expect(uv.c2).toEqual([.75, 1])
  })

  it('projects world axes from the mesh transform and honors the rotated, offset gizmo', () => {
    const world = new Matrix4().makeRotationY(Math.PI / 2).setPosition(2, 0, 0).toArray()
    expect(() => projectUvInFrame(faces, selected, { kind: 'planar', axis: 'z' }, { ...defaultUvProjectionFrame, space: 'world' }, world))
      .toThrow('edge-on')
    const uv = projectUvInFrame(faces, selected, { kind: 'planar', axis: 'x' }, { ...defaultUvProjectionFrame, space: 'world' }, world)
    expect(uv.c0).toEqual([0, 0])
    const gizmo = projectUvInFrame(faces, selected, { kind: 'planar', axis: 'z' }, {
      ...defaultUvProjectionFrame, space: 'gizmo', origin: { x: 2, y: .25, z: 0 }, rotation: { x: 0, y: 90, z: 0 }, size: 2,
    }, world)
    expect(gizmo.c0).toEqual([.25, .125])
    expect(gizmo.c2).toEqual([.75, .625])
  })
})
