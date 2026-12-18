import { Vector3 } from 'three'
import type { Model3DData } from '../types'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import type { PrimitiveObject } from '../modeling/poly/primitiveSource'
import { modelPlacementMatrix, modelScenePlacementMatrix } from '../modeling/object-tools/modelPlacementMatrix'
import { fromModelMeters, modelMeasurement, type ModelLengthUnit } from './modelMeasurement'

export interface MeasurementRequest {
  fingerprint:string
  space:'object'|'world'
  unit?:ModelLengthUnit
  edgeId?:string
  vertexIds?:string[]
}

/** Measure evaluated logical geometry at the authored pose. In world space
 * apply scene * occurrence * vertex, including authored turntable time, before
 * converting metres. One point returns coordinates, two points or an edge also
 * return Euclidean length. Coincident points have length zero. Stale topology,
 * unknown IDs and ambiguous selections fail without changing selection state. */
export function measureMesh(data:Model3DData,object:PrimitiveObject,mesh:MeshSnapshot,fingerprint:string,query:MeasurementRequest) {
  if(query.fingerprint!==fingerprint)throw Error('Topology changed. Read the mesh again.')
  if(!!query.edgeId===!!query.vertexIds)throw Error('Choose one edge or one or two vertex IDs.')
  const ids=query.edgeId?mesh.edges.find(edge=>edge.id===query.edgeId)?.vertices:query.vertexIds
  if(!ids?.length||ids.length>2)throw Error('Invalid measurement selection.')
  const settings=modelMeasurement(data)
  const display={...settings,unit:query.unit??settings.unit}
  const matrix=query.space==='world'?modelScenePlacementMatrix(data).multiply(modelPlacementMatrix(object)):undefined
  const points=ids.map(id=>{
    const position=mesh.vertices.find(vertex=>vertex.id===id)?.position
    if(!position)throw Error('The selected vertex no longer exists.')
    const vector=new Vector3(position.x,position.y,position.z)
    if(matrix)vector.applyMatrix4(matrix)
    return {id,xyz:vector.toArray().map(value=>fromModelMeters(value,display))}
  })
  const length=points.length===2?Math.hypot(...points[0].xyz.map((value,k)=>value-points[1].xyz[k])):undefined
  return {space:query.space,unit:display.unit,pixelsPerInch:display.pixelsPerInch,points,length,edgeId:query.edgeId}
}
