'use client'
import { useMemo, useState } from 'react'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import type { NativeSkinSource, CorrectiveMorph, BoneTransform } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { resolveNativeBone } from '@/lib/model3d/modeling/organic/nativeRigState'
import { zeroBoneTransform } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { autoNativeWeights, rebindNativeSkin, setNativeInfluence } from '@/lib/model3d/modeling/organic/nativeSkinBinding'
import { fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import type { ModelAnimationTask } from '../ModelAnimationTasks'
import { ModelWeightBrushControls, type WeightPaintControls } from './ModelWeightBrushControls'
import { ModelNumber } from '../ModelNumber'
import { ModelSkinTestPose } from './ModelSkinTestPose'
import type { NativeSkinTestPoseControls } from './useNativeSkinTestPose'
const button = 'min-h-8 rounded border border-[var(--desktop-line,#32445d)] px-2 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 disabled:opacity-40'
const select = 'block w-full min-h-8 rounded border border-[var(--desktop-line,#32445d)] bg-[var(--desktop-raised,#19283c)] px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300'
/** Native Skin inspector shared by Animation tasks. All source changes
 * enter the same stack preview lease; selection/mode are runtime-only. Rest
 * changes require explicit Rebind (resets pose). Numeric weights normalize≤4
 * influences. Paint and numeric controls share the same source weights and locks. */
export function ModelNativeSkinSettings({ source, mesh, measure, task, onChange, boneId, onBone, weightPaint, testPose }: {
  source: NativeSkinSource; mesh: MeshSnapshot; measure: ModelMeasurementSettings; task: Exclude<ModelAnimationTask, 'motion'>
  weightPaint?: WeightPaintControls
  testPose?: NativeSkinTestPoseControls
  onChange(next: NativeSkinSource): void; boneId: string; onBone(id: string): void
}) {
  const mode = task === 'skeleton' ? 'rest' : 'pose'
  const [vertexId, setVertexId] = useState(''), [morphId, setMorphId] = useState(''), [error, setError] = useState('')
  const bone = resolveNativeBone(source, boneId), vertex = mesh.vertices.find(v => v.id === vertexId) ?? mesh.vertices[0]
  const [showUnweighted, setShowUnweighted] = useState(false)
  const unweighted = useMemo(() => task === 'weights' ? mesh.vertices.filter(vertex => !source.weights[vertex.id]?.length) : [],
    [task, mesh.vertices, source.weights])
  const locks = new Set(source.lockedBoneIds)
  const locked = locks.has(bone.id), vertexHasLocks = (source.weights[vertex.id] ?? []).some(item => locks.has(item.boneId))
  const target = source.morphs.find(m => m.id === morphId) ?? source.morphs.at(-1), current = source.weights[vertex.id] ?? []
  const attempt = (fn: () => NativeSkinSource) => { try { onChange(fn()); setError('') } catch (e) { setError(e instanceof Error ? e.message : String(e)) } }
  const updateBone = (patch: Partial<typeof bone>) => onChange({ ...source, bones: source.bones.map(b => b.id === bone.id ? { ...b, ...patch } : b) })
  const updateTransform = (field: keyof BoneTransform, axis: 'x' | 'y' | 'z', value: number) => {
    const key = mode === 'pose' ? 'poseDelta' : 'restLocal', t = bone[key]
    updateBone({ [key]: { ...t, [field]: { ...t[field], [axis]: field === 'position' ? toModelMeters(value, measure) : value } } })
  }
  const updateMorph = (patch: Partial<CorrectiveMorph>) => target && onChange({ ...source, morphs: source.morphs.map(m => m.id === target.id ? { ...m, ...patch } : m) })
  const pickVertex = <label>Source vertex<select aria-label="Skin source vertex" className={select} value={vertex.id} onChange={e => setVertexId(e.target.value)}>
    {mesh.vertices.map(v => <option key={v.id}>{v.id}</option>)}
  </select></label>
  return <div className="space-y-3 text-xs">
    <label>Active bone<select aria-label="Native active bone" className={select} value={bone.id} onChange={e => onBone(e.target.value)}>{source.bones.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    {task === 'skeleton' && <label>Bone name<input aria-label="Native bone name" className={select} value={bone.name} maxLength={100} onChange={e => updateBone({ name: e.target.value })} /></label>}
    {mode === 'rest' && <label>Parent<select aria-label="Native bone parent" className={select} value={bone.parentId ?? ''} onChange={e => updateBone({ parentId: e.target.value || null })}><option value="">Object root</option>{source.bones.filter(b => b.id !== bone.id).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
    {task !== 'weights' && (['position', 'rotation'] as const).map(field => <details key={field} open={field === 'rotation'}><summary className="cursor-pointer">{mode === 'pose' ? 'Pose delta' : 'Rest local'} {field}</summary>
      {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} label={`${mode === 'pose' ? 'Pose' : 'Rest'} ${field} ${axis.toUpperCase()} (${field === 'position' ? measure.unit : 'degrees'})`}
        value={field === 'position' ? fromModelMeters(bone[mode === 'pose' ? 'poseDelta' : 'restLocal'][field][axis], measure) : bone[mode === 'pose' ? 'poseDelta' : 'restLocal'][field][axis]}
        onChange={value => updateTransform(field, axis, value)} />)}
    </details>)}
    {task === 'pose' && <button type="button" className={button} onClick={() => onChange({ ...source, bones: source.bones.map(b => ({ ...b, poseDelta: zeroBoneTransform() })) })}>Reset pose</button>}
    {task === 'skeleton' && <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={() => attempt(() => rebindNativeSkin(mesh, source))}>Rebind to Rest · reset pose</button>
      <button type="button" className={button} disabled={source.bones.length >= 32} onClick={() => attempt(() => {
        const id = `bone_${crypto.randomUUID().replaceAll('-', '')}`
        const child = { id, name: `Bone ${source.bones.length + 1}`, parentId: bone.id, restLocal: { position: { x: 0, y: bone.displayLength, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, poseDelta: zeroBoneTransform(), displayLength: bone.displayLength, deform: true }
        onBone(id); return rebindNativeSkin(mesh, { ...source, bones: [...source.bones, child] })
      })}>Add child &amp; bind Rest</button></div>}
    {task === 'weights' && testPose && <ModelSkinTestPose controls={testPose} boneId={bone.id} bones={source.bones} />}
    {task === 'weights' && weightPaint && <ModelWeightBrushControls controls={weightPaint}
      bone={bone.name} locked={locked} deform={bone.deform} />}
    {task === 'weights' && <div className="space-y-2">
      {pickVertex}
      <p>{current.length ? current.map(w => `${source.bones.find(b => b.id === w.boneId)?.name}: ${(w.weight * 100).toFixed(1)}%`).join(' · ') : 'Unweighted · keeps rest/morphed position'}</p>
      {unweighted.length > 0 && <details onToggle={event => setShowUnweighted(event.currentTarget.open)}>
        <summary className="cursor-pointer">Unweighted vertices ({unweighted.length})</summary>
        {showUnweighted && <select aria-label="Find unweighted vertex" className={select}
          value={unweighted.some(item => item.id === vertex.id) ? vertex.id : ''}
          onChange={event => { if (event.target.value) setVertexId(event.target.value) }}>
          <option value="" disabled>Choose a source vertex</option>
          {unweighted.map(item => <option key={item.id}>{item.id}</option>)}
        </select>}
      </details>}
      <ModelNumber label={`Weight ${bone.name}`} min={0} max={1} step={.05} disabled={locked || !bone.deform} value={current.find(w => w.boneId === bone.id)?.weight ?? 0}
        onChange={value => attempt(() => ({ ...source, weights: { ...source.weights, [vertex.id]: setNativeInfluence(current, source.bones, bone.id, value, locks) } }))} />
      <button type="button" className={button} disabled={vertexHasLocks} onClick={() => onChange({ ...source, weights: Object.fromEntries(Object.entries(source.weights).filter(([id]) => id !== vertex.id)) })}>Unbind this vertex</button>
      <button type="button" className={button} disabled={locks.size > 0 || !bone.deform} onClick={() => onChange({ ...source, weights: Object.fromEntries(mesh.vertices.map(v => [v.id, [{ boneId: bone.id, weight: 1 }]])) })}>Bind all to active bone</button>
      <button type="button" className={button} disabled={locks.size > 0} onClick={() => attempt(() => autoNativeWeights(mesh, source))}>Auto distance weights</button>
      <p className="text-slate-400">Auto weights use nearest rest segments. Unweighted vertices stay at rest. Numeric edits normalize other influences; locked weights retain their values.</p>
    </div>}
    {task === 'pose' && <details><summary className="cursor-pointer">Bind-space corrective morphs</summary><div className="space-y-2 pt-2">
      <button type="button" className={button} disabled={source.morphs.length >= 8} onClick={() => { const id = `morph_${crypto.randomUUID().replaceAll('-', '')}`; setMorphId(id); onChange({ ...source, morphs: [...source.morphs, { id, name: `Corrective ${source.morphs.length + 1}`, space: 'bind', weight: 0, deltas: {} }] }) }}>Add corrective</button>
      {target && <><label>Corrective target<select aria-label="Corrective target" className={select} value={target.id} onChange={e => setMorphId(e.target.value)}>{source.morphs.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <ModelNumber label="Corrective weight" value={target.weight} min={0} max={1} step={.1} onChange={weight => updateMorph({ weight })} />
        {pickVertex}
        {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} label={`Corrective delta ${axis.toUpperCase()} (${measure.unit})`} value={fromModelMeters(target.deltas[vertex.id]?.[axis] ?? 0, measure)}
          onChange={value => updateMorph({ deltas: { ...target.deltas, [vertex.id]: { ...(target.deltas[vertex.id] ?? { x: 0, y: 0, z: 0 }), [axis]: toModelMeters(value, measure) } } })} />)}
        <label className="flex gap-2"><input type="checkbox" checked={!!target.driver} onChange={e => updateMorph({ driver: e.target.checked ? { boneId: bone.id, axis: 'z', from: 0, to: 90 } : undefined })} />Drive by local pose angle</label>
        {target.driver && <><label>Driver bone<select aria-label="Corrective driver bone" className={select} value={target.driver.boneId} onChange={e => updateMorph({ driver: { ...target.driver!, boneId: e.target.value } })}>{source.bones.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Driver axis<select aria-label="Corrective driver axis" className={select} value={target.driver.axis} onChange={e => updateMorph({ driver: { ...target.driver!, axis: e.target.value as 'x' | 'y' | 'z' } })}>{['x', 'y', 'z'].map(a => <option key={a}>{a}</option>)}</select></label>
          <ModelNumber label="Corrective driver from (degrees)" value={target.driver.from} onChange={from => updateMorph({ driver: { ...target.driver!, from } })} />
          <ModelNumber label="Corrective driver to (degrees)" value={target.driver.to} onChange={to => updateMorph({ driver: { ...target.driver!, to } })} /></>}
      </>}
    </div></details>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </div>
}
