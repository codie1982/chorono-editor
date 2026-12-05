'use client'

import { useEffect, useId, useMemo, useRef } from 'react'
import { GAME_TRANSFORM_FIELDS, GAME_TRANSFORM_FIELD_IDS } from '@/lib/game/componentRegistry'
import { planGameSceneTransform, resolveGameSceneTransformSelection } from '@/lib/game/sceneTransforms'
import type { GameProjectSourceV1, GameTransform2D, Level, SceneEntity } from '@/lib/game/types'
import { NumberField } from './GameInspectorInputs'
import type { GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Show absolute parent-local values for the roots of one Actor selection.
 * The checked source command applies one field to every root or leaves the
 * selection unchanged on failure. Selected descendants follow their parents. */
export function GameMultiActorInspector({ source, level, primary, selectedIds, disabled, focusHeading, onEdit }: {
  source: GameProjectSourceV1
  level: Level
  primary: SceneEntity
  selectedIds: readonly string[]
  disabled: boolean
  focusHeading: boolean
  onEdit: GameSourceEdit
}) {
  const description = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const target = useMemo(() => ({ ids: selectedIds, primaryId: primary.id }), [selectedIds, primary.id])
  const selection = useMemo(() => {
    try { return { scope: resolveGameSceneTransformSelection(level, target) } }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
  }, [level, target])
  useEffect(() => { if (focusHeading) heading.current?.focus() }, [focusHeading])

  /** Submit the sparse field against the same snapshot shown by the Inspector. */
  const change = (field: keyof GameTransform2D, value: number) => onEdit(`Set selected ${GAME_TRANSFORM_FIELDS[field].label}`, current => {
    if (current !== source) throw new Error('The level changed while editing the selection.')
    return planGameSceneTransform(current, level.id, target, { kind: 'pose-fields', fields: { [field]: value } }).source
  })

  const scope = selection.scope
  return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
    <h2 ref={heading} tabIndex={-1} className={styles.dockTitle}>Inspector <small>{selectedIds.length} Actors selected</small></h2>
    <div className={styles.dockContent}>
      {scope ? <fieldset className={styles.fields} aria-describedby={description} data-game-transform-root-count={scope.roots.length}>
        <legend>Transform 2D · Selection</legend>
        <dl className={styles.sourceDetails}>
          <dt>Active Actor</dt><dd>{primary.name}</dd>
          <dt>Transform roots</dt><dd>{scope.roots.length}</dd>
          {scope.primaryRoot.id !== primary.id && <><dt>Active transform root</dt><dd>{scope.primaryRoot.name}</dd></>}
        </dl>
        <p id={description} className={styles.empty}>Parent-local values apply to transform roots.
          {scope.roots.length < selectedIds.length && ' Selected children follow their parent.'}</p>
        {GAME_TRANSFORM_FIELD_IDS.map(field => {
          const spec = GAME_TRANSFORM_FIELDS[field]
          const value = scope.primaryRoot.transform[field]
          return <NumberField key={field} label={spec.label} unit={spec.unit} disabled={disabled} value={value}
            mixed={scope.roots.some(root => root.transform[field] !== value)} sourceRevision={source}
            min={spec.min} max={spec.max} step={spec.step} resetValue={spec.defaultValue} onChange={next => change(field, next)} />
        })}
      </fieldset> : <p className={styles.empty} role="alert">{selection.error}</p>}
    </div>
  </aside>
}
