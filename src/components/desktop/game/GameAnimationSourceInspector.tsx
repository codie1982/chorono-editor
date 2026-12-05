'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { GameAnimationAuthoringEdit } from '@/lib/game/animation/animationAuthoring'
import type { ChronoScene } from '@/lib/types'
import type { BaseSMTransition, SMGuard } from '@/lib/types/statemachine-base'
import type { ChronoSMState, StateMachineDefinition } from '@/lib/types/statemachine-chorono'
import { NameField, NumberField } from './GameInspectorInputs'
import type { GameAnimationSelection } from './GameAnimationGraph'
import styles from './gameAnimationDocument.module.css'
import fields from './gameWorkspace.module.css'

export type EditAnimationSource = (edit: GameAnimationAuthoringEdit) => boolean
export type AnimationAddForm = 'state' | 'transition'

const numericOperators: readonly SMGuard['op'][] = ['>', '>=', '<', '<=', '==', '!=']
const equalityOperators: readonly SMGuard['op'][] = ['==', '!=']

/** Expose editable State fields from the shared 2D graph. Duration and loop
 * belong to the referenced clip and are inspected through Open Clip Source. */
export function AnimationStateFields({ state, initialStateId, scene, disabled, onEdit }: {
  state: ChronoSMState
  initialStateId: string
  scene: ChronoScene
  disabled: boolean
  onEdit: EditAnimationSource
}) {
  const update = (patch: Extract<GameAnimationAuthoringEdit, { kind: 'state' }>['patch']) =>
    onEdit({ kind: 'state', stateId: state.id, patch })

  return <div className={styles.authoringFields}>
    <NameField label="State name" value={state.name} disabled={disabled} onChange={name => update({ name })} />
    <label className={fields.field}>
      <span>2D Clip</span>
      <select value={state.timelineId} className={fields.input} disabled={disabled || state.speedBlend !== undefined}
        onChange={event => update({ timelineId: event.currentTarget.value })}>
        {!scene.timelines.some(clip => clip.id === state.timelineId) && <option value={state.timelineId}>Missing clip</option>}
        {scene.timelines.map(clip => <option key={clip.id} value={clip.id}>{clip.id}</option>)}
      </select>
    </label>
    <NumberField label="Playback Rate" unit="×" value={state.speed ?? 1} min={0.01} step={0.01} resetValue={1}
      disabled={disabled} sourceRevision={state} onChange={speed => update({ speed })} />
    {state.id !== initialStateId && <button className="desktop-project-button" type="button" disabled={disabled}
      onClick={() => onEdit({ kind: 'initialState', stateId: state.id })}>Set Initial State</button>}
  </div>
}

/** Edit a shared edge with one source command per committed field. A typed
 * parameter determines the guard operators and input control. */
export function AnimationTransitionFields({ transition, scene, speedParameterId, disabled, onEdit }: {
  transition: BaseSMTransition
  scene: ChronoScene
  speedParameterId?: string
  disabled: boolean
  onEdit: EditAnimationSource
}) {
  const { guard } = transition
  const parameters = scene.parameters ?? []
  const parameter = parameters.find(item => item.id === guard?.param)
  const operatorOptions = parameter?.type === 'number' ? numericOperators : equalityOperators
  const update = (patch: Extract<GameAnimationAuthoringEdit, { kind: 'transition' }>['patch']) =>
    onEdit({ kind: 'transition', transitionId: transition.id, patch })
  const updateGuard = (partial: Partial<SMGuard>) => guard && update({ guard: { ...guard, ...partial } })

  /** Change the entire guard so it remains valid when parameter type changes. */
  const chooseParameter = (id: string) => {
    if (!id) { update({ guard: undefined }); return }
    const next = parameters.find(item => item.id === id)
    if (!next) return
    update({ guard: { param: id, op: next.type === 'number' ? '>=' : '==', value: next.defaultValue } })
  }

  return <div className={styles.authoringFields}>
    <label className={fields.field}>
      <span>Guard parameter</span>
      <select value={guard?.param ?? ''} className={fields.input} disabled={disabled}
        onChange={event => chooseParameter(event.currentTarget.value)}>
        <option value="">No guard</option>
        {guard && !parameter && <option value={guard.param}>Missing parameter</option>}
        {parameters.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {guard && parameter && <>
      <label className={fields.field}>
        <span>Guard operator</span>
        <select value={guard.op} className={fields.input} disabled={disabled}
          onChange={event => updateGuard({ op: event.currentTarget.value as SMGuard['op'] })}>
          {operatorOptions.map(operator => <option key={operator} value={operator}>{operator}</option>)}
        </select>
      </label>
      {parameter.type === 'number' && <NumberField label="Guard value" unit={parameter.id === speedParameterId ? 'du/s' : undefined}
        value={typeof guard.value === 'number' ? guard.value : 0} step={0.1} disabled={disabled} sourceRevision={transition}
        onChange={value => updateGuard({ value })} />}
      {parameter.type === 'boolean' && <label className={fields.field}>
        <span>Guard value</span>
        <select value={String(guard.value)} className={fields.input} disabled={disabled}
          onChange={event => updateGuard({ value: event.currentTarget.value === 'true' })}>
          <option value="true">True</option><option value="false">False</option>
        </select>
      </label>}
      {parameter.type !== 'number' && parameter.type !== 'boolean' && <label className={fields.field}>
        <span>Guard value</span>
        <input key={JSON.stringify([parameter.id, guard.value])} className={fields.input} defaultValue={String(guard.value)} disabled={disabled}
          onBlur={event => {
            const next = event.currentTarget.value
            if (next !== guard.value && !updateGuard({ value: next })) event.currentTarget.value = String(guard.value)
          }} onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
            if (event.key === 'Escape') { event.stopPropagation(); event.currentTarget.value = String(guard.value) }
          }} />
      </label>}
    </>}
    <NumberField label="Priority" value={transition.priority ?? 0} step={1} resetValue={0}
      disabled={disabled} sourceRevision={transition} onChange={priority => update({ priority })} />
    <NumberField label="Blend Duration" unit="ms" value={transition.blendMs ?? 0} min={0} step={1} resetValue={0}
      disabled={disabled} sourceRevision={transition} onChange={blendMs => update({ blendMs })} />
  </div>
}

/** Add a State from an existing clip or connect two distinct States in the
 * Inspector. Uncommitted names and endpoints remain local to the form. */
export function AnimationAddFields({ kind, machine, scene, selected, disabled, onEdit, onCancel }: {
  kind: AnimationAddForm
  machine: StateMachineDefinition
  scene: ChronoScene
  selected?: GameAnimationSelection
  disabled: boolean
  onEdit: EditAnimationSource
  onCancel(): void
}) {
  const form = useRef<HTMLFormElement>(null)
  const [name, setName] = useState('')
  const [timelineId, setTimelineId] = useState(scene.timelines[0]?.id ?? '')
  const [fromStateId, setFromStateId] = useState(selected?.type === 'state' ? selected.id : machine.initialStateId)
  const [toStateId, setToStateId] = useState(machine.states.find(state => state.id !== fromStateId)?.id ?? '')
  const valid = kind === 'state'
    ? Boolean(name.trim() && scene.timelines.some(clip => clip.id === timelineId))
    : Boolean(fromStateId && toStateId && fromStateId !== toStateId)
  useEffect(() => { form.current?.querySelector<HTMLElement>('input, select')?.focus() }, [])

  /** Apply a draft only after its required clip or endpoints have been chosen. */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (disabled || !valid) return
    const edit: GameAnimationAuthoringEdit = kind === 'state' ? { kind: 'addState', name: name.trim(), timelineId }
      : { kind: 'addTransition', fromStateId, toStateId }
    if (onEdit(edit)) onCancel()
  }

  return <form ref={form} className={styles.authoringFields} onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      onCancel()
    }
  }}>
    <h4>{kind === 'state' ? 'New State' : 'New Transition'}</h4>
    {kind === 'state' ? <>
      <label className={fields.field}>
        <span>New state name</span>
        <input value={name} className={fields.input} maxLength={100} required disabled={disabled}
          onChange={event => setName(event.currentTarget.value)} />
      </label>
      <label className={fields.field}>
        <span>New state clip</span>
        <select value={timelineId} className={fields.input} disabled={disabled}
          onChange={event => setTimelineId(event.currentTarget.value)}>
          {!scene.timelines.length && <option value="">No 2D clips</option>}
          {scene.timelines.map(clip => <option key={clip.id} value={clip.id}>{clip.id}</option>)}
        </select>
      </label>
    </> : <>
      <label className={fields.field}>
        <span>From State</span>
        <select value={fromStateId} className={fields.input} disabled={disabled} onChange={event => {
          const id = event.currentTarget.value
          setFromStateId(id)
          if (id === toStateId) setToStateId(machine.states.find(state => state.id !== id)?.id ?? '')
        }}>
          {machine.states.map(state => <option key={state.id} value={state.id}>{state.name}</option>)}
        </select>
      </label>
      <label className={fields.field}>
        <span>To State</span>
        <select value={toStateId} className={fields.input} disabled={disabled}
          onChange={event => setToStateId(event.currentTarget.value)}>
          {machine.states.filter(state => state.id !== fromStateId).map(state =>
            <option key={state.id} value={state.id}>{state.name}</option>)}
        </select>
      </label>
    </>}
    <div className={styles.buttons}>
      <button className="desktop-project-button" type="button" onClick={onCancel}>Cancel</button>
      <button className="desktop-project-button desktop-primary" type="submit" disabled={disabled || !valid}>
        {kind === 'state' ? 'Create State' : 'Create Transition'}
      </button>
    </div>
  </form>
}
