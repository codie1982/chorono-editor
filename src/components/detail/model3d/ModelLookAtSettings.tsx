'use client'

import { useState } from 'react'
import { LOOK_AT_AXES, type LookAtAxis, type LookAtSettings, type ModelLookAtLink } from '@/lib/model3d/links/modelLookAt'
import { ModelNumber } from './ModelNumber'

export const lookAtInput = 'block min-h-9 w-full min-w-0 rounded border border-slate-600 bg-slate-800 px-2 text-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300'
export const lookAtButton = lookAtInput + ' hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed'

interface Props {
  previous?: ModelLookAtLink
  axis: LookAtAxis
  disabled: boolean
  changeAxis(axis: LookAtAxis): void
  save(settings: LookAtSettings, keep: boolean): string | undefined
}

/** Stage static alignment options until Link/Update. Remount on source or
 * persisted setting changes, keeping target and axis edits in the same draft. */
export function ModelLookAtSettings({ previous, axis, disabled, changeAxis, save }: Props) {
  const [up, setUp] = useState<LookAtAxis | ''>(previous?.up ?? '')
  const [bounded, setBounded] = useState(!!previous?.limits)
  const [limits, setLimits] = useState(previous?.limits ?? { yaw: 35, pitch: 25 })
  const [keep, setKeep] = useState(!!previous?.offset)
  const [error, setError] = useState<string>()
  const row = 'flex min-h-9 items-center justify-between gap-2'
  const select = lookAtInput + ' max-w-[50%]'
  return <>
    <label className={row}>Local forward
      <select aria-label="Local forward" className={select} value={axis} onChange={e => changeAxis(e.target.value as LookAtAxis)}>
        {LOOK_AT_AXES.map(value => <option key={value}>{value}</option>)}
      </select>
    </label>
    <label className={row}>Up vector
      <select aria-label="Up vector" className={select} value={up} onChange={e => setUp(e.target.value as LookAtAxis | '')}>
        <option value="">Free roll</option>
        {LOOK_AT_AXES.map(value => <option key={value} value={value}>World {value}</option>)}
      </select>
    </label>
    <div className="rounded border border-slate-700 px-2">
      <label className={row}>Rotation limits
        <input type="checkbox" checked={bounded} onChange={e => setBounded(e.target.checked)} className="size-4 accent-sky-400" />
      </label>
      {bounded && <div className="space-y-2 pb-2">
        <ModelNumber label="Yaw ±" value={limits.yaw} min={0} max={180} unit="deg" step={1} resetValue={35}
          onChange={yaw => setLimits({ ...limits, yaw })} />
        <ModelNumber label="Pitch ±" value={limits.pitch} min={0} max={90} unit="deg" step={1} resetValue={25}
          onChange={pitch => setLimits({ ...limits, pitch })} />
      </div>}
      <label className={row + ' border-t border-slate-700'}>Keep offset
        <input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} className="size-4 accent-sky-400" />
      </label>
      {keep && <p className="pb-2 text-slate-300">Preserve the sampled rotation when binding a new target or axis.</p>}
    </div>
    {error && <p role="alert" className="break-words text-rose-300">{error}</p>}
    <button type="button" disabled={disabled} onClick={() => setError(save({ ...(up && { up }), ...(bounded && { limits }) }, keep))}
      className={lookAtButton + ' border-sky-500 bg-sky-900 font-semibold hover:bg-sky-800'}>{previous ? 'Update Look At' : 'Link Look At'}</button>
  </>
}
