'use client'
import { useState } from 'react'
import type { FootContact } from '@/lib/model3d/rig/footContacts'
import type { ModelIkSettings } from '@/lib/model3d/rig/modelRigSource'
import { ModelNumber } from '../ModelNumber'
import { detailButton } from '../../DetailWorkspaceShell'

const zero = { x: 0, y: 0, z: 0 }
/** Edit a contact draft without repeatedly publishing incomplete time
 * ranges. A saved row owns its cue, local target and release together. */
export function FootContacts({
  ik,
  props,
  save,
  timeMs,
}: {
  ik: ModelIkSettings
  props: readonly { id: string; name: string }[]
  save: (settings: ModelIkSettings) => void
  timeMs: number
}) {
  const [input, set] = useState<FootContact>()
  const rows = ik.contacts ?? []
  const commit = (rows: FootContact[]) => {
    save({ ...ik, contacts: rows.sort((a, b) => a.startMs - b.startMs) })
    set(undefined)
  }
  return (
    <details className="space-y-2 border-t border-slate-700 py-2">
      <summary className="cursor-pointer text-cyan-200">Foot contacts · {rows.length}</summary>
      <p>Uses saved knee pole and IK weight. Outside these ranges the foot follows FK.</p>
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap gap-1">
          <button className={detailButton} onClick={() => set(r)}>
            {r.mode} · {r.startMs}–{r.endMs} ms
          </button>
          <button className={detailButton} onClick={() => commit(rows.filter((v) => v.id !== r.id))}>
            Remove
          </button>
        </div>
      ))}
      <button
        className={detailButton}
        disabled={rows.length >= 128}
        onClick={() =>
          set({
            id: crypto.randomUUID(),
            mode: 'plant',
            startMs: timeMs,
            endMs: timeMs + 500,
            weight: 1,
            releaseMs: 0,
            sole: 0,
            anchor: zero,
          })
        }
      >
        Add at playhead
      </button>
      {input && (
        <fieldset className="space-y-1">
          <select
            className={detailButton}
            aria-label="Foot contact mode"
            value={input.mode}
            onChange={(e) =>
              set({
                ...input,
                mode: e.target.value as FootContact['mode'],
                destination: input.destination ?? input.anchor,
              })
            }
          >
            <option value="plant">Plant</option>
            <option value="slide">Slide</option>
            <option value="free">Free</option>
          </select>
          <select
            className={detailButton + ' max-w-full'}
            aria-label="Foot target"
            value={input.propId ?? ''}
            onChange={(e) => set({ ...input, propId: e.target.value || undefined })}
          >
            <option value="">Ground</option>
            {props.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          {input.mode !== 'free' && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={input.preserveOrientation ?? false}
                onChange={e=>set({...input,preserveOrientation:e.currentTarget.checked})}/>
              Keep foot orientation
            </label>
          )}
          {(['startMs', 'endMs', 'engageMs', 'releaseMs', 'weight', 'sole'] as const).map((k) => (
            <ModelNumber
              key={k}
              label={k.replace('Ms', '')}
              value={input[k] ?? 0}
              resetValue={k==='engageMs'||k==='releaseMs'?0:undefined}
              min={0}
              step={k.endsWith('Ms') ? 1 : 0.01}
              max={k === 'weight' ? 1 : k === 'sole' ? 10 : 86400000}
              unit={k.endsWith('Ms') ? 'ms' : k === 'sole' ? 'm' : undefined}
              onChange={(v) => set({ ...input, [k]: v })}
            />
          ))}
          {(['anchor', 'destination'] as const).map(
            (field) =>
              (field === 'anchor' || input.mode === 'slide') &&
              (['x', 'y', 'z'] as const).map((k) => (
                <ModelNumber
                  key={field + k}
                  label={field + ' ' + k}
                  value={input[field]?.[k] ?? 0}
                  unit="m"
                  min={-10}
                  max={10}
                  step={0.01}
                  onChange={(v) => set({ ...input, [field]: { ...(input[field] ?? zero), [k]: v } })}
                />
              ))
          )}
          <button className={detailButton} onClick={() => commit([...rows.filter((r) => r.id !== input.id), input])}>
            Save contact
          </button>
          <button className={detailButton} onClick={() => set(undefined)}>
            Cancel
          </button>
        </fieldset>
      )}
    </details>
  )
}
