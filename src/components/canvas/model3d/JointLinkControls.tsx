'use client'
import { useState } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { AssetElementMap } from '@/lib/asset/visual/AssetElementMap'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { modelResourceLookup } from '@/lib/model3d/inspection/modelResourceLookup'
import { editJoint, type JointEdit } from '@/lib/model3d/animation/jointEditing'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { ModelNumber } from '../../detail/model3d/ModelNumber'

const control =
  'min-w-0 max-w-full rounded border border-slate-600 bg-slate-800 p-1 disabled:opacity-50 focus-visible:outline-cyan-300'
/** Borrow the canvas media pins only during a synchronous command. One
 * immutable result is retained for Redo. Display stable IDs beside names. */
export function JointLinkControls({
  layer,
  scene,
  assets,
  timeMs,
  timelineId,
  dispatch,
}: {
  layer: Layer
  scene: ChronoScene
  assets: AssetElementMap
  timeMs: number
  timelineId?: string
  dispatch: (command: EditorCommand) => void
}) {
  const [key, choose] = useState('')
  const [socket, setSocket] = useState(layer.modelJoint?.socket ?? { x: 0, y: 0, z: 0 })
  const [xyMode, setXYMode] = useState<'pin'|'offset'|'current'|'motion'>(layer.modelJoint?.xyMode ?? 'pin')
  const [handoff,transfer]=useState(layer.modelJoint?.handoff)
  const [error, setError] = useState('')
  const lookup = modelResourceLookup(assets)
  const boxes = scene.layers.filter((l) => l.model3d && !l.instanceOf)
  if (layer.type === 'model3d' || layer.instanceOf || (!boxes.length && !layer.modelJoint)) return null
  const options = boxes.flatMap((box) =>
    Object.entries(box.model3d!.content?.instances ?? { primary: { assetId: box.model3d!.assetId } }).flatMap(
      ([instanceId, i]) => {
        const inv = lookup(i.assetId)?.inventory
        return inv
          ? inv.nodes
              .filter((n) => n.kind === 'Bone')
              .map((n) => ({
                key: JSON.stringify([box.id, instanceId, n.id]),
                label: box.name + ' / ' + instanceId + ' / ' + n.name + ' (' + n.id + ')',
                link: { ownerId: box.id, assetRevision: inv.revision, instanceId, jointId: n.id },
              }))
          : []
      }
    )
  )
  const layerId = layer.id,
    old = layer.modelJoint
  const selected = options.find(
    (item) => item.key === (key || JSON.stringify([old?.ownerId, old?.instanceId, old?.jointId]))
  )
  const submit = (edit: JointEdit) => {
    try {
      const next = editJoint(scene, edit, lookup)
      dispatch({ label: '3D joint link', execute: () => next, undo: () => scene })
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <details className="min-w-0 space-y-1 text-xs">
      <summary className="cursor-pointer py-1 text-cyan-200">Follow 3D joint</summary>
      <select
        aria-label="3D joint"
        className={control + ' w-full'}
        value={selected?.key ?? ''}
        onChange={(e) => {choose(e.target.value); transfer(undefined)}}
      >
        <option value="">Choose a joint</option>
        {options.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
      {old && (!selected || selected.link.assetRevision !== old.assetRevision) && (
        <p role="status">Rebind the missing or changed joint.</p>
      )}
      <label className="flex flex-wrap items-center gap-1">
        XY motion
        <select className={control} value={xyMode} onChange={e => setXYMode(e.target.value as typeof xyMode)}>
          <option value="pin">Pin to joint</option>
          <option value="offset">Add XY as offset</option>
          <option value="current">Keep position at playhead</option>
          <option value="motion">Keep original motion</option>
        </select>
      </label>
      <p className="text-slate-300">
        {xyMode === 'pin' ? 'XY keys pause while linked. Other animation keeps playing.'
          : xyMode === 'current' ? 'Keep this pose. Subsequent joint movement adds to the XY keys.'
          : xyMode === 'motion' ? 'Sample the socket at the composition frame rate. Keep existing XY keys and follow later changes. Up to 1800 intervals.'
          : 'XY motion adds to the joint position from the original base.'}
      </p>
      {(['x', 'y', 'z'] as const).map((k) => (
        <ModelNumber
          key={k}
          label={'Socket ' + k}
          value={socket[k]}
          step={0.01}
          resetValue={0}
          onChange={(value) => setSocket({ ...socket, [k]: value })}
        />
      ))}
      {selected&&<>
        <SelectControl className="w-full" aria-label="Landing joint" value={handoff?.jointId??''}
          onChange={e=>transfer(e.currentTarget.value?{...(handoff??{startMs:timeMs,endMs:timeMs+500,lift:0,socket:{x:0,y:0,z:0}}),jointId:e.currentTarget.value}:undefined)}>
          <option value="">No transfer</option>
          {options.filter(o=>o.link.ownerId===selected.link.ownerId&&o.link.instanceId===selected.link.instanceId)
            .map(o=><option key={o.key} value={o.link.jointId}>{o.label}</option>)}
        </SelectControl>
        {handoff&&<>
          {(['startMs','endMs','lift'] as const).map(k=><ModelNumber key={k} label={k==='lift'?'Flight height':k==='startMs'?'Departure':'Landing'}
             value={handoff[k]} min={k==='lift'?-100:0} max={k==='lift'?100:86400000} unit={k==='lift'?'m':'ms'}
             step={k==='lift'?.01:1} resetValue={k==='lift'?0:undefined} onChange={v=>transfer({...handoff,[k]:v})}/>)}
          {(['x','y','z'] as const).map(k=><ModelNumber key={k} label={'Landing socket '+k.toUpperCase()}
             value={handoff.socket[k]} step={.001} resetValue={0} onChange={v=>transfer({...handoff,socket:{...handoff.socket,[k]:v}})}/>)}
        </>}
      </>}
      <div className="flex flex-wrap gap-1">
        <button
          className={control}
          disabled={!selected}
          onClick={() => selected && submit({ kind: 'attach', layerId, link: { ...selected.link, socket, ...(handoff&&{handoff}), xyMode:xyMode==='offset'?'offset':'pin' },
            ...(xyMode==='current' && {keepTimeMs:timeMs}), ...(xyMode==='motion' && {keepMotion:true}) })}
        >
          {old ? 'Update link' : 'Attach'}
        </button>
        {old && (
          <>
            <button className={control} onClick={() => submit({ kind: 'detach', layerId, timeMs })}>
              Keep current pose
            </button>
            <button
              className={control}
              disabled={!timelineId}
              onClick={() =>
                timelineId && submit({ kind: 'bake_link', layerId, timelineId, fps: scene.composition.frameRate })
              }
            >
              Bake XY
            </button>
            <button className={control} onClick={() => submit({ kind: 'clear_link', layerId })}>
              Restore original
            </button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="text-amber-200">
          {error}
        </p>
      )}
    </details>
  )
}
