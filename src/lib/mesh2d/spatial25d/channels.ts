import type { Layer } from '../../types'
import { MAX_VERTEX_DEPTH_PX } from './validation'
export const MESH_DEPTH_ENVELOPES=['envelope','bendEnvelope','twistEnvelope'] as const
/** Explicit bound numeric channels only. Vertex indices are admitted only
 * against the saved stable-ID/topology binding, never guessed optional arrays. */
export function meshDepthConstraints(layer:Layer,path:string):{min:number;max:number;defaultValue:number;live:true}|null{
  const mesh=layer.mesh2d,s=mesh?.spatial;if(!mesh||!s||s.topologyHash!==mesh.geometry.topology.topologyHash)return null
  const field=path.slice('mesh2d.spatial.'.length)
  if(path.startsWith('mesh2d.spatial.')&&MESH_DEPTH_ENVELOPES.some(k=>k===field))return {min:field==='envelope'?0:-1,max:1,defaultValue:1,live:true}
  const match=/^mesh2d\.spatial\.z\.(0|[1-9]\d*)$/.exec(path),i=match?Number(match[1]):-1
  return Number.isSafeInteger(i)&&i>=0&&i<s.z.length&&s.vertexIds[i]===mesh.geometry.topology.vertexIds[i]?{min:-MAX_VERTEX_DEPTH_PX,max:MAX_VERTEX_DEPTH_PX,defaultValue:0,live:true}:null
}
