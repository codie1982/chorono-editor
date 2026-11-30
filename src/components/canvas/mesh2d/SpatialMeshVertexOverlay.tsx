import type { useSpatialMeshVertices } from './useSpatialMeshVertices'
/** One SVG path per selection state keeps DOM size independent of mesh size.
 * X-ray vertex controls are editor chrome; never raster/export source content. */
export function SpatialMeshVertexOverlay({state,width,height,zoom}:{state:ReturnType<typeof useSpatialMeshVertices>;width:number;height:number;zoom:number}){
  if(!state.active)return null
  const chosen=new Set(state.ids),r=3/zoom,paths=['','']
  state.points.forEach((p,i)=>{if(p)paths[chosen.has(state.vertexIds[i])?1:0]+=`M${p.x-r},${p.y}a${r},${r} 0 1 0 ${2*r},0a${r},${r} 0 1 0 ${-2*r},0z`})
  const edges=state.edges.map(edge=>{const a=state.points[edge.vertices[0]],b=state.points[edge.vertices[1]];return a&&b?`M${a.x},${a.y}L${b.x},${b.y}`:''}).join('')
  return <svg aria-label="Perspective vertex Z controls (x-ray)" className="pointer-events-none absolute left-0 top-0 overflow-visible" width={width*zoom} height={height*zoom} viewBox={`0 0 ${width} ${height}`}>
    <path d={edges} fill="none" stroke="#7dd3fc" strokeOpacity={.35} strokeWidth={1/zoom}/><path d={paths[0]} fill="#0b1220" stroke="#7dd3fc" strokeWidth={1/zoom}/><path d={paths[1]} fill="#fb923c" stroke="#fff7ed" strokeWidth={1/zoom}/>
  </svg>
}
