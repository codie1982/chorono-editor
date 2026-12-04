'use client'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'

import { useState } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { ActionRegistry } from '@/lib/ai/ActionRegistry'
import { makeBindMeshSkinCommand, registerMeshSkinActions } from '@/lib/editor/geometryAuthoring/MeshSkinActions'
import type { OverrideMap } from '@/lib/evaluator'
import { inspectMeshSkin, type MeshSkinBone2D } from '@/lib/mesh2d/skin2d'
import { supportsPivotLink } from '@/lib/rig2d/frame'
import type { SkinPaintSettings } from './SkinPaintSettings'
import { EditIconButton } from '../editorGeometry/EditIconButton'
import { ModifierActionIcon } from '../editorGeometry/ModifierActionIcon'
import { WelcomeIcon } from '../welcome/WelcomeIcon'

const actions = new ActionRegistry()
registerMeshSkinActions(actions)
const control = 'min-h-9 rounded border border-gray-600 bg-gray-800 px-2 text-xs text-gray-100 focus-visible:outline focus-visible:outline-blue-400 disabled:opacity-40'

/** Source-owned weight controls. All edits dispatch the same native actions as
 * MCP. Numeric selection editing is the keyboard alternative to viewport paint;
 * brush state is ephemeral and never enters scene JSON or Undo history. */
export function MeshSkinPanel({ layer, scene, timeMs, vertexIds, dispatch, getScene, paint, onPaint, readOnly = false, overrides }: {
  layer: Layer; scene: ChronoScene; timeMs: number; vertexIds: readonly string[]
  dispatch: (command: EditorCommand) => void; getScene: () => ChronoScene
  paint?: SkinPaintSettings | null; onPaint?: (settings: SkinPaintSettings | null) => void
  readOnly?: boolean
  overrides?: OverrideMap
}) {
  const skin = layer.mesh2d?.skin
  const [selection, setSelection] = useState<{ base?: readonly MeshSkinBone2D[]; ids: string[] }>()
  const bones = selection && selection.base === skin?.bones ? selection.ids : skin?.bones.map(b => b.layerId) ?? []
  const setBones = (ids: string[]) => setSelection({ base: skin?.bones, ids })
  const [boneId, setBoneId] = useState(skin?.bones[0]?.layerId ?? '')
  const [value, setValue] = useState(.5)
  const [error, setError] = useState('')
  const diagnostic = inspectMeshSkin(layer, scene.layers)
  const candidates = scene.layers.filter(b => b.id !== layer.id && b.parentId === layer.parentId && supportsPivotLink(b)
    && !b.mesh2d?.skin && (b.bone2d?.kind !== 'target' || bones.includes(b.id)))
    .sort((a, b) => Number(b.bone2d?.kind === 'segment') - Number(a.bone2d?.kind === 'segment'))
  const disabled = !!(readOnly || layer.locked || layer.frozen || layer.instanceOf)
  const activeBone = skin?.bones.some(b => b.layerId === boneId) ? boneId : skin?.bones[0]?.layerId ?? ''
  const currentPaint = paint?.layerId === layer.id ? paint : null
  const selectedVertices = new Set(vertexIds)
  const execute = (name: string, settings: Record<string, unknown>) => {
    try {
      const command = actions.get(name)?.toCommand?.({ layerId: layer.id, ...settings }, getScene())
      if (command) dispatch(command)
      setError('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }
  const updatePaint = (patch: Partial<SkinPaintSettings>) => onPaint?.({ layerId: layer.id, boneId: activeBone,
    radius: 40, strength: .3, falloff: 1, mode: 'add', active: false, ...currentPaint, ...patch })
  return <section aria-label="Mesh skin" className="space-y-3 border-t border-gray-700 pt-3">
    <fieldset className="space-y-2 rounded border border-gray-700 p-2">
      <legend className="px-1 font-medium">Bind Bones</legend>
      <p role="status" className="text-gray-300">{bones.length} selected</p>
      {!candidates.length && <p className="text-gray-400">Use Add → Rigging → Bone to draw a chain for this mesh.</p>}
      <div className="max-h-40 space-y-1 overflow-auto" aria-label="Skin bone selection">
        {candidates.map(bone => <label key={bone.id} className="flex min-h-9 items-center gap-2">
          <CheckboxControl checked={bones.includes(bone.id)} disabled={disabled}
            onChange={e => setBones(e.target.checked ? [...bones, bone.id] : bones.filter(id => id !== bone.id))} />
          <span className="truncate">{bone.name}</span>
        </label>)}
      </div>
      <div><EditIconButton label={skin ? 'Rebind at current frame' : 'Bind and initialize weights'}
        icon={<WelcomeIcon name={skin ? 'refresh' : 'link'} size={16} />} disabled={disabled || !bones.length || bones.some(id => !candidates.some(bone => bone.id === id))}
        onClick={() => { try {
          dispatch(makeBindMeshSkinCommand(getScene(), { layerId: layer.id, boneIds: bones, timeMs, autoWeight: true }, overrides)); setError('')
        } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) } }} /></div>
      <p role="status" className={`text-xs ${diagnostic.status === 'ready' ? 'text-emerald-300' : 'text-amber-200'}`}>
        {diagnostic.status === 'ready' ? `${skin!.bones.length} bones bound · ${diagnostic.unweighted} unbound vertices` : diagnostic.message ?? 'No skin bound'}
      </p>
    </fieldset>
    {skin && <fieldset className="space-y-2 rounded border border-gray-700 p-2" disabled={disabled || diagnostic.status !== 'ready'}>
      <legend className="px-1 font-medium">Weight Paint</legend>
      <label className="flex flex-col gap-1">Active bone
        <SelectControl className={control} value={activeBone} onChange={e => { setBoneId(e.target.value); updatePaint({ boneId: e.target.value }) }}>
          {skin.bones.map(bone => <option key={bone.layerId} value={bone.layerId}>{scene.layers.find(l => l.id === bone.layerId)?.name ?? `${bone.layerId} (missing)`}</option>)}
        </SelectControl>
      </label>
      <label className="flex min-h-9 items-center gap-2"><CheckboxControl checked={skin.lockedBoneIds.includes(activeBone)} disabled={disabled}
        onChange={e => execute('edit_mesh2d_skin', { operation: 'configure', lockedBoneIds: e.target.checked
          ? [...skin.lockedBoneIds, activeBone] : skin.lockedBoneIds.filter(id => id !== activeBone) })} />Lock this bone's weights</label>
      <label className="flex flex-col gap-1">Selected vertex weight (%)
        <CalculationNumberInput className={control} min="0" max="100" step="1" value={value * 100}
          onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setValue(Math.max(0, Math.min(1, e.target.valueAsNumber / 100))) }} onCalculate={value => { if (Number.isFinite(value)) setValue(Math.max(0, Math.min(1, value / 100))) }} />
      </label>
      <EditIconButton label={`Apply to ${vertexIds.length} selected vertices`} icon={<ModifierActionIcon action="apply" />}
        disabled={disabled || !vertexIds.length} onClick={() => execute('edit_mesh2d_skin', { operation: 'paint', boneId: activeBone, vertexIds, mode: 'replace', value })} />
      <div className="max-h-36 overflow-auto rounded border border-gray-700 p-2 text-xs" aria-label="Selected vertex weights">
        {vertexIds.length ? skin.vertices.filter(v => selectedVertices.has(v.vertexId)).slice(0, 24).map(vertex => <div key={vertex.vertexId} className="flex justify-between gap-2 py-1">
          <span>{vertex.vertexId}</span><span>{((vertex.influences.find(w => w.boneId === activeBone)?.weight ?? 0) * 100).toFixed(1)}%
            <span className="ml-2 text-gray-400">{(vertex.influences.reduce((sum, influence) => sum + influence.weight, 0) * 100).toFixed(0)}% total</span>
          </span>
        </div>) : <p className="text-gray-400">Select vertices, edges or faces to inspect their weights.</p>}
      </div>
      <label className="flex flex-col gap-1">Deformation influence (%)
        <CalculationNumberInput className={control} min="0" max="100" step="1" value={skin.envelope * 100} disabled={disabled}
          onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) execute('edit_mesh2d_skin', { operation: 'configure', envelope: e.target.valueAsNumber / 100 }) }} onCalculate={value => { if (Number.isFinite(value)) execute('edit_mesh2d_skin', { operation: 'configure', envelope: value / 100 }) }} />
      </label>
      {onPaint && <fieldset className="space-y-2 rounded border border-gray-700 p-2" disabled={disabled || diagnostic.status !== 'ready'}>
        <legend className="px-1">Viewport weight paint</legend>
        <label className="flex min-h-9 items-center gap-2"><CheckboxControl checked={currentPaint?.active ?? false}
          onChange={e => updatePaint({ active: e.target.checked })} />Paint and show weights</label>
        <label className="flex flex-col gap-1">Mode<SelectControl className={control} value={currentPaint?.mode ?? 'add'} onChange={e => updatePaint({ mode: e.target.value as SkinPaintSettings['mode'] })}>
          {(['add', 'subtract', 'replace', 'smooth'] as const).map(mode => <option key={mode}>{mode}</option>)}
        </SelectControl></label>
        <label className="flex flex-col gap-1">Radius (screen px)<CalculationNumberInput className={control} min="1" max="500" value={currentPaint?.radius ?? 40}
          onChange={e => updatePaint({ radius: Math.max(1, Math.min(500, e.target.valueAsNumber || 1)) })} onCalculate={value => updatePaint({ radius: Math.max(1, Math.min(500, value || 1)) })} /></label>
        <label className="flex flex-col gap-1">Strength (%)<CalculationNumberInput className={control} min="0" max="100" value={(currentPaint?.strength ?? .3) * 100}
          onChange={e => updatePaint({ strength: Math.max(0, Math.min(1, (e.target.valueAsNumber || 0) / 100)) })} onCalculate={value => updatePaint({ strength: Math.max(0, Math.min(1, (value || 0) / 100)) })} /></label>
        <label className="flex flex-col gap-1">Falloff<CalculationNumberInput className={control} min="0" max="4" step=".1" value={currentPaint?.falloff ?? 1}
          onChange={e => updatePaint({ falloff: Math.max(0, Math.min(4, e.target.valueAsNumber || 0)) })} onCalculate={value => updatePaint({ falloff: Math.max(0, Math.min(4, value || 0)) })} /></label>
        <p className="text-gray-400">One stroke = one Undo. Escape cancels. Numeric vertex weights remain available without painting.</p>
      </fieldset>}
      <div className="flex gap-2">
        <EditIconButton label="Auto weights" disabled={disabled} icon={<WelcomeIcon name="spark" size={16} />}
          onClick={() => execute('edit_mesh2d_skin', { operation: 'autoWeight' })} />
      </div>
    </fieldset>}
    {skin && <EditIconButton label="Remove skin" disabled={disabled} icon={<ModifierActionIcon action="remove" />}
      onClick={() => { execute('edit_mesh2d_skin', { operation: 'clear' }); onPaint?.(null) }} />}
    {error && <p role="alert" className="rounded border border-red-800 p-2 text-red-200">{error}</p>}
  </section>
}
