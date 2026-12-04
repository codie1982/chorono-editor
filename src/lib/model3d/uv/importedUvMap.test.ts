import { BufferGeometry, Float32BufferAttribute } from 'three'
import { describe, expect, it } from 'vitest'
import { evaluatedImportedUvChannels } from '../resources/readModelUvLayouts'
import type { ImportedUvMesh, ImportedUvSource } from './importedUvChannels'
import { defaultUvProjectionFrame } from './uvProjectionFrame'
import { uvGizmoViewportSpace } from './uvGizmoViewportSpace'

describe('revision-bound imported UVW Map', () => {
  it('evaluates a sparse mapping without baking it into the input or borrowing a different channel', () => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0], 3))
    const mesh: ImportedUvMesh = { id: 'g0', uvSets: [0, 1], vertexCount: 3, triangleCount: 1 }
    const channels = [0, 1].map(set => ({ id: `uv_source${set}`, name: `UV${set}`, set, sourceSet: set, points: {} }))
    const source: ImportedUvSource = { version: 1, channels, maps: [{
      id: 'uvw_test', enabled: true, settings: {
        channelId: 'uv_source1', mapping: { kind: 'planar', axis: 'z' },
        frame: { ...defaultUvProjectionFrame, space: 'gizmo', size: 2, offset: [.25, 0] },
      },
    }] }
    const output = evaluatedImportedUvChannels(geometry, mesh, source)
    expect(output[0]).toBe(channels[0])
    expect(output[1].corners).toEqual({ c0: [.25, 0], c1: [1.25, 0], c2: [.25, 1] })
    expect(source.channels[1].corners).toBeUndefined()
    expect(evaluatedImportedUvChannels(geometry, mesh, source)).toBe(output)
    expect(evaluatedImportedUvChannels(geometry, mesh, { ...source, maps: [{ ...source.maps![0], enabled: false }] })).toBe(channels)
    geometry.dispose()
  })

  it('projects handles in world space and puts dragged points back into the owning frame', () => {
    const space = uvGizmoViewportSpace([2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 1, 4, 9, 1])!
    expect(space.toWorld({ x: 1, y: 2, z: 3 })).toEqual({ x: 3, y: 10, z: 21 })
    const owner = space.toOwner({ x: 3, y: 10, z: 21 })
    expect(owner.x).toBeCloseTo(1)
    expect(owner.y).toBeCloseTo(2)
    expect(owner.z).toBeCloseTo(3)
  })
})
