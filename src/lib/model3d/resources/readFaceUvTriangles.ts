import { Mesh, SkinnedMesh, type Object3D } from 'three'
import type { ModelContentInstance } from '../content/types'
import { boundMaterialId } from '../material/importedMaterialBindings'
import type { FaceUvTriangle } from '../material/faceUvProtection'
import { inspectUvWinding } from '../uv/uvWinding'
import { buildUvTopology, type UvMeshFace } from '../uv/uvTopology'
import type { UvPoint } from '../uv/modelUvChannels'
import type { ModelMeshMaterialSlots } from './indexModelMaterialSlots'

/** Read all indexed UV0 triangles using the resolved instance material.
 * Detached coordinates use the imported glTF origin directly. A mesh with
 * authored replacement channels must be recaptured before this read-only
 * inspection. Never weld coincident positions or infer a joint by name. */
export async function readFaceUvTriangles(root:Object3D, instance:ModelContentInstance,
  materialId:string, headId:string, signal:AbortSignal):Promise<readonly FaceUvTriangle[]> {
  const result:FaceUvTriangle[]=[]
  const meshes:Mesh[]=[]
  root.traverse(node=>{if(node instanceof Mesh)meshes.push(node)})
  for(const mesh of meshes){
    const binding:ModelMeshMaterialSlots|undefined=mesh.userData.choronoMaterialSlots
    if(!binding)continue
    const {ownerId,meshId}=binding
    const g=mesh.geometry,uv=g.getAttribute('uv'),pos=g.getAttribute('position')
    const joints=g.getAttribute('skinIndex'),weights=g.getAttribute('skinWeight')
    const head=mesh instanceof SkinnedMesh ? mesh.skeleton.bones.findIndex(b=>b.userData.choronoNode===headId) : -1
    for(const [index,slot] of Array.from(binding.slots.entries())){
      if(!slot || boundMaterialId(instance,ownerId,slot)!==materialId)continue
      if(!uv || !pos || instance.meshUvs?.[ownerId]?.[meshId])
        throw Error('Use original imported UV0 coordinates. Missing or replaced UVs cannot be analyzed.')
      if(instance.meshSkins?.[ownerId]?.[meshId])
        throw Error('The imported skeleton has been replaced. Inspect the original binding first.')
      const extra=g.getAttribute('joints_1'), extraWeights=g.getAttribute('weights_1')
      if (!!extra!==!!extraWeights || (extra && extra.itemSize!==extraWeights.itemSize) ||
          (g.getAttribute('joints_2') || g.getAttribute('weights_2')))
        throw Error('Unsupported skin influence sets. Inspect the imported binding.')
      const groups=g.groups.length ? g.groups.filter(group=>group.materialIndex===index)
        : [{start:0,count:g.index?.count??pos.count}]
      const points:Record<string,UvPoint>={}, faces:UvMeshFace[]=[], strengths=new Map<string,number>()
      for(const group of groups){
        if(group.count%3 || group.start%3 || group.start+group.count>(g.index?.count??pos.count))
          throw Error('Invalid material triangle range.')
        if(result.length+faces.length+group.count/3>65536)throw Error('Material exceeds the 65,536 triangle inspection budget.')
        for(let i=group.start;i<group.start+group.count;i+=3){
          if(faces.length%2048===0){await new Promise(resolve=>setTimeout(resolve,0));signal.throwIfAborted()}
          let min=1
          const id='f'+i/3
          const corners=[0,1,2].map(k=>{
            const v=g.index?.getX(i+k)??(i+k)
            if (!Number.isInteger(v) || v<0 || v>=pos.count || v>=uv.count)
              throw Error('Invalid UV triangle vertex.')
            const vertexId='v'+v
            points[vertexId]=[uv.getX(v),uv.getY(v)]
            if(head>=0 && joints && weights){
              let strength=0
              for(let j=0;j<joints.itemSize;j++)if(joints.getComponent(v,j)===head)strength+=weights.getComponent(v,j)
              if(extra && extraWeights)for(let j=0;j<extra.itemSize;j++)
                if(extra.getComponent(v,j)===head)strength+=extraWeights.getComponent(v,j)
              if(!Number.isFinite(strength) || strength<0)throw Error('Invalid head weights.')
              min=Math.min(min,strength)
            }
            return {id:'c'+(i+k),vertexId,position:[pos.getX(v),pos.getY(v),pos.getZ(v)] as const}
          })
          if(head>=0 && joints && weights)strengths.set(id,min)
          faces.push({id,corners})
        }
      }
      const topology=buildUvTopology(faces,{id:'uv0',set:0,name:'UV0',points},c=>c.vertexId)
      // Both area signs reverse in top-left UV0. The comparison between
      // each triangle and its own island is invariant under that reflection.
      const winding=inspectUvWinding(topology)
      const folded=new Set(winding.folded),collapsed=new Set(winding.collapsed)
      const key=ownerId+'/'+meshId+'/'+slot.id+'/'
      for(const f of Array.from(topology.faces.values())){
        const [a,b,c]=f.corners
        result.push({id:key+f.id,island:key+topology.faceIsland.get(f.id),points:[a.uv,b.uv,c.uv],
          head:strengths.get(f.id),folded:folded.has(f.id),
          ambiguous:collapsed.has(f.id)||f.edges.some(e=>(topology.edges.get(e)?.uses.length??0)>2)})
      }
    }
  }
  signal.throwIfAborted()
  if(!result.length)throw Error('No bound triangles with UV0 were found for this material.')
  return result
}
