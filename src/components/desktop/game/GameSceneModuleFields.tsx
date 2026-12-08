'use client'

import { useState } from 'react'
import { placeGameSceneModule, saveGameSceneModule } from '@/lib/game/presentation/sceneModules'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import type { GameCompositionOption, GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Save a visual hierarchy from the selected object or add a linked module
 * to the current level. A module placement becomes ordinary scene objects. */
export function GameSceneModuleFields({ source, level, entity, compositions, disabled, onEdit }: {
  source: GameProjectSourceV1
  level: Level
  entity?: SceneEntity
  compositions: readonly GameCompositionOption[]
  disabled: boolean
  onEdit: GameSourceEdit
}) {
  const [selection, setSelection] = useState<string>()
  const modules = source.sceneModules ?? []
  const module = modules.find(item => item.id === selection) ?? modules[0]
  const assembled = entity?.assemblyMember || source.definitions.find(item => item.id === entity?.definitionId)?.assembly?.members.length
  const save = () => {
    if (entity) onEdit('Save scene module', current => {
      if (!current) throw new Error('The Game project is missing.')
      return saveGameSceneModule(current, level.id, entity.id)
    })
  }
  const place = () => {
    if (module) onEdit('Place scene module', current => {
      if (!current) throw new Error('The Game project is missing.')
      const active = current.levels.find(item => item.id === level.id)
      if (!active) throw new Error('The level is missing.')
      return placeGameSceneModule(current, level.id, module.id, { x: active.width / 2, y: active.height / 2 },
        new Set(compositions.map(item => item.id)))
    })
  }
  /** Update one shared visual source through the project command. Existing
   * placements receive it wherever their instances inherit that component. */
  const updateVisual = (definitionId: string, compositionId: string) => onEdit('Edit module visual source', current => {
    const definition = current?.definitions.find(item => item.id === definitionId)
    if (!current || !definition || !compositions.some(item => item.id === compositionId)) throw new Error('The module visual source is missing.')
    return { ...current, definitions: current.definitions.map(item => item === definition ? {
      ...definition, revision: definition.revision + 1,
      components: definition.components.map(component => component.type === 'visual2d' ? { ...component, compositionId } : component),
    } : item) }
  })
  if (!entity && !modules.length) return null
  return <fieldset className={styles.fields}>
    <legend>Scene modules</legend>
    {module && <label className={styles.field}><span>Module</span>
      <select className={styles.input} value={module.id} disabled={disabled} onChange={event => setSelection(event.currentTarget.value)}>
        {modules.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>}
    <div className={styles.groupActions}>
      {entity && <button type="button" className="desktop-project-button" disabled={disabled || !!entity.parentId || !!assembled || modules.length >= 128}
        title={assembled ? 'Place the assembly’s Object Definition from Content Library.' : undefined} onClick={save}>Save selection as module</button>}
      {module && <button type="button" className="desktop-project-button" disabled={disabled}
        onClick={place}>Place module</button>}
    </div>
    {module && <details>
      <summary>Edit module source visuals</summary>
      {module.members.map(member => {
        const definition = source.definitions.find(item => item.id === member.definitionId)
        const visual = definition?.components.find(component => component.type === 'visual2d')
        if (!definition || !visual) return null
        return <label key={member.id} className={styles.field}><span>{member.name}</span>
          <select className={styles.input} value={visual.compositionId} disabled={disabled}
            onChange={event => updateVisual(definition.id, event.currentTarget.value)}>
            {!compositions.some(item => item.id === visual.compositionId) && <option value={visual.compositionId}>Missing composition</option>}
            {compositions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      })}
    </details>}
  </fieldset>
}
