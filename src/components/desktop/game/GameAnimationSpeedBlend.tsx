'use client'

import { useState } from 'react'
import { DEFAULT_GAME_BLEND_SPEEDS } from '@/lib/game/animation/animationAuthoring'
import type { GameAnimationFrameSample } from '@/lib/game/animation/contracts'
import { GAME_SPEED_BLEND_MAX_POINTS, GAME_SPEED_BLEND_MAX_SPEED, gameSpeedBlendIssue } from '@/lib/game/animation/speedBlendSource'
import type { ChronoScene, ChronoSMState } from '@/lib/types'
import type { ChronoSpeedBlend } from '@/lib/types/statemachine-chorono'
import { NumberField } from './GameInspectorInputs'
import type { EditAnimationSource } from './GameAnimationSourceInspector'
import styles from './gameAnimationSpeedBlend.module.css'

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4, useGrouping: false })

/** Edit one state-local axis as a draft. All points commit in the same
 * source command so a partial table cannot make the playable graph invalid. */
export function GameSpeedBlendEditor({ scene, state, disabled, onEdit, onOpenClip }: {
  scene: ChronoScene; state: ChronoSMState; disabled: boolean; onEdit: EditAnimationSource
  onOpenClip?(id: string): void
}) {
  const [draft, setDraft] = useState<ChronoSpeedBlend['samples']>()
  const defaults = DEFAULT_GAME_BLEND_SPEEDS.map(speed => ({ speed, timelineId: speed === 0 ? state.timelineId : '' }))
  const saved = state.speedBlend?.samples
  const points = draft ?? (Array.isArray(saved) && saved.every(point => Number.isFinite(point?.speed)
    && typeof point.timelineId === 'string') ? saved : defaults)
  const blend: ChronoSpeedBlend = { version: 1, samples: [...points].sort((a, b) => a.speed - b.speed) }
  const issue = gameSpeedBlendIssue(blend, id => scene.timelines.find(clip => clip.id === id))
  /** Keep the row identity and authored order until the user applies. */
  const change = (index: number, patch: Partial<ChronoSpeedBlend['samples'][number]>) =>
    setDraft(points.map((point, row) => row === index ? { ...point, ...patch } : point))

  return <fieldset className={styles.editor} disabled={disabled}>
    <legend>{state.name} · Speed Points</legend>
    <div className={styles.rows}>
      {points.map((point, index) => <div className={styles.row} key={index}>
        <NumberField label={`Speed Point ${index + 1}`} unit="du/s" min={0} max={GAME_SPEED_BLEND_MAX_SPEED} value={point.speed}
          step={1} resetValue={DEFAULT_GAME_BLEND_SPEEDS[index]} disabled={disabled} onChange={speed => change(index, { speed })} />
        <label>2D Clip {index + 1}
          <select value={point.timelineId} onChange={event => change(index, { timelineId: event.currentTarget.value })}>
            <option value="">Choose a timeline</option>
            {point.timelineId && !scene.timelines.some(clip => clip.id === point.timelineId)
              && <option value={point.timelineId}>Missing · {point.timelineId}</option>}
            {scene.timelines.map(clip => <option key={clip.id} value={clip.id}>
              {clip.id} · {number.format(clip.durationMs)} ms
            </option>)}
          </select>
        </label>
        {onOpenClip && <button className="desktop-project-button" type="button" disabled={!scene.timelines.some(clip => clip.id === point.timelineId)}
          aria-label={`Open Clip ${index + 1} Source`} onClick={() => onOpenClip(point.timelineId)}>Open Source</button>}
        <button className="desktop-project-button" type="button" disabled={points.length <= 2}
          aria-label={`Remove Speed Point ${index + 1}`} onClick={() => setDraft(points.filter((_, row) => row !== index))}>Remove</button>
      </div>)}
    </div>
    <div className={styles.actions}>
      <button className="desktop-project-button" type="button" disabled={points.length >= GAME_SPEED_BLEND_MAX_POINTS} onClick={() => {
        const max = Math.max(0, ...points.map(point => point.speed))
        setDraft([...points, { speed: Math.min(max + 80, GAME_SPEED_BLEND_MAX_SPEED), timelineId: '' }])
      }}>Add Speed Point</button>
      <button type="button" className="desktop-project-button desktop-primary" disabled={!!issue || (!draft && !!state.speedBlend)}
        onClick={() => { if (onEdit({ kind: 'state', stateId: state.id, patch: { speedBlend: blend } })) setDraft(undefined) }}>
        Apply Speed Blend
      </button>
      {state.speedBlend && <button type="button" className="desktop-project-button"
        onClick={() => { if (onEdit({ kind: 'state', stateId: state.id, patch: { speedBlend: undefined } })) setDraft(undefined) }}>
        Use Single Clip
      </button>}
    </div>
    {issue && <p role="status">{issue}</p>}
  </fieldset>
}

/** Show the actual sampler's weights and phase rather than recalculating
 * a separate approximation for the widget. Both Play and Preview use it. */
export function GameSpeedBlendReadout({ sample }: { sample?: GameAnimationFrameSample }) {
  const blend = sample?.speedBlend
  if (!sample || !blend) return <p className={styles.empty}>Play or preview a state with Speed Blend to inspect its clip weights.</p>
  const max = blend.clips[blend.clips.length - 1].speed
  const position = (speed: number) => Math.min(100, speed / max * 100)
  return <section className={styles.readout} aria-label="Committed Speed Blend">
    <div className={styles.metrics}>
      <div>Speed <output data-game-committed-speed={sample.speed}>{number.format(sample.speed)} du/s</output></div>
      <div>Gait Phase <output data-game-gait-phase={blend.phase}>{number.format(blend.phase * 100)}%</output></div>
    </div>
    <div aria-hidden="true" className={styles.axis}>
      {blend.clips.map(clip => <b key={clip.timelineId} style={{ left: `${position(clip.speed)}%` }} />)}
      <i style={{ left: `${position(sample.speed)}%` }} />
    </div>
    <table aria-label="Speed Blend Weights">
      <thead><tr><th scope="col">2D Clip</th><th scope="col">Speed Point</th><th scope="col">Weight</th><th scope="col">Clip Time</th></tr></thead>
      <tbody>{blend.clips.map(clip => <tr key={clip.timelineId} data-speed-blend-clip={clip.timelineId}>
        <th scope="row">{clip.timelineId}</th><td>{number.format(clip.speed)} du/s</td>
        <td><progress max={1} value={clip.weight} aria-label={`${clip.timelineId} weight`} />
          <output data-weight={clip.weight}>{number.format(clip.weight * 100)}%</output></td>
        <td data-clip-time={clip.timeMs}>{clip.weight > 0 ? `${number.format(clip.timeMs)} ms` : '—'}</td>
      </tr>)}</tbody>
    </table>
  </section>
}
