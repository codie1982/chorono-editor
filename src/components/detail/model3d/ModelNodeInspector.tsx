'use client'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelSelection } from '@/lib/model3d/inspection/types'
import { MODEL_INSTANCE_NODE_ID } from '@/lib/model3d/inspection/modelSelection'
import type { ModelContentInstance } from '@/lib/model3d/content/types'
import { ModelNumber } from './ModelNumber'
import { ModelKeyButton } from './ModelAnimationKeyContext'
import { fromModelMeters, modelMeasurement, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { importedMaterialSlots } from './material/importedMaterialView'

/** Assembly placement in the scene's display unit, authored as scene-local
 * metres, Euler degrees and a uniform scale through the existing draft owner. */
function ModelInstancePlacement({ data, instance, id, onChange }: {
  data: Model3DData; instance: ModelContentInstance; id: string; onChange(data: Model3DData): void
}) {
  const settings = modelMeasurement(data)
  const root = `model3d.content.instances.${id}`
  const change = (patch: Partial<Pick<ModelContentInstance, 'position' | 'rotation' | 'scale'>>) => {
    const content = data.content!
    onChange({ ...data, content: { ...content, instances: { ...content.instances, [id]: { ...instance, ...patch } } } })
  }
  return <div className="space-y-2">
    {(['position', 'rotation'] as const).map(field => {
      const toDisplay = field === 'position' ? (value: number) => fromModelMeters(value, settings) : (value: number) => value
      return <fieldset key={field} className="space-y-1 border-t border-gray-700 pt-2">
        <legend>{field === 'position' ? 'Position' : 'Rotation'}</legend>
        {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={`${axis}.${settings.unit}.${settings.pixelsPerInch}`}
          keyPath={`${root}.${field}.${axis}`} label={`Instance ${field} ${axis.toUpperCase()} (${field === 'position' ? settings.unit : 'deg'})`}
          value={toDisplay(instance[field][axis])} min={toDisplay(-1e6)} max={toDisplay(1e6)} disabled={instance.frozen}
          onChange={v => change({ [field]: { ...instance[field], [axis]: field === 'position' ? toModelMeters(v, settings) : v } })} />)}
      </fieldset>
    })}
    <ModelNumber label="Instance scale" keyPath={`${root}.scale`} value={instance.scale}
      min={.001} max={1000} disabled={instance.frozen} onChange={scale => change({ scale })} />
  </div>
}

/** Local node/material/instance values. Native clip-owned TRS controls are
 * disabled explicitly; editing another part or visibility remains independent. */
export function ModelNodeInspector({ data, selection, resource, onChange, workspace = 'modeling' }: { data: Model3DData; selection?: ModelSelection; resource?: Model3DResource; onChange(data: Model3DData): void; workspace?: 'modeling' | 'animation' }) {
  const instance = selection && data.content?.instances[selection.instanceId], inventory = resource?.inventory
  if (!instance || !selection || !inventory) return <p className="text-xs text-gray-400">Select an imported model or part to edit its transform.</p>
  const placement = <ModelInstancePlacement data={data} instance={instance} id={selection.instanceId} onChange={onChange} />
  if (selection.nodeId === MODEL_INSTANCE_NODE_ID) return placement
  const pose = instance.nodes[selection.nodeId]
  if (!pose) return <p className="text-xs text-gray-400">Select a part to edit its local transform.</p>
  const native = instance.native && inventory.clips.find(c => c.id === instance.native!.clipId)
  const info = inventory.nodes.find(n => n.id === selection.nodeId)
  const change = (fn: (next: Model3DData) => void) => { const next = structuredClone(data); fn(next); onChange(next) }
  const root = `model3d.content.instances.${selection.instanceId}`
  const materialIds = workspace === 'animation'
    ? Array.from(new Set(importedMaterialSlots(inventory, instance, selection.nodeId).map(slot => slot.materialId))) : []
  return <div className="space-y-3 text-xs">
    <h3 className="text-cyan-300">{pose.name ?? info?.name} · local glTF units</h3>
    <div className="flex items-center gap-2"><label className="flex gap-2"><input type="checkbox" checked={pose.visible} onChange={e => change(next => { next.content!.instances[selection.instanceId].nodes[selection.nodeId].visible = e.target.checked })} />Visible</label><ModelKeyButton path={`${root}.nodes.${selection.nodeId}.visible`} /></div>
    {(['position', 'rotation', 'scale'] as const).map(field => <fieldset key={field} className="space-y-1 border-t border-gray-700 pt-2">
      <legend>{field === 'rotation' ? 'Rotation · degrees' : field}</legend>
      {native && native.channels.some(c => c.nodeId === selection.nodeId && c.field === field) && <p className="text-amber-200">Owned by native clip</p>}
      {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} keyPath={`${root}.nodes.${selection.nodeId}.${field}.${axis}`} label={`Node ${field} ${axis.toUpperCase()}`} value={pose[field][axis]}
        disabled={!!native && native.channels.some(c => c.nodeId === selection.nodeId && c.field === field)}
        onChange={v => change(next => { next.content!.instances[selection.instanceId].nodes[selection.nodeId][field][axis] = v })} />)}
    </fieldset>)}
    <details><summary className="cursor-pointer py-2">Assembly placement</summary>
      {placement}
    </details>
    {materialIds.map(id => {
      const m = instance.materials[id]
      return m ? <details key={id}><summary className="cursor-pointer py-2">PBR material {id}</summary><div className="space-y-2">
        <div className="flex items-center justify-between"><label>Base color<input aria-label={`Material ${id} color`} type="color" value={m.color} onChange={e => change(next => { next.content!.instances[selection.instanceId].materials[id].color = e.target.value })} /></label><ModelKeyButton path={`${root}.materials.${id}.color`} /></div>
        {(['roughness', 'metalness', 'opacity'] as const).map(field => <ModelNumber key={field} keyPath={`${root}.materials.${id}.${field}`} label={`Material ${id} ${field}`} value={m[field]} onChange={v => change(next => { next.content!.instances[selection.instanceId].materials[id][field] = v })} />)}
      </div></details> : <p key={id}>Material {id}: imported appearance only</p>
    })}
    {workspace === 'animation' && !materialIds.length && <p className="text-gray-400">This part has no editable PBR material.</p>}
  </div>
}
