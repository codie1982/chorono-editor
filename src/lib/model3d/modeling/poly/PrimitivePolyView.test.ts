import { describe, expect, it } from 'vitest'
import { Mesh, MeshBasicMaterial, OrthographicCamera, PerspectiveCamera } from 'three'
import { indexedMeshSnapshot, primitiveMeshSnapshot } from './meshSnapshot'
import { PrimitivePolyView } from './PrimitivePolyView'
import { primitiveRenderGeometry } from './PrimitiveRenderGeometry'

describe('poly picking in inspection projections', () => {
  const mesh = primitiveMeshSnapshot({ kind: 'box', width: 1, height: 1, depth: 1 })
  const object = new Mesh(primitiveRenderGeometry(mesh), new MeshBasicMaterial())
  it.each(['perspective', 'orthographic'] as const)('%s selects authored faces and vertices', projection => {
    const camera = projection === 'perspective' ? new PerspectiveCamera(45, 4 / 3, .01, 100)
      : new OrthographicCamera(-2, 2, 1.5, -1.5, .01, 100)
    camera.position.set(0, 0, 3); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true)
    const view = new PrimitivePolyView(object, camera, mesh, 400, 300)
    expect(view.pick('polygon', 200, 150)).toBe('f0')
    expect(view.pick('element', 200, 150)).toBe('f0')
    const corner = view.project().vertices.v6
    expect(view.pick('vertex', corner.x, corner.y)).toBe('v6')
  })

  it('uses projected component geometry and X-ray depth policy for region selection', () => {
    const camera = new OrthographicCamera(-2, 2, 1.5, -1.5, .01, 100)
    camera.position.set(0, 0, 3)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    const view = new PrimitivePolyView(object, camera, mesh, 400, 300)
    const xray = new PrimitivePolyView(object, camera, mesh, 400, 300, true)
    const box = { kind: 'box', x: 146, y: 96, w: 108, h: 108 } as const
    expect(view.selectRegion('vertex', box, 'inside')).toHaveLength(4)
    expect(xray.selectRegion('vertex', box, 'inside')).toHaveLength(8)
    const edge = { kind: 'circle', cx: 200, cy: 100, r: 10 } as const
    expect(view.selectRegion('edge', edge, 'touching')).toHaveLength(1)
    expect(view.selectRegion('edge', edge, 'inside')).toEqual([])
    const face = { kind: 'lasso', points: [{ x: 180, y: 130 }, { x: 220, y: 130 }, { x: 200, y: 175 }] } as const
    expect(view.selectRegion('polygon', { ...face, points: [...face.points] }, 'touching')).toEqual(['f0'])
    expect(view.selectRegion('polygon', { ...face, points: [...face.points] }, 'inside')).toEqual([])
    expect(view.selectRegion('border', box, 'touching')).toEqual([])
  })

  it.each(['perspective', 'orthographic'] as const)('%s keeps facing and occlusion independent', projection => {
    const camera = projection === 'perspective' ? new PerspectiveCamera(45, 4 / 3, .01, 100)
      : new OrthographicCamera(-2, 2, 1.5, -1.5, .01, 100)
    camera.position.set(0, 0, 3); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true)
    const positions = [-.25, .25].flatMap(z => [
      { x: -.5, y: -.5, z }, { x: .5, y: -.5, z }, { x: .5, y: .5, z }, { x: -.5, y: .5, z },
    ])
    const layered = indexedMeshSnapshot(positions, [[0, 1, 2, 3], [4, 7, 6, 5]].map((indices, i) => ({
      id: `face${i}`, outerHalfEdgeId: `h${i}0`, corners: indices.map((index, corner) => ({
        vertexId: `v${index}`, halfEdgeId: `h${i}${corner}`, uv: [0, 0] as const, normal: { x: 0, y: 0, z: i ? -1 : 1 },
      })),
    })))
    const region = { kind: 'box', x: 100, y: 50, w: 200, h: 200 } as const
    expect(new PrimitivePolyView(object, camera, layered, 400, 300).pick('polygon', 200, 150)).toBe('face1')
    const occluded = new PrimitivePolyView(object, camera, layered, 400, 300, false, true)
    expect(occluded.pick('polygon', 200, 150)).toBeNull()
    expect(occluded.selectRegion('polygon', region, 'inside')).toEqual([])
    const through = new PrimitivePolyView(object, camera, layered, 400, 300, true, true)
    expect(through.pick('polygon', 200, 150)).toBe('face0')
    expect(through.selectRegion('polygon', region, 'inside')).toEqual(['face0'])
    expect(through.selectRegion('vertex', region, 'inside')).toEqual(['v0', 'v1', 'v2', 'v3'])
    expect(through.selectRegion('edge', region, 'inside')).toHaveLength(4)
    const xray = new PrimitivePolyView(object, camera, layered, 400, 300, true)
    expect(xray.selectRegion('vertex', region, 'inside')).toHaveLength(8)
    expect(xray.selectRegion('edge', region, 'inside')).toHaveLength(8)
  })
})
