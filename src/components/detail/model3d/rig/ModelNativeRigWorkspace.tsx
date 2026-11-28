'use client'
import type { Model3DData } from '@/lib/model3d/types'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import { polyModifierRecords } from '@/lib/model3d/modeling/stack/polyStackSource'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { modelMeasurement } from '@/lib/model3d/measurement/modelMeasurement'
import type { usePolyStackEditor } from '../usePolyStackEditor'
import { ModelNativeSkinSettings } from './ModelNativeSkinSettings'

/** Rig Setup adapter over the same native stack command/preview as Modeling.
 * Last enabled Skin is the active object-owned trial; imported glTF rig tools
 * retain their separate revision-bound ownership. No extra history engine. */
export function ModelNativeRigWorkspace({ data, object, tool, boneId, onBone }: { data: Model3DData; object: PrimitiveObject; tool: ReturnType<typeof usePolyStackEditor>; boneId: string; onBone(id: string): void }) {
  const records = polyModifierRecords(object), row = [...records].reverse().find(r => r.type === 'skin' && r.enabled)
  const pending = tool.value?.kind === 'update' && tool.value.id === row?.id ? tool.value.settings : undefined
  const source = (pending?.source ?? row?.settings.source) as NativeSkinSource | undefined
  return <section aria-label="Native Rig Setup" data-model-command-preview className="space-y-3 p-3 text-xs text-slate-200">
    <h2 className="font-semibold">{object.name} · Organic trial</h2>
    {row && source ? <ModelNativeSkinSettings source={source} mesh={evaluatePolyObject(object, records.indexOf(row)).mesh} measure={modelMeasurement(data)} boneId={boneId} onBone={onBone}
      onChange={source => tool.update({ kind: 'update', id: row.id, settings: { source } })} /> : <><p>Create a native two-bone rest rig over the evaluated mesh. Bind all vertices to Root first; edit weights explicitly.</p>
      <button type="button" disabled={tool.active} className="rounded border border-slate-600 px-2 py-1" onClick={() => tool.execute({ kind: 'add', type: 'skin', id: `skin_${crypto.randomUUID().replaceAll('-', '')}` })}>Add organic Skin</button></>}
    {tool.active && <div className="space-y-2 rounded border border-sky-700 p-2"><p>Rig preview · Enter commits · Esc cancels</p>
      {tool.error && <p role="alert" className="text-red-300">{tool.error}</p>}
      <button type="button" className="rounded border px-2 py-1" disabled={!!tool.error} onClick={tool.commit}>Commit rig</button>
      <button type="button" className="ml-2 rounded border px-2 py-1" onClick={tool.cancel}>Cancel rig</button>
    </div>}
  </section>
}
