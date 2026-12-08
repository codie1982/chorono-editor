'use client'

import { useMemo, useState } from 'react'
import { gameAnimationGroundedCandidates, resolveGameAnimationBinding } from '@/lib/game/animation/animationBinding'
import { setGameActorAnimationBinding } from '@/lib/game/componentAuthoring'
import { resolveGameComponents } from '@/lib/game/project'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import type { GameAnimationDocumentRequest } from './GameAnimationDocument'
import type { GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

interface ActorAnimationFieldsProps {
  project: GameProjectSourceV1
  level: Level
  actor: SceneEntity
  compositions?: ReadonlyMap<string, ChronoScene>
  disabled: boolean
  canCreate?: boolean
  onEdit: GameSourceEdit
  onOpen(request: GameAnimationDocumentRequest): void
}

/** Author durable movement references into the Actor's effective 2D
 * source, and open the separately owned workbench for that Actor. */
export function GameAnimationControllerFields(props: ActorAnimationFieldsProps) {
  const { actor, project, compositions } = props
  const definition = project.definitions.find(item => item.id === actor.definitionId)
  const components = resolveGameComponents(actor, definition)
  const visual = components.find(component => component.type === 'visual2d')
  const controller = components.find(component => component.type === 'animationController2d')
  if (!visual && !controller) return null
  const compositionId = visual?.compositionId
  const composition = compositionId ? compositions?.get(compositionId) : undefined
  const sideScrollerPlayer = !!props.level.physics2d && components.some(component => component.type === 'player2d')
  return <AnimationBindingForm key={JSON.stringify([compositionId, controller?.stateMachineId, controller?.speedParameterId, controller?.groundedParameterId])}
    {...props} composition={composition} compositionId={compositionId}
    savedMachine={controller?.stateMachineId} savedSpeed={controller?.speedParameterId}
    savedGrounded={controller?.groundedParameterId} sideScrollerPlayer={sideScrollerPlayer} />
}

/** Hold drafts outside history. A repeated Apply leaves source unchanged and
 * draft validation uses the same resolver as the Play and Build paths. */
function AnimationBindingForm({ actor, level, composition, compositionId, savedMachine, savedSpeed, savedGrounded, sideScrollerPlayer,
  disabled, canCreate, onEdit, onOpen }: ActorAnimationFieldsProps & {
    composition?: ChronoScene
    compositionId?: string
    savedMachine?: string
    savedSpeed?: string
    savedGrounded?: string
    sideScrollerPlayer: boolean
  }) {
  const [stateMachineId, selectMachine] = useState(savedMachine ?? '')
  const [speedParameterId, selectSpeed] = useState(savedSpeed ?? '')
  const [groundedParameterId, selectGrounded] = useState(savedGrounded ?? '')
  const [error, setError] = useState<string>()
  const states = composition?.stateMachines ?? []
  const parameters = composition?.parameters?.filter(parameter => parameter.type === 'number') ?? []
  const groundedCandidates = composition ? gameAnimationGroundedCandidates(composition) : []
  const dirty = stateMachineId !== (savedMachine ?? '') || speedParameterId !== (savedSpeed ?? '')
    || groundedParameterId !== (savedGrounded ?? '')
  const issue = useMemo(() => {
    if (!composition) return 'Link a saved 2D composition on Visual.'
    if (!(composition.stateMachines?.length)) return canCreate ? 'Create a controller for the linked 2D composition.'
      : 'Add a State Machine to the linked 2D composition.'
    if (!composition.parameters?.some(parameter => parameter.type === 'number')) return 'Add a number parameter to the linked 2D composition.'
    if (!stateMachineId || !speedParameterId) return undefined
    try { resolveGameAnimationBinding(composition, { stateMachineId, speedParameterId, groundedParameterId }) }
    catch (cause) { return cause instanceof Error ? cause.message : String(cause) }
  }, [canCreate, composition, stateMachineId, speedParameterId, groundedParameterId])

  /** Recheck provider identity before applying a draft to the current Actor. */
  const apply = () => {
    if (disabled || !composition || !stateMachineId || !speedParameterId || issue || !dirty) return
    let applyIssue: string | undefined
    try {
      const result = onEdit('Set Animation Controller binding', project => {
        try {
          const current = project?.levels.find(item => item.id === level.id)?.entities.find(item => item.id === actor.id)
          if (!project || !current) throw new Error('The Actor is no longer available.')
          const definition = project.definitions.find(item => item.id === current.definitionId)
          const visual = resolveGameComponents(current, definition).find(component => component.type === 'visual2d')
          if (visual?.compositionId !== compositionId) throw new Error('The Actor’s visual source changed. Choose its current controller.')
          return setGameActorAnimationBinding(project, level.id, actor.id, { stateMachineId, speedParameterId, groundedParameterId },
            () => crypto.randomUUID())
        } catch (cause) {
          applyIssue = cause instanceof Error ? cause.message : String(cause)
          throw cause
        }
      })
      setError(result === false ? applyIssue ?? 'The Animation Controller binding could not be saved.' : undefined)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  return <fieldset className={styles.fields}>
    <legend>Animation Controller</legend>
    <label className={styles.field}>
      <span>State Machine</span>
      <select className={styles.input} disabled={disabled || !composition} value={stateMachineId} onChange={event => {
        const id = event.currentTarget.value
        selectMachine(id)
        setError(undefined)
        const machine = states.find(item => item.id === id)
        const guardedParameters = new Set(machine?.transitions.map(transition => transition.guard?.param))
        const candidates = parameters.filter(parameter => guardedParameters.has(parameter.id))
        if (!speedParameterId && candidates.length === 1) selectSpeed(candidates[0].id)
      }}>
        <option value="">Choose a State Machine</option>
        {!!stateMachineId && !states.some(item => item.id === stateMachineId) &&
          <option value={stateMachineId}>Missing State Machine</option>}
        {states.map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
      </select>
    </label>
    <label className={styles.field}>
      <span>Physics Speed parameter</span>
      <select className={styles.input} disabled={disabled || !composition} value={speedParameterId} onChange={event => {
        selectSpeed(event.currentTarget.value); setError(undefined)
      }}>
        <option value="">Choose a numeric parameter</option>
        {!!speedParameterId && !parameters.some(item => item.id === speedParameterId) &&
          <option value={speedParameterId}>Missing or non-numeric parameter</option>}
        {parameters.map(parameter => <option key={parameter.id} value={parameter.id}>{parameter.name}</option>)}
      </select>
    </label>
    {(sideScrollerPlayer || !!savedGrounded) && <label className={styles.field}>
      <span>Physics Grounded parameter</span>
      <select className={styles.input} disabled={disabled || !composition} value={groundedParameterId} onChange={event => {
        selectGrounded(event.currentTarget.value); setError(undefined)
      }}>
        <option value="">Use 2D default</option>
        {!!groundedParameterId && !groundedCandidates.some(item => item.id === groundedParameterId) &&
          <option value={groundedParameterId}>Missing or non-Boolean parameter</option>}
        {groundedCandidates.map(parameter => <option key={parameter.id} value={parameter.id}>{parameter.name}</option>)}
      </select>
    </label>}
    {issue && <p role="status">{issue}</p>}
    {error && <p role="alert">{error}</p>}
    <div className={styles.groupActions}>
      <button type="button" className="desktop-project-button desktop-primary" onClick={apply}
        disabled={disabled || !composition || !stateMachineId || !speedParameterId || !!issue || !dirty}>Apply binding</button>
      {!!savedMachine && <button type="button" className="desktop-project-button" data-game-animation-actor={actor.id}
        data-game-animation-level={level.id} disabled={!composition}
        onClick={event => onOpen({ actorId: actor.id, levelId: level.id, opener: event.currentTarget })}>
        Open Animation Controller
      </button>}
      {canCreate && <button type="button" className="desktop-project-button" data-game-animation-actor={actor.id}
        data-game-animation-level={level.id} disabled={disabled || !composition}
        onClick={event => onOpen({ actorId: actor.id, levelId: level.id, opener: event.currentTarget, mode: 'create' })}>
        Create Animation Controller…
      </button>}
    </div>
  </fieldset>
}
