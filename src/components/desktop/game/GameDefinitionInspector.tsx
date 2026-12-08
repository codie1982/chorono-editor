'use client'

import { useEffect, useRef, useState } from 'react'
import { applyGameWorkshopSetup } from '@/lib/game/parameters/setupFlowAuthoring'
import type { GameSetupFlowLink } from '@/lib/game/parameters/setupFlow'
import type { GameParameterSchema } from '@/lib/game/parameters/types'
import { renameGameObjectDefinition } from '@/lib/game/componentAuthoring'
import type { GameAssemblyV1, GameProjectSourceV1 } from '@/lib/game/types'
import { GameComponentWorkshop } from './GameComponentWorkshop'
import { GameObjectWorkshop } from './GameObjectWorkshop'
import { NameField } from './GameInspectorInputs'
import type { GameVisualRenderer } from './GameViewport'
import type { GameCompositionOption, GameSourceEdit } from './gameAuthoring'
import type { GameDefinitionInspection } from './gameInspection'
import styles from './gameWorkspace.module.css'

/** Inspect the shared defaults directly by source ID. Source edits
 * participate in the same Project Undo as Actor edits. */
export function GameDefinitionInspector({ source, inspection, focusRequest, hasActor, disabled, compositions, renderVisual,
  onEdit, onOpenComposition, onCreateComposition, onComponentSelect, onBack }: {
  source: GameProjectSourceV1
  inspection: GameDefinitionInspection
  focusRequest: number
  hasActor: boolean
  disabled: boolean
  compositions: readonly GameCompositionOption[]
  renderVisual?: GameVisualRenderer
  onEdit: GameSourceEdit
  onOpenComposition(id: string): void
  onCreateComposition?(): void
  onComponentSelect(id: string): void
  onBack(): void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const definition = source.definitions.find(item => item.id === inspection.id)
  const [workshop, setWorkshop] = useState<typeof definition>()
  const references = source.levels.reduce((count, level) =>
    count + level.entities.filter(entity => entity.definitionId === inspection.id).length, 0)

  useEffect(() => {
    if (focusRequest) heading.current?.focus()
  }, [focusRequest, inspection.id])

  /** Stage the revision captured when the Workshop opened. The authoring
   * action assigns IDs for any new children in existing placements. */
  const applyWorkshop = (assembly: GameAssemblyV1, parameters?: GameParameterSchema, link?: GameSetupFlowLink | null): string | undefined => {
    if (!workshop || disabled || workshop.id !== definition?.id) return 'The Object Workshop source is unavailable.'
    try {
      const result = onEdit(parameters ? 'Apply object parameters and assembly' : 'Apply object assembly', current => {
        if (!current) throw new Error('The Game source is missing.')
        return applyGameWorkshopSetup(current, workshop.id, workshop.revision, assembly, parameters, link ?? null,
          () => crypto.randomUUID(), new Set(compositions.map(item => item.id)))
      })
      if (result === false) return 'The assembly could not be applied. Review its source and try again.'
    } catch (reason) { return reason instanceof Error ? reason.message : String(reason) }
  }

  return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
    <h2 ref={heading} tabIndex={-1} className={styles.dockTitle}>Inspector <small>Object definition</small></h2>
    <div className={styles.dockContent} key={inspection.id}>
      <fieldset className={styles.fields}>
        <legend>Shared source</legend>
        <button type="button" className="desktop-project-button" onClick={onBack}>
          {hasActor ? 'Back to scene instance' : 'Back to scene'}
        </button>
        {definition ? <>
          <NameField label="Definition name" value={definition.name} disabled={disabled}
            onChange={name => onEdit('Rename object definition', current => {
              if (!current) throw new Error('The Game source is missing.')
              return renameGameObjectDefinition(current, definition, name)
            })} />
          <dl className={styles.sourceDetails}>
            <dt>Source revision</dt><dd>Revision {definition.revision}</dd>
            <dt>Linked actors</dt><dd>{references}</dd>
            {definition.assembly && <><dt>Assembly members</dt><dd>{definition.assembly.members.length}</dd></>}
          </dl>
          <button type="button" className="desktop-project-button" disabled={disabled} aria-haspopup="dialog"
            onClick={() => setWorkshop(definition)}>Open Object Workshop</button>
        </> : <p role="status">The object definition is missing. Undo can restore its source.</p>}
      </fieldset>
      {definition && <GameComponentWorkshop source={source} definition={definition}
        disabled={disabled} compositions={compositions} onOpenComposition={onOpenComposition} onEdit={onEdit}
        onCreateComposition={onCreateComposition} initialComponentId={inspection.componentId}
        onComponentSelect={onComponentSelect} />}
      {definition && workshop?.id === definition.id && <GameObjectWorkshop definition={definition} disabled={disabled}
        compositions={compositions} renderVisual={renderVisual} setupFlows={source.setupFlows}
        onApply={applyWorkshop} onClose={() => setWorkshop(undefined)} />}
    </div>
  </aside>
}
