'use client'

import { updateGamePrefab } from '@/lib/game/prefab'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import type { GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Show the Actor's prefab identity and publish a linked root's edits in one
 * project command. Regular Inspector edits remain local until publication. */
export function GamePrefabFields({ source, level, entity, disabled, onCreatePrefab, onOpenPrefabSource, onEdit }: {
  source: GameProjectSourceV1
  level: Level
  entity: SceneEntity
  disabled: boolean
  onCreatePrefab?(): void
  onOpenPrefabSource?(id: string): boolean
  onEdit: GameSourceEdit
}) {
  const member = entity.prefabMember
  const prefab = source.prefabs?.find(item => item.id === member?.prefabId)
  const sourceRoot = prefab?.sourceLevelId === level.id && prefab?.sourceRootId === entity.id
  if (!member && !onCreatePrefab) return null

  return <fieldset className={styles.fields}>
    <legend>Prefab</legend>
    {!member && <button type="button" className="desktop-project-button" disabled={disabled}
      onClick={() => onCreatePrefab?.()}>Create prefab…</button>}
    {member && !prefab && <span role="status">Missing prefab · {member.prefabId}</span>}
    {prefab && <>
      <span>{prefab.name} · Revision {prefab.revision} · {sourceRoot ? 'Source Actor' : 'Linked Actor'}</span>
      <div className={styles.groupActions}>
        {!sourceRoot && onOpenPrefabSource && <button type="button" className="desktop-project-button" disabled={disabled}
          onClick={() => onOpenPrefabSource(prefab.id)}>Open prefab source</button>}
        {member?.rootId === entity.id && <button type="button" className="desktop-project-button" disabled={disabled}
          title="Publish this hierarchy while preserving local changes on other Actors."
          onClick={() => onEdit('Update prefab', current => {
            if (!current) throw new Error('The Game project is missing.')
            return updateGamePrefab(current, prefab.id, level.id, entity.id)
          })}>Update prefab</button>}
      </div>
    </>}
  </fieldset>
}
