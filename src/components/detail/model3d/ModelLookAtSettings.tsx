'use client'

import { useState } from 'react'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { LOOK_AT_AXES, type LookAtAxis, type LookAtSettings, type ModelLookAtLink } from '@/lib/model3d/links/modelLookAt'
import { ModelNumber } from './ModelNumber'
import styles from './ModelTaskWorkspace.module.css'

interface Props {
  previous?: ModelLookAtLink
  axis: LookAtAxis
  disabled: boolean
  changeAxis(axis: LookAtAxis): void
  save(settings: LookAtSettings, keep: boolean): void
}

const defaults = { yaw: 35, pitch: 25 }

/** Stage static options until Link/Update. Only source or persisted setting
 * changes reset the controls. A new target retains this draft. */
export function ModelLookAtSettings({ previous, axis, disabled, changeAxis, save }: Props) {
  const [up, setUp] = useState<LookAtAxis | ''>(previous?.up ?? '')
  const [bounded, setBounded] = useState(!!previous?.limits)
  const [limits, setLimits] = useState(previous?.limits ?? defaults)
  const [keep, setKeep] = useState(!!previous?.offset)
  return <div className={styles.section}>
    <div className="grid min-w-0 gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 7rem), 1fr))' }}>
      <label className={styles.field}>Local forward
        <SelectControl className="w-full" value={axis} onChange={event => changeAxis(event.target.value as LookAtAxis)}>
          {LOOK_AT_AXES.map(value => <option key={value}>{value}</option>)}
        </SelectControl>
      </label>
      <label className={styles.field}>Up vector
        <SelectControl className="w-full" value={up} onChange={event => setUp(event.target.value as LookAtAxis | '')}>
          <option value="">Free roll</option>
          {LOOK_AT_AXES.map(value => <option key={value} value={value}>World {value}</option>)}
        </SelectControl>
      </label>
    </div>
    <label className="flex min-h-7 cursor-pointer items-center gap-2">
      <CheckboxControl checked={bounded} onChange={event => setBounded(event.target.checked)} />
      Rotation limits
    </label>
    {bounded && <>
      <ModelNumber label="Yaw ±" value={limits.yaw} min={0} max={180} unit="deg" step={1} resetValue={defaults.yaw}
        onChange={yaw => setLimits({ ...limits, yaw })} />
      <ModelNumber label="Pitch ±" value={limits.pitch} min={0} max={90} unit="deg" step={1} resetValue={defaults.pitch}
        onChange={pitch => setLimits({ ...limits, pitch })} />
    </>}
    <label className="flex min-h-7 cursor-pointer items-center gap-2">
      <CheckboxControl checked={keep} onChange={event => setKeep(event.target.checked)} />
      Keep offset
    </label>
    {keep && <p className={styles.muted}>Preserve the sampled rotation when binding a new target or axis.</p>}
    <button type="button" disabled={disabled} className={styles.primary}
      onClick={() => save({ ...(up && { up }), ...(bounded && { limits }) }, keep)}>
      {previous ? 'Update Look At' : 'Link Look At'}
    </button>
  </div>
}
