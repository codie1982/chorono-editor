'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { useModelBoneAuthoring } from './useModelBoneAuthoring'

const button = 'rounded border border-slate-600 px-2 py-1.5 text-xs focus-visible:outline focus-visible:outline-sky-300 disabled:opacity-50'
const input = 'min-w-0 rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs focus-visible:outline focus-visible:outline-sky-300'

/** Expose the same draft commands for pointer and keyboard users. Number
 * fields take metres in the rig scene frame and do not start source edits. */
export function ModelManualSkeletonTools({ tools, disabled }: {
  tools: ReturnType<typeof useModelBoneAuthoring>; disabled: boolean
}) {
  const [position, setPosition] = useState({ x: 0, y: 0, z: 0 })
  const drawingStatus = useRef<HTMLParagraphElement>(null)
  const cancelLink = useRef<HTMLButtonElement>(null)
  const drawing = !!tools.draft
  useLayoutEffect(() => {
    // The initiating button unmounts. Keep Escape inside the detail editor.
    if (tools.picking) cancelLink.current?.focus({ preventScroll: true })
    if (drawing) drawingStatus.current?.focus({ preventScroll: true })
  }, [drawing, tools.picking])
  return <section aria-label="Manual skeleton" className="space-y-2 rounded border border-slate-700 p-2">
    <fieldset disabled={disabled} className="space-y-2">
      {tools.rigs.length > 0 && !tools.draft && !tools.picking && !tools.restPending &&
        <label className="flex flex-col gap-1">Skeleton
          <select className={input} value={tools.rigId ?? ''} onChange={event => tools.setRigId(event.target.value || undefined)}>
            {tools.canSelectLinkedMesh && <option value="">Linked mesh</option>}
            {tools.rigs.map(rig => <option key={rig.id} value={rig.id}>{rig.name}</option>)}
          </select>
        </label>}
      {!tools.draft && !tools.picking && !tools.restPending && <>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => tools.start(false)}>Add Bone</button>
          {tools.activeBoneId && <button type="button" className={button} onClick={() => tools.start(true)}>Extend from selected bone</button>}
          {tools.activeBoneId && <button type="button" className={button} onClick={() => tools.viewport?.setMove()}
            aria-pressed={tools.viewport?.move ?? false} aria-keyshortcuts="W">Move Joint</button>}
        </div>
        {tools.viewport?.move && <label className="flex items-center gap-2">
          <input type="checkbox" checked={tools.moveBranch} onChange={event => tools.setMoveBranch(event.target.checked)} /> Move branch
        </label>}
        {tools.rig && <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">Initial weights
            <select className={input} value={tools.weights} onChange={event => tools.setWeights(event.target.value as typeof tools.weights)}>
              <option value="distance">Auto Distance</option><option value="bone">Selected bone · 100%</option><option value="empty">Empty weights</option>
            </select>
          </label>
          <button type="button" className={button} onClick={tools.beginLink}>Link Model</button>
        </div>}
      </>}
      {tools.draft && <>
        <p ref={drawingStatus} role="status" tabIndex={-1}>{tools.draft.points.length ? `${tools.draft.points.length} placed points` : 'Click the viewport to place a joint.'}</p>
        <div className="flex flex-wrap gap-2">
          <label className="flex flex-col gap-1">Working plane
            <select className={input} disabled={!!tools.draft.frame} value={tools.draft.frame?.plane ?? tools.plane}
              onChange={event => tools.setPlane(event.target.value as typeof tools.plane)}>
              <option value="view">Facing the view</option><option value="xy">XY · Front</option><option value="xz">XZ · Top</option><option value="yz">YZ · Side</option>
            </select>
          </label>
          <div className="flex w-24 flex-col gap-1">Depth (m)
            <ScrubInput value={tools.offset} onChange={tools.setOffset} fieldLabel="Working plane depth (m)"
              min={-10000} max={10000} step={.01} resetValue={0} disabled={!!tools.draft.frame} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {(['x', 'y', 'z'] as const).map(axis => <div key={axis} className="flex min-w-0 flex-col gap-1">{axis.toUpperCase()} (m)
            <ScrubInput value={position[axis]} onChange={value => setPosition(current => ({ ...current, [axis]: value }))}
              min={-10000} max={10000} step={.01} resetValue={0} fieldLabel={`Joint ${axis.toUpperCase()} (m)`} />
          </div>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => tools.appendPoint(position)}>Place point</button>
          <button type="button" className={button} aria-keyshortcuts="Enter" onClick={tools.finish}
            disabled={tools.draft.points.length < (tools.draft.parent ? 1 : 2)}>Finish chain</button>
          <button type="button" className={button} onClick={tools.cancel}>Cancel drawing</button>
        </div>
      </>}
      {tools.picking && <div className="space-y-2">
        <p role="status">Select a native mesh in the main viewport or Scene Explorer.</p>
        <button ref={cancelLink} type="button" className={button} aria-keyshortcuts="Escape" onClick={tools.cancel}>Cancel link</button>
      </div>}
      {tools.restPending && <div className="space-y-2">
        <p role="status">{tools.restPending.object.name} needs an updated bind for this rest change.</p>
        <div className="flex gap-2">
          <button type="button" className={button} onClick={tools.updateBind}>Update Bind</button>
          <button type="button" className={button} onClick={tools.cancel}>Cancel rest edit</button>
        </div>
      </div>}
    </fieldset>
    {tools.issue && <p role="alert" className="text-amber-200">{tools.issue}</p>}
  </section>
}
