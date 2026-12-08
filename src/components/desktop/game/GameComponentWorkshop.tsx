'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import {
  applyGameComponentFieldToSource, editGameComponents, editGameDefinitionComponents, gameComponentEditIssue, type GameComponentEdit,
} from '@/lib/game/componentAuthoring'
import {
  GAME_COMPONENT_FIELDS, GAME_COMPONENT_TYPES, isGameComponentType, planGameComponentAddition, type GameComponentType,
} from '@/lib/game/componentRegistry'
import { resolveGameComponents } from '@/lib/game/project'
import type { EntityDefinition, GameComponent, GameComponentFieldOverride, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { GameComponentApplyDialog } from './GameComponentApplyDialog'
import { GameComponentFields } from './GameComponentFields'
import { GameComponentPicker } from './GameComponentPicker'
import type { GameCompositionOption, GameSourceEdit } from './gameAuthoring'
import styles from './gameComponentWorkshop.module.css'
import workspaceStyles from './gameWorkspace.module.css'

type ComponentTarget = Parameters<typeof gameComponentEditIssue>[1]
type WorkshopScope =
  | { level: Level; entity: SceneEntity; definition?: never; onOpenDefinition?(id: string, componentId?: string): void; onBack?: never }
  | { definition: EntityDefinition; level?: never; entity?: never; onOpenDefinition?: never; onBack?(): void }

interface PickerTarget {
  target: ComponentTarget
  entity?: SceneEntity
  linkedDefinition?: EntityDefinition
}

interface FieldProposal {
  levelId: string
  entityId: string
  definition: EntityDefinition
  patch: GameComponentFieldOverride
  instanceValue: string
  sourceValue: string
  linkedCount: number
}

/** The same component ID may occur in different owner arrays in a legacy
 * project. Qualify the local selection key with the stable effective role. */
function componentRole(component: GameComponent): string {
  return component.type === 'unknown' ? `extension/${component.typeId}` : component.type
}

/** Preserve both identity and role when matching a scene row to UI selection. */
function componentKey(component: GameComponent): string { return `${componentRole(component)}/${component.id}` }

/** Render labels using the same registration that owns validation and defaults. */
function componentLabel(component: GameComponent): string {
  if (isGameComponentType(component.type)) return GAME_COMPONENT_TYPES[component.type].label
  return component.type === 'unknown' ? component.typeId : component.type
}

/** Prevent a picker draft from applying to a scene instance or inherited
 * default that changed after the user opened it. The domain also validates
 * the candidate against the latest level and linked instances. */
function requirePickerTarget(current: GameProjectSourceV1, capture: PickerTarget): void {
  if ('definition' in capture.target) return
  const { levelId, entityId } = capture.target
  const actor = current.levels.find(level => level.id === levelId)?.entities.find(entity => entity.id === entityId)
  const definition = actor?.definitionId ? current.definitions.find(item => item.id === actor.definitionId) : undefined
  if (actor !== capture.entity || definition?.revision !== capture.linkedDefinition?.revision) {
    throw new Error('The scene instance changed. Close the picker and reopen its current components.')
  }
}

/** Edit one stable component in the current Actor or standalone definition.
 * The workbench owns selection and draft focus. Source edits and Undo still
 * use the project command owner, and Play keeps a separate runtime snapshot. */
export function GameComponentWorkshop(props: WorkshopScope & {
  source: GameProjectSourceV1
  disabled: boolean
  compositions: readonly GameCompositionOption[]
  initialComponentId?: string
  initialComponentRole?: string
  focusInitialComponent?: boolean
  onComponentSelect?(id: string, role: string): void
  onOpenComposition(id: string): void
  onCreateComposition?(): void
  onEdit: GameSourceEdit
}) {
  const { source, level, entity, definition, disabled, compositions, initialComponentId, initialComponentRole, focusInitialComponent,
    onComponentSelect, onOpenComposition, onOpenDefinition, onBack, onCreateComposition, onEdit } = props
  const inherited = entity?.definitionId ? source.definitions.find(item => item.id === entity.definitionId) : undefined
  const effective = definition ? definition.components : resolveGameComponents(entity!, inherited)
  const owned = definition?.components ?? entity?.components ?? []
  const initial = effective.find(component => component.id === initialComponentId
    && (initialComponentRole === undefined || componentRole(component) === initialComponentRole))
    ?? effective.find(component => componentRole(component) === initialComponentRole)
  const [selection, setSelection] = useState(() => initial ? { id: initial.id, role: componentRole(initial) } : undefined)
  const [picker, setPicker] = useState<PickerTarget>()
  const [proposal, setProposal] = useState<FieldProposal>()
  const [error, setError] = useState<string>()
  const stackDescription = useId()
  const selected = (selection && effective.find(component => component.id === selection.id && componentRole(component) === selection.role))
    ?? (selection && effective.find(component => componentRole(component) === selection.role))
    ?? effective[0]
  const selectedKey = selected && componentKey(selected)
  const stack = useRef<HTMLUListElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef(focusInitialComponent)

  useEffect(() => {
    if (!pendingFocus.current || picker) return
    const row = Array.from(stack.current?.querySelectorAll('button') ?? []).find(button => button.dataset.componentKey === selectedKey)
    const control = row ?? addButton.current
    if (!control) return
    control.focus()
    pendingFocus.current = false
  }, [selectedKey, picker])

  const target: ComponentTarget = definition ? { definition } : { levelId: level!.id, entityId: entity!.id }
  const sourceComponent = selected && inherited?.components.find(component => componentRole(component) === componentRole(selected))
  const ownsSelected = !!selected && owned.some(component => componentKey(component) === selectedKey)
  const removeIssue = selected && ownsSelected && isGameComponentType(selected.type)
    ? gameComponentEditIssue(source, target, { kind: 'remove', role: selected.type }) : undefined
  const hasPlayer = effective.some(component => component.type === 'player2d')

  /** Preserve the command owner's validation and also surface rejected drafts
   * next to the relevant UI action. A failure publishes no source or history. */
  const transact = (label: string, update: (current: GameProjectSourceV1) => GameProjectSourceV1) => {
    let issue: string | undefined
    try {
      const success = onEdit(label, current => {
        if (!current) throw new Error('The Game source is missing.')
        try { return update(current) }
        catch (reason) { issue = reason instanceof Error ? reason.message : String(reason); throw reason }
      })
      return success === false ? issue ?? 'The component edit could not be applied.' : undefined
    } catch (reason) { return reason instanceof Error ? reason.message : String(reason) }
  }

  /** Dispatch the edit against the captured owner while keeping other
   * instances, source defaults and dependencies under domain validation. */
  const editAt = (current: GameProjectSourceV1, owner: ComponentTarget, edit: GameComponentEdit) => 'definition' in owner
    ? editGameDefinitionComponents(current, owner.definition, edit)
    : editGameComponents(current, owner.levelId, owner.entityId, edit)

  /** Change the active stack row without editing the component document. */
  const select = (id: string, role: string) => {
    setSelection({ id, role })
    setError(undefined)
    onComponentSelect?.(id, role)
  }

  /** Use the same registry order as the command: required providers receive
   * identities first, then the requested role. Focus that role on success. */
  const add = (role: GameComponentType, compositionId?: string) => {
    if (!picker) return 'The component picker has closed.'
    let id: string | undefined
    const issue = transact(`Add ${GAME_COMPONENT_TYPES[role].label}`, current => {
      requirePickerTarget(current, picker)
      return editAt(current, picker.target, { kind: 'add', role, compositionId, nextId: () => (id = crypto.randomUUID()) })
    })
    if (issue) return issue
    if (!id) return 'The component was not created.'
    pendingFocus.current = true
    select(id, role)
    setPicker(undefined)
  }

  /** Navigate the visible stack without taking arrow keys from field editors. */
  const navigate = (event: KeyboardEvent<HTMLUListElement>) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    const rows = Array.from(event.currentTarget.querySelectorAll('button'))
    const index = rows.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    const targetIndex = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
      : (index + (event.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length
    event.preventDefault()
    rows[targetIndex]?.focus()
  }

  return <section aria-label="Component View">
    <fieldset className={workspaceStyles.fields}>
      <legend>Component View</legend>
      <div className={styles.summary}>
        <p className={styles.scopeText}><strong>{definition ? 'Object definition' : 'Scene instance'}</strong>
          {definition ? ` · ${definition.name} · Revision ${definition.revision}` : entity && ` · ${entity.name}`}
        </p>
        <button type="button" ref={addButton} className="desktop-project-button" disabled={disabled}
          onClick={() => setPicker({ target, entity, linkedDefinition: inherited })}>Add Component</button>
      </div>
      {inherited && onOpenDefinition && <button type="button" className="desktop-project-button" disabled={disabled}
        onClick={() => {
          if (selected) onComponentSelect?.(selected.id, componentRole(selected))
          onOpenDefinition(inherited.id, sourceComponent?.id)
        }}>Edit definition components</button>}
      {onBack && <button type="button" className="desktop-project-button" onClick={onBack}>Back to scene instance</button>}
      {effective.length ? <ul ref={stack} className={styles.stack} aria-label="Component stack" onKeyDown={navigate}>
        {effective.map((component, index) => {
          const key = componentKey(component)
          const matchesSource = inherited?.components.some(item => componentRole(item) === componentRole(component))
          const full = owned.some(item => componentKey(item) === key)
          const sparse = entity?.componentFieldOverrides?.some(patch => GAME_COMPONENT_FIELDS[patch.field].role === component.type)
          const scope = !isGameComponentType(component.type) ? 'Unsupported' : definition ? 'Source'
            : matchesSource ? full || sparse ? 'Overridden' : 'Inherited' : 'Local'
          const label = componentLabel(component)
          const description = `${stackDescription}-${index}`
          return <li key={key}><button type="button" className={workspaceStyles.row} aria-label={`Select ${label}`}
            aria-pressed={key === selectedKey} aria-describedby={description} data-component-key={key} tabIndex={key === selectedKey ? 0 : -1}
            onClick={() => select(component.id, componentRole(component))}>
            <span className={styles.stackName}>{label}</span>
            <small id={description} className={styles.badge} data-scope={scope === 'Overridden' ? 'override' : scope.toLowerCase()}>{scope}</small>
          </button></li>
        })}
      </ul> : <p className={styles.help}>No components.</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </fieldset>

    {selected && !isGameComponentType(selected.type) && <fieldset className={workspaceStyles.fields}>
      <legend>{componentLabel(selected)}</legend>
      <p className={styles.help}>Unsupported component · {selected.id}</p>
    </fieldset>}
    {selected && selected.type !== 'unknown' && isGameComponentType(selected.type) && <GameComponentFields key={selectedKey} component={selected}
      owned={ownsSelected} shared={sourceComponent} sparse={entity?.componentFieldOverrides} player={hasPlayer}
      disabled={disabled} compositions={compositions} removeIssue={removeIssue} onOpenComposition={onOpenComposition}
      onChange={(label, edit) => setError(transact(label, current => editAt(current, target, edit)))}
      onRemove={() => {
        const role = selected.type
        const issue = transact(`Remove ${componentLabel(selected)}`, current => editAt(current, target, { kind: 'remove', role }))
        setError(issue)
        if (!issue) pendingFocus.current = true
      }}
      onApply={level && entity && inherited ? (patch, instanceValue, sourceValue) => setProposal({
        levelId: level.id, entityId: entity.id, patch, instanceValue, sourceValue, definition: inherited,
        linkedCount: source.levels.reduce((count, item) => count + item.entities.filter(actor => actor.definitionId === inherited.id).length, 0),
      }) : undefined} />}

    {picker && <GameComponentPicker compositions={compositions} disabled={disabled}
      addedRoles={role => planGameComponentAddition(effective, role)}
      issue={(role, compositionId) => {
        try { requirePickerTarget(source, picker) }
        catch (reason) { return reason instanceof Error ? reason.message : String(reason) }
        return gameComponentEditIssue(source, picker.target, { kind: 'add', role, compositionId })
      }}
      onAdd={add} onClose={() => setPicker(undefined)}
      onChooseCode={entity && effective.every(item => item.type !== 'player2d') ? () => {
        const document = addButton.current?.ownerDocument
        const inspector = addButton.current?.closest('aside')
        setPicker(undefined)
        document?.defaultView?.requestAnimationFrame(() => inspector?.querySelector<HTMLSelectElement>('[data-game-actor-behavior-source]')?.focus())
      } : undefined}
      onCreateComposition={onCreateComposition && (() => { setPicker(undefined); onCreateComposition() })} />}
    {proposal && <GameComponentApplyDialog field={GAME_COMPONENT_FIELDS[proposal.patch.field].label}
      sourceName={proposal.definition.name} sourceRevision={proposal.definition.revision}
      instanceValue={proposal.instanceValue} sourceValue={proposal.sourceValue} linkedCount={proposal.linkedCount} disabled={disabled}
      onClose={() => setProposal(undefined)} onApply={() => {
        const issue = transact('Apply component field to source', current =>
          applyGameComponentFieldToSource(current, proposal.levelId, proposal.entityId, proposal.definition, proposal.patch))
        if (!issue) setProposal(undefined)
        return issue
      }} />}
  </section>
}
