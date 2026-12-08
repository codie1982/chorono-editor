'use client'

import {
  addGameComponents, GAME_COMPONENT_FIELDS, GAME_TRANSFORM_FIELDS, gameShape2DDefaults,
  gameComponentSetIssue, isGameComponentType, isGameShape2DKind, makeGameComponentFieldOverride,
  planGameComponentAddition, replaceGameComponentField,
} from '@/lib/game/componentRegistry'
import type { GameCollisionRole, GameCollisionShape } from '@/lib/game/collisionAuthoring'
import type { GameAssemblyHinge, GameAssemblyMember, GameComponent, GameComponentField } from '@/lib/game/types'
import { NameField, NumberField } from './GameInspectorInputs'
import { GameShapeFieldInput } from './GameShapeFieldInput'
import type { GameCompositionOption } from './gameAuthoring'
import { gameActorRows } from './gameInspection'
import styles from './gameObjectWorkshop.module.css'

const poseFields = ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const
const shapeFields = ['width', 'height'] as const
const defaultHingeAngle = 90
const collisionRoles = ['boxCollider2d', 'trigger2d'] as const
const collisionNames = { boxCollider2d: 'Box', trigger2d: 'Sensor' } as const

/** Expose singleton collision roles as optional source data. The existing
 * component registry supplies availability, dimensions, units and defaults. */
function GameObjectMemberPhysics({ member, disabled, onChange }: {
  member: GameAssemblyMember
  disabled: boolean
  onChange(components: readonly GameComponent[]): void
}) {
  const shape = member.components.find(component => component.type === 'shape2d')
  const collision = (role: GameCollisionRole) => member.components.find((component): component is GameCollisionShape => component.type === role)
  return <fieldset className={styles.fields}>
    <legend>Collision</legend>
    <div className={styles.physicsActions}>
      {collisionRoles.filter(role => !collision(role)).map(role => {
        let issue: string | undefined
        try { planGameComponentAddition(member.components, role) }
        catch (cause) { issue = cause instanceof Error ? cause.message : String(cause) }
        return <button key={role} type="button" className="desktop-project-button" disabled={disabled || !!issue} title={issue}
          onClick={() => {
            const components = addGameComponents(member.components, role, () => crypto.randomUUID())
            onChange(role === 'boxCollider2d' && shape ? components.map(component => component.type === role
              ? { ...component, width: shape.width, height: shape.height } : component) : components)
          }}>Add {collisionNames[role]}</button>
      })}
    </div>
    {collisionRoles.map(role => {
      const component = collision(role)
      if (!component) return null
      const remaining = member.components.filter(item => item !== component)
      const removeIssue = gameComponentSetIssue(remaining.map(item => item.type).filter(isGameComponentType))
      const fields = component.type === 'trigger2d'
        ? ['trigger2d.width', 'trigger2d.height', 'trigger2d.priority'] as const
        : ['boxCollider2d.width', 'boxCollider2d.height'] as const
      return <fieldset key={role} className={styles.fields}>
        <legend>{collisionNames[role]}</legend>
        {fields.map(key => {
          const field = GAME_COMPONENT_FIELDS[key]
          const value = field.property === 'priority' ? component.type === 'trigger2d' ? component.priority : field.defaultValue : component[field.property]
          const resetValue = role === 'boxCollider2d' && shape && field.property !== 'priority' ? shape[field.property] : field.defaultValue
          return <NumberField key={key} label={field.label} unit={field.unit ? 'du' : undefined} value={value} disabled={disabled}
            resetValue={resetValue} min={field.min} max={field.max} step={field.step} onChange={next => {
              const patch = makeGameComponentFieldOverride(key, next)
              if (patch) onChange(replaceGameComponentField(member.components, patch))
            }} />
        })}
        <button type="button" className="desktop-project-button" disabled={disabled || !!removeIssue} title={removeIssue}
          onClick={() => onChange(remaining)}>Remove {collisionNames[role]}</button>
      </fieldset>
    })}
  </fieldset>
}

/** Edit one source member in its parent-local coordinates. Keeping a member's
 * authored pose on reparent lets the new parent determine its world pose. */
export function GameObjectMemberFields({ member, members, compositions, disabled, onChange }: {
  member: GameAssemblyMember
  members: readonly GameAssemblyMember[]
  compositions: readonly GameCompositionOption[]
  disabled: boolean
  onChange(next: GameAssemblyMember): void
}) {
  const rows = gameActorRows(members)
  const index = rows.findIndex(row => row.entity.id === member.id)
  const descendantIds = new Set<string>()
  for (let next = index + 1; next < rows.length && rows[next].depth > rows[index].depth; next++) {
    descendantIds.add(rows[next].entity.id)
  }
  const parents = rows.filter(({ entity }) => entity.id !== member.id && !descendantIds.has(entity.id))
  const visual = member.components.find(component => component.type === 'shape2d' || component.type === 'visual2d')
  const compositionId = visual?.type === 'visual2d' ? visual.compositionId : undefined

  /** Preserve unrelated components when selecting another visual source. */
  const setSource = (value: string) => {
    if (value === visual?.type) return
    let components = member.components.filter(component => component !== visual)
    if (value === 'shape2d' || value === 'visual2d') {
      if (value === 'visual2d' && !compositions.length) return
      components = [...addGameComponents(components, value, () => crypto.randomUUID(), compositions[0]?.id)]
    }
    onChange({ ...member, components })
  }

  /** Apply a registered property while retaining the visual's component ID. */
  const setField = (field: GameComponentField, value: unknown) => {
    const patch = makeGameComponentFieldOverride(field, value)
    if (patch) onChange({ ...member, components: replaceGameComponentField(member.components, patch) })
  }

  return <div className={styles.controlStack}>
    <NameField label="Name" value={member.name} disabled={disabled} onChange={name => onChange({ ...member, name })} />
    <label className={styles.control}>
      <span>Parent</span>
      <select value={member.parentId ?? ''} disabled={disabled}
        onChange={event => onChange({ ...member, parentId: event.currentTarget.value || undefined })}>
        <option value="">Object root</option>
        {parents.map(({ entity }) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
      </select>
    </label>
    <fieldset className={styles.fields}>
      <legend>Local transform</legend>
      {poseFields.map(key => {
        const field = GAME_TRANSFORM_FIELDS[key]
        const position = key === 'x' || key === 'y'
        return <NumberField key={key} label={position ? `Local ${field.label}` : field.label} unit={position ? 'du' : field.unit}
          value={member.transform[key]} resetValue={field.defaultValue} min={field.min} max={field.max} step={field.step} disabled={disabled}
          onChange={value => onChange({ ...member, transform: { ...member.transform, [key]: value } })} />
      })}
    </fieldset>
    <label className={styles.control}>
      <span>Source</span>
      <select value={visual?.type ?? 'none'} disabled={disabled} onChange={event => setSource(event.currentTarget.value)}>
        <option value="none">No visual</option>
        <option value="shape2d">Shape2D</option>
        <option value="visual2d" disabled={!compositions.length && !compositionId}>Linked 2D composition</option>
      </select>
    </label>
    {compositionId && <label className={styles.control}>
      <span>Composition</span>
      <select value={compositionId} disabled={disabled} onChange={event => setField('visual2d.compositionId', event.currentTarget.value)}>
        {!compositions.some(composition => composition.id === compositionId) && <option value={compositionId}>Missing · {compositionId}</option>}
        {compositions.map(composition => <option key={composition.id} value={composition.id}>{composition.name}</option>)}
      </select>
    </label>}
    {visual?.type === 'shape2d' && <fieldset className={styles.fields}>
      <legend>Shape2D</legend>
      <GameShapeFieldInput kind="shapeKind" label="Shape" value={visual.kind} disabled={disabled}
        onChange={kind => { if (isGameShape2DKind(kind)) setField('shape2d.kind', kind) }} />
      {shapeFields.map(key => {
        const field = GAME_COMPONENT_FIELDS[`shape2d.${key}`]
        return <NumberField key={key} label={field.label} unit="du" value={visual[key]} disabled={disabled}
          resetValue={gameShape2DDefaults(visual.kind)[key]} min={field.min} max={field.max} step={field.step}
          onChange={value => setField(`shape2d.${key}`, value)} />
      })}
      <GameShapeFieldInput kind="color" label="Shape color" value={visual.color} disabled={disabled}
        onChange={value => setField('shape2d.color', value)} />
    </fieldset>}
    <GameObjectMemberPhysics member={member} disabled={disabled} onChange={components => onChange({ ...member, components })} />
  </div>
}

/** Bind construction to a member and edit the hinge in the member's local
 * plane. The shared plan uses half the open angle for the Ajar starting pose. */
export function GameObjectHingeFields({ members, hinge, showPose, disabled, onChange }: {
  members: readonly GameAssemblyMember[]
  hinge?: GameAssemblyHinge
  showPose: boolean
  disabled: boolean
  onChange(next: GameAssemblyHinge | undefined): void
}) {
  return <div className={styles.controlStack}>
    <label className={styles.control}>
      <span>Hinge Member</span>
      <select value={hinge?.memberId ?? ''} disabled={disabled || members.length === 0} onChange={event => {
        const memberId = event.currentTarget.value
        onChange(memberId ? { memberId, pivot: { x: 0, y: 0 }, angleDegrees: hinge?.angleDegrees ?? defaultHingeAngle,
          initialPose: hinge?.initialPose ?? 'closed' } : undefined)
      }}>
        <option value="">No hinge</option>
        {gameActorRows(members).map(({ entity }) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
      </select>
    </label>
    {hinge && <fieldset className={styles.fields}>
      <legend>Local hinge</legend>
      {(['x', 'y'] as const).map(key => <NumberField key={key} label={`Pivot ${key.toUpperCase()}`} unit="du"
        value={hinge.pivot[key]} disabled={disabled} resetValue={0} min={GAME_TRANSFORM_FIELDS[key].min} max={GAME_TRANSFORM_FIELDS[key].max}
        onChange={value => onChange({ ...hinge, pivot: { ...hinge.pivot, [key]: value } })} />)}
      <NumberField label="Open Angle" unit="°" value={hinge.angleDegrees} disabled={disabled}
        min={0} max={180} resetValue={defaultHingeAngle} onChange={angleDegrees => onChange({ ...hinge, angleDegrees })} />
      {showPose && <label className={styles.control}>
        <span>Initial Pose</span>
        <select value={hinge.initialPose} disabled={disabled} onChange={event => {
          const initialPose = event.currentTarget.value
          if (initialPose === 'closed' || initialPose === 'ajar') onChange({ ...hinge, initialPose })
        }}>
          <option value="closed">Closed</option>
          <option value="ajar">Ajar</option>
        </select>
      </label>}
    </fieldset>}
  </div>
}
