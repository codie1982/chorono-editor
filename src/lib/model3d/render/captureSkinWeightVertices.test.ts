import { BoxGeometry, Group, Mesh, MeshBasicMaterial, OrthographicCamera } from 'three'
import { expect, it } from 'vitest'
import { primitiveMeshSnapshot } from '../modeling/poly/meshSnapshot'
import { primitiveRenderGeometry } from '../modeling/poly/PrimitiveRenderGeometry'
import { captureSkinWeightVertices } from './captureSkinWeightVertices'

it('admits visible logical vertices once and hides vertices behind a neighboring mesh', () => {
  const topology = primitiveMeshSnapshot({ kind: 'box', width: 1, height: 1, depth: 1 })
  const target = new Mesh(primitiveRenderGeometry(topology), new MeshBasicMaterial())
  const cover = new Mesh(new BoxGeometry(1, 2, .2), new MeshBasicMaterial())
  cover.position.set(.7, 0, 1)
  const camera = new OrthographicCamera(-2, 2, 2, -2, .01, 10)
  camera.position.set(0, 0, 4)
  camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
  const root = new Group().add(target)
  try {
    root.updateMatrixWorld(true)
    const projected = captureSkinWeightVertices(root, target, topology, camera, 400, 400)
    expect(projected.map(point => point.id)).toEqual(['v4', 'v5', 'v6', 'v7'])
    root.add(cover); root.updateMatrixWorld(true)
    expect(captureSkinWeightVertices(root, target, topology, camera, 400, 400).map(point => point.id)).toEqual(['v4', 'v7'])
  } finally {
    target.geometry.dispose(); target.material.dispose(); cover.geometry.dispose(); cover.material.dispose()
  }
})
