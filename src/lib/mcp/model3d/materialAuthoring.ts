import type { ChronoScene } from '../../types'
import type { ModelInventory } from '../../model3d/content/types'
import type { Model3DData } from '../../model3d/types'
import { withModelContent } from '../../model3d/content/modelContent'
import { withModelInventory } from './modelRigAuthoring'
import { makeModel3DContentCommand, resolveModelOwner } from '../../editor/geometryAuthoring/Model3DContentCommand'
import { PRIMITIVE_SELECTION_INSTANCE as native } from '../../model3d/modeling/poly/primitiveSource'
import { editPrimitiveMaterial } from '../../model3d/modeling/poly/primitiveMaterialSlots'
import { boundMaterialId, editImportedMaterialBinding } from '../../model3d/material/importedMaterialBindings'
import { modelMaterialUsers, type ModelMaterialSlotAddress } from '../../model3d/material/modelMaterialAssignment'
import { resolveModelMaterialSlot } from '../../model3d/material/modelMaterialSlot'
import { modelMaterialTarget } from '../../model3d/material/modelMaterialTarget'
import { cartoonFilm, shaderReport, type ToonSurface } from '../../model3d/material/toonSurface'
import { connectMaterialPorts, materialGraphForEditing, materialGraphPorts, sameMaterialPort, validMaterialGraph,
  type MaterialGraph, type MaterialGraphNode, type MaterialPortRef } from '../../model3d/material/materialGraph'
import { defaultModelRenderSettings } from '../../model3d/renderSettings/modelRenderSettings'

type Edit = {kind:'unique',name:string}|{kind:'assign',id:string}|{kind:'cartoonFilm'}|{kind:'surface',toon:Partial<ToonSurface>}
  | {kind:'addNode'|'replaceNode',node:MaterialGraphNode}|{kind:'removeNode',id:string}
  | {kind:'connect',from:MaterialPortRef,to:MaterialPortRef}|{kind:'disconnect',to:MaterialPortRef}
interface Request extends ModelMaterialSlotAddress {
  ownerId:string
  assetRevision:string
  materialId:string
  offset?:number
  limit?:number
  edit:Edit
}

/** Remove dangling positions and links with the node. Connections reuse the
 * graph's single input, typed port and DAG checks. No partial graph escapes. */
function graphEdit(graph:MaterialGraph,edit:Edit,images:number) {
  let next:MaterialGraph|undefined
  if (edit.kind==='connect') next = connectMaterialPorts(graph,edit.from,edit.to)
  else if (edit.kind==='disconnect') {
    const links = graph.links.filter(link=>!sameMaterialPort(link.to,edit.to))
    if (links.length===graph.links.length) throw new Error('No such input connection.')
    next = {...graph,links}
  } else if (edit.kind==='removeNode') {
    const positions = {...graph.positions}
    delete positions[edit.id]
    const nodes = graph.nodes.filter(n=>n.id!==edit.id)
    if (nodes.length===graph.nodes.length) throw new Error('Unknown material node.')
    next = {...graph,nodes,positions,links:graph.links.filter(l=>l.from.node!==edit.id && l.to.node!==edit.id)}
  } else if ('node' in edit) {
    const {node} = edit
    const found = graph.nodes.some(n=>n.id===node.id)
    if (found!==(edit.kind==='replaceNode')) throw new Error('Material node ID conflict.')
    if (node.kind==='bitmap' && node.image>=images) throw new Error('Unknown texture index.')
    next = {...graph,nodes:found?graph.nodes.map(n=>n.id===node.id?node:n):[...graph.nodes,node]}
  }
  if (!next || !validMaterialGraph(next)) throw new Error('Invalid material graph. Check node properties, port types and cycles.')
  return next
}

/** Read stable slots without relying on display names. The same instance's
 * decoded inventory is borrowed only during this synchronous operation. */
export function materialOperation(scene:ChronoScene,args:Request,write:boolean,inventory?:ModelInventory) {
  const {ownerId,instanceId,nodeId,slotId,edit} = args
  const {model} = resolveModelOwner(scene,ownerId)
  const data = inventory ? withModelContent(model,inventory) : model
  const instance = data.content?.instances[instanceId]
  const assetRevision = inventory?.revision??'native'
  const inventoryFor = (id:string)=>id===instanceId?inventory:undefined
  const slots = inventory ? Object.entries(inventory.materialSlots??{}).flatMap(([nodeId,items])=>
    items.map(item=>({nodeId,slotId:item.id,sourceId:item.materialId,materialId:boundMaterialId(instance,nodeId,item)})))
    : (data.modeling?.objects??[]).filter(o=>!o.referenceOf).flatMap(o=>
      Array.from(new Set(['base',...Object.keys(o.materialSlots??{})])).map(slotId=>({
        nodeId:o.id,slotId,materialId:o.materialSlots?.[slotId]??'surface:'+o.id})))
  const offset = args.offset??0
  const header = {ownerId,instanceId,assetRevision,count:slots.length,offset,slots:slots.slice(offset,offset+(args.limit??50))}
  if (!nodeId && !slotId && !write) return {result:header}
  const address = {instanceId,nodeId,slotId}
  const item = slots.find(s=>s.nodeId===nodeId && s.slotId===slotId)
  const slot = item && resolveModelMaterialSlot(data,address,slotId,inventoryFor)
  const target = slot && modelMaterialTarget(data,slot.material,inventoryFor)
  if (!item || !slot || !target) throw new Error('Choose an exact material node and slot.')
  const graph = materialGraphForEditing(target.surface.graph)
  if (!write) {
    const nodes = [{id:'base',kind:'base' as const},{id:'output',kind:'output' as const},...graph.nodes]
    return {result:{...header,...item,name:target.title,surface:target.surface,graph,
      users:modelMaterialUsers(data,slot.material,inventoryFor),textures:target.textures,implicit:slot.implicit,
      ports:nodes.map(n=>({id:n.id,inputs:materialGraphPorts(n.kind,'input',graph.version),outputs:materialGraphPorts(n.kind,'output',graph.version)})),
      shaderReport:shaderReport(data.render??defaultModelRenderSettings(),target.surface.toon)}}
  }
  if (args.assetRevision!==assetRevision || item.materialId!==args.materialId) throw new Error('Stale material slot. Read again.')
  if (slot.reason) throw new Error(slot.reason)
  const change = ():Model3DData=>{
    if (edit.kind==='assign' || edit.kind==='unique') {
      const action = edit.kind==='assign'?edit:{...edit,id:(inventory?'u_':'pbr_')+crypto.randomUUID().replaceAll('-','')}
      if (!inventory) return editPrimitiveMaterial(data,nodeId,{slotId},action).data
      const next = editImportedMaterialBinding(instance!,inventory,nodeId,slotId,action)
      return {...data,content:{...data.content!,instances:{...data.content!.instances,[instanceId]:next}}}
    }
    if (edit.kind==='cartoonFilm') return target.apply({toon:{...cartoonFilm}})
    if (edit.kind==='surface') return target.apply({toon:{...cartoonFilm,...target.surface.toon,...edit.toon}})
    return target.apply({graph:graphEdit(graph,edit,inventory?.textures.length??0)})
  }
  return {command:makeModel3DContentCommand(scene,ownerId,'Edit 3D material',change)}
}

/** Native sources need no decoding. Imported bindings require revision-checked
 * asset ownership, including when the selected node has no overrides yet. */
export async function runMaterialOperation(scene:ChronoScene,args:Request,write:boolean,signal:AbortSignal) {
  if (args.instanceId===native) return materialOperation(scene,args,write)
  return withModelInventory(scene,args,signal,(_,inventory)=>materialOperation(scene,args,write,inventory))
}
