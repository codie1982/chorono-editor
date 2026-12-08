'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import { GAME_TRANSFORM_FIELDS } from '@/lib/game/componentRegistry'
import { GAME_SCENE_GRID_STEP, type GameSceneSnap, type GameTransformDraftRequest } from './gameSceneTransformInput'
import styles from './gameSceneTools.module.css'

/** Edit a tool-relative literal with the shared numeric control. The planner
 * validates the resulting pose bounds. Read-only drag feedback is shortened
 * for this field width while the staged transform retains full precision. */
function SceneTransformNumber({ label, unit, value, step, initial, disabled, onChange }: {
  label: string; unit?: string; value: number; step: number; initial: number
  disabled?: boolean; onChange(value: number): void
}) {
  return <div className={styles.field}>
    <span>{label}{unit && <small>({unit})</small>}</span>
    <ScrubInput fieldLabel={label} value={disabled ? Number(value.toFixed(3)) : value} step={step} resetValue={initial}
      className={styles.numeric} disabled={disabled} onChange={onChange} />
  </div>
}

/** Numeric tool deltas are exact. Snap is a drag preference for translation
 * and pivot only. The workspace owns the preview and resulting command. */
export function GameSceneTransformFields({ request, snap, disabled, onChange, onSnap }: {
  request: GameTransformDraftRequest; snap: GameSceneSnap; disabled?: boolean
  onChange(request: GameTransformDraftRequest): void; onSnap(snap: GameSceneSnap): void
}) {
  return <>
    {'delta' in request && <>
      <SceneTransformNumber label={request.kind === 'pivot' ? 'Pivot X offset' : 'Delta X'} unit="design units"
        value={request.delta.x} step={GAME_TRANSFORM_FIELDS.x.step} initial={0} disabled={disabled}
        onChange={x => onChange({ ...request, delta: { ...request.delta, x } })} />
      <SceneTransformNumber label={request.kind === 'pivot' ? 'Pivot Y offset' : 'Delta Y'} unit="design units"
        value={request.delta.y} step={GAME_TRANSFORM_FIELDS.y.step} initial={0} disabled={disabled}
        onChange={y => onChange({ ...request, delta: { ...request.delta, y } })} />
    </>}
    {request.kind === 'rotate' && <SceneTransformNumber label="Angle" unit="° clockwise"
      value={request.degrees} step={GAME_TRANSFORM_FIELDS.rotation.step}
      initial={0} disabled={disabled} onChange={degrees => onChange({ ...request, degrees })} />}
    {request.kind === 'scale' && <>
      <SceneTransformNumber label="Scale factor X" value={request.factors.x}
        step={GAME_TRANSFORM_FIELDS.scaleX.step} initial={1} disabled={disabled}
        onChange={x => onChange({ ...request, factors: { ...request.factors, x } })} />
      <SceneTransformNumber label="Scale factor Y" value={request.factors.y}
        step={GAME_TRANSFORM_FIELDS.scaleY.step} initial={1} disabled={disabled}
        onChange={y => onChange({ ...request, factors: { ...request.factors, y } })} />
    </>}
    <label className={styles.field}>
      <span>Transform space</span>
      <select value={request.space} disabled={disabled}
        onChange={event => onChange({ ...request, space: event.currentTarget.value === 'local' ? 'local' : 'world' })}>
        <option value="world">World</option>
        <option value="local">Local</option>
      </select>
    </label>
    {'delta' in request && <label className={styles.field}>
      <span>Position snap <small>(while dragging)</small></span>
      <select value={snap} aria-label="Position snap" disabled={disabled}
        onChange={event => {
          const { value } = event.currentTarget
          onSnap(value === 'grid' || value === 'pixel' ? value : 'off')
        }}>
        <option value="off">Off</option>
        <option value="pixel">Pixel</option>
        <option value="grid">Grid ({GAME_SCENE_GRID_STEP} units)</option>
      </select>
    </label>}
  </>
}
