import { expect, it } from 'vitest'
import { addVertexPick } from './addVertexPick'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { MeshComponentSelection } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { editMeshTopology } from '@/lib/geometry/mesh2d/edit/topologyEdit'

it('resolves clicks against a transformed edge and face without creating orphan vertices',()=>{
  const { geometry } = new StructuredGridMesh2DGenerator().generate({width:400,height:200,columns:2,rows:1})
  const matrix = Matrix2D.translation(42,12).rotate(90).scale(2,.5)
  const model = new MeshComponentSelection(geometry,matrix)
  const pick = (x: number, y: number) => addVertexPick(model,matrix,matrix.applyToPoint({x,y}),1,geometry.topology.topologyHash,'point')
  expect(pick(200,50).kind).toBe('splitEdge')
  expect(pick(200,50).t).toBeCloseTo(.25,14)
  const split = editMeshTopology(geometry,pick(200,50))
  expect(split.changes.addedVertices).toEqual(['point'])
  expect(split.changes.removedFaces).toHaveLength(2)
  expect(pick(100,100).kind).toBe('addVertex')
  expect(pick(100,100).x).toBeCloseTo(100)
  expect(pick(100,100).y).toBeCloseTo(100)
  expect(()=>pick(0,0)).toThrow(/already/)
  expect(()=>pick(-40,-30)).toThrow(/must belong/)
})
