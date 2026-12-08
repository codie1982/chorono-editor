'use client'

import { useState } from 'react'
import { GAME_IK_POINT_LIMIT, type GameIKTarget } from '@/lib/game/ik/types'
import { gameIKTargets, resolveGameIKTargetActor } from '@/lib/game/ik/ikTargets'
import type { Level } from '@/lib/game/types'
import { NumberField } from './GameInspectorInputs'
import styles from './gameIKEditor.module.css'

const zero = { x: 0, y: 0 }
type TargetMode = 'saved' | 'actor' | 'attachment' | 'world'

/** Edit the same target operands in IK Editor and Visual Code. Placed
 * connections come from the existing Scene hierarchy and Assembly owner. */
export function GameIKTargetFields({ level, target, disabled, useSaved = false, onChange }: {
  level?: Level; target?: GameIKTarget; disabled: boolean; useSaved?: boolean; onChange(target?: GameIKTarget): void
}) {
  const [pending, setPending] = useState<TargetMode>()
  const [savedMode, setSavedMode] = useState(target ? target.kind ?? 'attachment' : undefined)
  const mode = savedMode === (target ? target.kind ?? 'attachment' : undefined) && pending
    || (target ? target.kind ?? 'attachment' : useSaved ? 'saved' : 'attachment')
  const points = level ? gameIKTargets(level) : []
  const pointId = level && target && target.kind !== 'world' ? lookupId(level, target) : undefined
  const value = target?.kind === 'world' ? target.point : target?.offset
  const matching = target && mode === (target.kind ?? 'attachment')
  return <>
    <label className={styles.control}>Target Type
      <select value={mode} disabled={disabled} onChange={event => {
        const kind = event.currentTarget.value as TargetMode
        setPending(kind)
        setSavedMode(kind === 'world' ? kind : undefined)
        onChange(kind === 'world' ? { kind, point: level ? { x: level.width / 2, y: level.height / 2 } : zero } : undefined)
      }}>
        {useSaved && <option value="saved">Saved Goal</option>}
        <option value="actor">Actor</option>
        <option value="attachment">Attachment Point</option>
        <option value="world">World Position</option>
      </select>
    </label>
    {(mode === 'actor' || mode === 'attachment') && <label className={styles.control}>
      {mode === 'actor' ? 'Target Actor' : 'Attachment Point'}
      <select value={matching ? pointId ?? '__missing__' : ''} disabled={disabled} onChange={event => {
        const id = event.currentTarget.value
        const next = mode === 'actor' && id ? { kind: 'actor' as const, actorId: id, offset: zero }
          : points.find(item => item.member.id === id)?.ref
        setSavedMode(next ? next.kind ?? 'attachment' : undefined)
        onChange(next)
      }}>
        <option value="">Choose {mode === 'actor' ? 'an Actor' : 'an attachment point'}</option>
        {matching && !pointId && <option value="__missing__">Missing target</option>}
        {mode === 'actor' ? level?.entities.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)
          : points.map(item => <option key={item.member.id} value={item.member.id}>{item.root.name} / {item.member.name}</option>)}
      </select>
    </label>}
    {mode === 'attachment' && !points.length && <p role="status">Parent an Actor or place an Assembly to add an attachment point.</p>}
    {matching && value && (['x', 'y'] as const).map(axis => <NumberField key={axis}
      label={`${mode === 'world' ? 'World' : 'Target Offset'} ${axis.toUpperCase()}`} unit="du"
      min={-GAME_IK_POINT_LIMIT} max={GAME_IK_POINT_LIMIT} resetValue={0} value={value[axis]} disabled={disabled}
      onChange={number => {
        const point = { ...value, [axis]: number }
        onChange(target.kind === 'world' ? { ...target, point } : { ...target, offset: point })
      }} />)}
  </>
}

/** Preserve an unresolved saved target for repair instead of substituting
 * another Actor when an ID is absent from the current Level. */
function lookupId(level: Level, target: GameIKTarget): string | undefined {
  try { return resolveGameIKTargetActor(level, target)?.id }
  catch { return undefined }
}
