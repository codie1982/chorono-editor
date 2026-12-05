'use client'

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { gameAnimationGroundedCandidates, gameAnimationSpeedCandidates, preferredGameAnimationSpeed, resolveGameAnimationBinding,
  resolveGameAnimationMachine } from '@/lib/game/animation/animationBinding'
import type { GameAnimationAuthoringEdit } from '@/lib/game/animation/animationAuthoring'
import type { GameAnimationControllerSource, GameAnimationEvent, GameAnimationFrameSample } from '@/lib/game/animation/contracts'
import { resolveGameComponents } from '@/lib/game/project'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import type { StateMachineDefinition } from '@/lib/types/statemachine-chorono'
import { GameCompositionView } from '../GameCompositionView'
import { GameAnimationCreateDialog } from './GameAnimationCreateDialog'
import { GameAnimationGraph, animationGuardLabel, type GameAnimationSelection } from './GameAnimationGraph'
import { AnimationAddFields, AnimationStateFields, AnimationTransitionFields, type AnimationAddForm, type EditAnimationSource } from './GameAnimationSourceInspector'
import { GameSpeedBlendEditor, GameSpeedBlendReadout } from './GameAnimationSpeedBlend'
import { chronoStateTimelineIds } from '@/lib/types/statemachine-chorono'
import { NumberField } from './GameInspectorInputs'
import { useGameBehaviorDebug, type GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'
import { useGameAnimationPreview } from './useGameAnimationPreview'
import modal from './gameSetup.module.css'
import styles from './gameAnimationDocument.module.css'
import fields from './gameWorkspace.module.css'

interface AnimationActorRef {
  readonly actorId: string
  readonly levelId: string
}
type AnimationWorkbenchActor = AnimationActorRef & {
  readonly name: string
  readonly speedParameterId: string
  readonly groundedParameterId?: string
}

/** Actor requests edit the current binding. Source requests address one
 * shared 2D graph directly and can follow a known matching Actor during Play. */
export type GameAnimationDocumentRequest = { readonly opener?: HTMLElement } & (
  | (AnimationActorRef & { readonly kind?: 'actor'; readonly mode?: 'create' })
  | { readonly kind: 'source'; readonly compositionId: string; readonly machineId: string; readonly actor?: AnimationActorRef; readonly preferLibraryCard?: boolean }
  | { readonly kind: 'create-source'; readonly compositionId?: string }
)

type OpenSource = (compositionId: string, machineId: string, timelineId?: string) => void
type EditSource = (request: GameAnimationDocumentRequest, compositionId: string, edit: GameAnimationAuthoringEdit, speedParameterId?: string) => boolean
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })
const emptyCompositions: ReadonlyMap<string, ChronoScene> = new Map()

/** Own the workbench above the dock layout and reopen in the main window if
 * its detached dock closes. Borrow Actor/source IDs through Undo. */
export function GameAnimationDocument({ request, source, compositions = emptyCompositions, debug, workspace, onOpenSource, onEdit,
  onCreateSource, getLibraryOpener, locked = false, onClose }: {
  request: GameAnimationDocumentRequest
  source: GameProjectSourceV1
  compositions?: ReadonlyMap<string, ChronoScene>
  debug?: GameBehaviorDebugBridge
  workspace: RefObject<HTMLElement>
  onOpenSource?: OpenSource
  onEdit?: EditSource
  onCreateSource?(compositionId: string, edit: Extract<GameAnimationAuthoringEdit, { kind: 'create' }>): boolean
  getLibraryOpener?(compositionId: string, machineId: string): HTMLElement | undefined
  locked?: boolean
  onClose(): void
}) {
  const [detachedClosed, setDetachedClosed] = useState(false)
  const [created, setCreated] = useState(false)
  const owner = request.opener?.ownerDocument
  const detached = !detachedClosed && owner && typeof document !== 'undefined' && owner !== document ? owner.defaultView : undefined
  useEffect(() => {
    if (!detached || detached.closed) return
    const close = () => setDetachedClosed(true)
    detached.addEventListener('pagehide', close, { once: true })
    return () => detached.removeEventListener('pagehide', close)
  }, [detached])

  const close = () => {
    onClose()
    const destination = detached && !detached.closed ? detached : workspace.current?.ownerDocument.defaultView
    destination?.requestAnimationFrame(() => {
      const target = request.kind === 'source' ? getLibraryOpener?.(request.compositionId, request.machineId)
        : request.kind === 'create-source' ? undefined
          : Array.from(destination.document.querySelectorAll<HTMLButtonElement>('[data-game-animation-actor]'))
            .find(button => button.dataset.gameAnimationActor === request.actorId && button.dataset.gameAnimationLevel === request.levelId)
      const opener = request.opener?.isConnected && request.opener.ownerDocument.defaultView?.closed === false
        && !request.opener.matches(':disabled') ? request.opener : undefined
      const preferred = request.kind === 'source' && request.preferLibraryCard ? target : undefined
      const control = preferred ?? opener ?? target ?? workspace.current
      if (control?.ownerDocument !== destination.document) control?.ownerDocument.defaultView?.focus()
      control?.focus({ preventScroll: true })
    })
  }
  const librarySource = request.kind === 'source'
  const createSource = request.kind === 'create-source'
  const actorRef = librarySource ? request.actor : createSource ? undefined : request
  const actorLevel = actorRef && source.levels.find(level => level.id === actorRef.levelId)
  const actor = actorLevel?.entities.find(item => item.id === actorRef?.actorId)
  const definition = source.definitions.find(item => item.id === actor?.definitionId)
  const components = actor ? resolveGameComponents(actor, definition) : []
  const visual = components.find(component => component.type === 'visual2d')
  const binding = components.find(component => component.type === 'animationController2d')
  const compositionId = librarySource ? request.compositionId : visual?.compositionId
  const machineId = librarySource ? request.machineId : binding?.stateMachineId
  const scene = compositionId ? compositions.get(compositionId) : undefined
  const actorContext: AnimationWorkbenchActor | undefined = actorRef && actor && binding
    && visual?.compositionId === compositionId && binding.stateMachineId === machineId
    ? { actorId: actor.id, levelId: actorRef.levelId, name: actor.name, speedParameterId: binding.speedParameterId,
      groundedParameterId: binding.groundedParameterId } : undefined
  const editSource = onEdit && compositionId ? (edit: GameAnimationAuthoringEdit, speedParameterId?: string) =>
    onEdit(request, compositionId, edit, speedParameterId) : undefined
  const content = createSource && onCreateSource
    ? <GameAnimationCreateDialog compositions={compositions} compositionId={request.compositionId} locked={locked}
      onCreateSource={onCreateSource} onClose={close} />
    : !librarySource && !createSource && actor && scene && editSource && request.mode === 'create' && !created
    ? <GameAnimationCreateDialog actorName={actor.name} scene={scene} locked={locked} onClose={close}
      sideScroller={!!actorLevel?.physics2d && components.some(item => item.type === 'player2d')} onCreate={edit => {
      if (locked || !editSource(edit)) return false
      setCreated(true)
      return true
    }} />
    : scene && compositionId && machineId !== undefined && (librarySource || actorContext)
    ? <AnimationWorkbench key={JSON.stringify([compositionId, machineId, actorContext?.actorId,
      actorContext?.speedParameterId, actorContext?.groundedParameterId])}
      librarySource={librarySource} actor={actorContext} machineId={machineId} scene={scene}
      debug={debug} locked={locked} onEdit={editSource} onClose={close}
      onOpenSource={onOpenSource && ((machineId, timelineId) => {
        onClose()
        onOpenSource(compositionId, machineId, timelineId)
      })} />
    : <AnimationUnavailable librarySource={librarySource || createSource} onClose={close} />
  return detached && !detached.closed && owner
    ? createPortal(<PanelOwnerDocument.Provider value={owner}>{content}</PanelOwnerDocument.Provider>, owner.body)
    : content
}

/** Keep an invalidated document closeable after its source is removed. */
function AnimationUnavailable({ librarySource, onClose }: { librarySource: boolean; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useNativeModal(dialog, 'button')
  return <dialog ref={dialog} className={`${modal.dialog} ${styles.unavailable}`} aria-label="Animation Controller"
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <header className={styles.header}>
      <h2>Animation Controller</h2>
      <button type="button" onClick={onClose} className="desktop-project-button">Close</button>
    </header>
    <p role="alert" className={styles.notice}>{librarySource ? 'The linked 2D composition is no longer available.'
      : 'The Actor or its linked Animation Controller source is no longer available.'}</p>
  </dialog>
}

/** Display real source and fixed-tick preview/Play values in the mock's
 * source sidebar, graph, preview inspector and Blend/Trace dock. */
function AnimationWorkbench({ librarySource, actor, machineId, scene, debug, locked, onClose, onOpenSource, onEdit }: {
  librarySource: boolean
  actor?: AnimationWorkbenchActor
  machineId: string
  scene: ChronoScene
  debug?: GameBehaviorDebugBridge
  locked: boolean
  onClose(): void
  onOpenSource?(machineId: string, timelineId?: string): void
  onEdit?(edit: GameAnimationAuthoringEdit, speedParameterId?: string): boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [selection, setSelection] = useState<GameAnimationSelection>()
  const [addForm, setAddForm] = useState<AnimationAddForm>()
  const addOpener = useRef<HTMLButtonElement>()
  const [editIssue, setEditIssue] = useState<string>()
  const [dock, setDock] = useState<'blend' | 'trace' | 'speed'>()
  const world = useGameBehaviorDebug(debug)
  const live = actor !== undefined && world.mode !== 'stopped' && world.levelId === actor.levelId
  const machine = scene.stateMachines?.find(item => item.id === machineId)
  const candidates = useMemo(() => gameAnimationSpeedCandidates(scene), [scene])
  const [previewParameterId, setPreviewParameterId] = useState<string>()
  const suggestedSpeedId = candidates.find(item => item.id === actor?.speedParameterId)?.id
    ?? (machine && preferredGameAnimationSpeed(machine, candidates))
  const useActorBinding = !librarySource || live
  const speedParameterId = useActorBinding ? actor?.speedParameterId
    : candidates.find(item => item.id === (previewParameterId ?? suggestedSpeedId))?.id
  const speedParameter = scene.parameters?.find(item => item.id === speedParameterId)
  const groundedParameter = gameAnimationGroundedCandidates(scene).find(item => item.id === actor?.groundedParameterId)
  const groundedParameterId = useActorBinding ? actor?.groundedParameterId : groundedParameter?.id
  const resolution = useMemo<{ value?: GameAnimationControllerSource; issue?: string }>(() => {
    try {
      return { value: useActorBinding ? resolveGameAnimationBinding(scene, { stateMachineId: machineId,
        speedParameterId: speedParameterId ?? '', groundedParameterId })
        : { machine: resolveGameAnimationMachine(scene, machineId), speedParameterId, groundedParameterId } }
    } catch (cause) { return { issue: cause instanceof Error ? cause.message : String(cause) } }
  }, [scene, machineId, speedParameterId, groundedParameterId, useActorBinding])
  const editLocked = locked || world.mode !== 'stopped'
  const preview = useGameAnimationPreview(dialog, actor?.actorId ?? machineId, scene, resolution.value, live)
  const sample = live ? world.actors.find(item => item.id === actor.actorId)?.animation : preview.sample
  const trace = live ? world.animationEvents?.filter(event => event.actorId === actor.actorId) ?? [] : preview.trace
  const issue = resolution.issue ?? preview.issue
  const titleSource = librarySource ? scene.composition.id : actor?.name
  const activeId = sample?.stateId
  const selectionExists = selection?.type === 'state' ? machine?.states.some(state => state.id === selection.id)
    : selection?.type === 'transition' && machine?.transitions.some(transition => transition.id === selection.id)
  const chosen = selectionExists ? selection : (machine && { type: 'state' as const, id: machine.initialStateId })
  const chosenState = chosen?.type === 'state' ? machine?.states.find(state => state.id === chosen.id) : undefined
  const chosenClip = scene.timelines.find(clip => clip.id === chosenState?.timelineId)
  const outputView = dock ?? (chosenState?.speedBlend || sample?.speedBlend ? 'speed' : 'blend')
  const transition = chosen?.type === 'transition' ? machine?.transitions.find(item => item.id === chosen.id) : undefined
  const stateName = (id?: string) => machine?.states.find(state => state.id === id)?.name ?? id ?? '—'
  useNativeModal(dialog, '[data-game-animation-close]')

  /** Keep command rejection visible in the workbench above the editor. */
  const commit: EditAnimationSource = edit => {
    if (editLocked || !onEdit) return false
    try {
      const accepted = onEdit(edit, speedParameterId)
      setEditIssue(accepted ? undefined : 'The Animation Controller edit could not be saved.')
      return accepted
    } catch (cause) {
      setEditIssue(cause instanceof Error ? cause.message : String(cause))
      return false
    }
  }
  const select = (item: GameAnimationSelection) => {
    setSelection(item)
    setAddForm(undefined)
    setEditIssue(undefined)
  }
  /** Open an inline source form and remember the graph action for keyboard return. */
  const showAddForm = (kind: AnimationAddForm, opener: HTMLButtonElement) => {
    addOpener.current = opener
    setAddForm(kind)
    setEditIssue(undefined)
  }
  const closeAddForm = () => {
    setAddForm(undefined)
    setEditIssue(undefined)
    addOpener.current?.focus()
  }

  return <dialog ref={dialog} className={`${modal.dialog} ${styles.dialog}`} aria-labelledby={title} data-game-animation-controller
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <div className={modal.form}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={title}>Animation Controller</h2>
          <p>{titleSource} · {machine?.name ?? 'Missing 2D State Machine'}</p>
        </div>
        <div className={styles.transport} role="group" aria-label={live ? 'Game Play transport' : 'Animation Preview transport'}>
          {live ? <>
            <span className={styles.mode}>{world.mode === 'paused' ? 'Play paused' : 'Live Play'}</span>
            {sample?.grounded !== undefined && <span className={styles.mode} role="status" aria-label="Ground contact"
              data-game-animation-grounded="">{sample.grounded ? 'Grounded' : 'Airborne'}</span>}
            <button type="button" className="desktop-project-button"
              onClick={() => debug?.transport(world.mode === 'paused' ? 'resume' : 'pause')}>
              {world.mode === 'paused' ? 'Resume Play' : 'Pause Play'}
            </button>
            <button type="button" className="desktop-project-button" disabled={world.mode !== 'paused'} onClick={() => debug?.transport('step')}>Step Play</button>
          </> : <>
            <button type="button" className="desktop-project-button" onClick={() => preview.reset()} disabled={!resolution.value}>Reset Preview</button>
            <button type="button" className="desktop-project-button desktop-primary" onClick={preview.toggle}
              disabled={!sample || !!issue}>{preview.running ? 'Pause Preview' : 'Preview'}</button>
            <button type="button" className="desktop-project-button" onClick={preview.step}
              disabled={!sample || preview.running || !!issue}>Step</button>
          </>}
          <button type="button" className="desktop-project-button" data-game-animation-close="" onClick={onClose}>Close</button>
        </div>
      </header>
      <div className={styles.scroll}>
        {issue && <p className={styles.notice} role="alert">{issue}</p>}
        <div className={styles.workspace}>
          <aside className={styles.sources} aria-label="Animation sources">
            <h3>Controller</h3>
            {librarySource && actor && <p className={styles.value}>{actor.name}<small>Actor</small></p>}
            {onOpenSource && <button type="button" className="desktop-project-button" disabled={editLocked || !machine}
              onClick={() => onOpenSource(machineId)}>Open 2D Source</button>}
            {machine && <>
              <h4>States</h4>
              <ul className={styles.list}>{machine.states.map(state => <li key={state.id}>
                <button type="button" className={styles.item} aria-pressed={chosen?.type === 'state' && chosen.id === state.id}
                  data-active={state.id === activeId} onClick={() => select({ type: 'state', id: state.id })}>
                  <span>{state.name}</span><small>{state.id === activeId ? 'Active' : state.id === machine.initialStateId ? 'Initial' : ''}</small>
                </button>
              </li>)}</ul>
              <h4>Transitions</h4>
              <ul className={styles.list}>{machine.transitions.map(item => <li key={item.id}>
                <button type="button" className={`${styles.item} ${styles.transitionItem}`}
                  aria-pressed={chosen?.type === 'transition' && chosen.id === item.id}
                  onClick={() => select({ type: 'transition', id: item.id })}>
                  <span>{stateName(item.from)} → {stateName(item.to)}</span><small>{animationGuardLabel(item, scene)}</small>
                </button>
              </li>)}</ul>
              <h4>2D Clips</h4>
              <ul className={styles.list}>{Array.from(new Set(machine.states.flatMap(chronoStateTimelineIds))).map(id => {
                const clip = scene.timelines.find(item => item.id === id)
                const state = machine.states.find(item => chronoStateTimelineIds(item).includes(id))!
                return <li key={id}><button type="button" className={styles.item}
                  aria-label={`Inspect clip ${id || 'missing'}`} aria-pressed={chosenState?.timelineId === id}
                  onClick={() => select({ type: 'state', id: state.id })}>
                  <span>{id || 'Missing clip'}</span><small>{clip ? `${decimal.format(clip.durationMs)} ms` : 'Missing'}</small>
                </button></li>
              })}</ul>
            </>}
            <h4>Parameters</h4>
            {useActorBinding ? <p className={styles.value}>{speedParameter?.name ?? 'Speed'}<small>Physics · Speed</small></p> :
              candidates.length ? <label className={styles.previewParameter}>
                <span>Preview Speed parameter</span>
                <select className={fields.input} value={speedParameterId ?? ''} onChange={event => {
                  setPreviewParameterId(event.currentTarget.value)
                  preview.reset()
                }}>
                  <option value="">Use 2D defaults</option>
                  {candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label> : <p className={styles.value}>Using 2D defaults</p>}
            {live ? <p className={styles.value}>Speed <output>{decimal.format(sample?.speed ?? 0)} du/s</output></p> :
              (useActorBinding || speedParameterId || machine?.states.some(state => state.speedBlend)) && <NumberField label="Preview Speed" unit="du/s" value={preview.speed} min={0} step={1} resetValue={0}
                disabled={!!issue} onChange={preview.setSpeed} />}
            {!live && groundedParameter && <label className={styles.jumpToggle}>
              <input type="checkbox" checked={preview.grounded ?? (groundedParameter.defaultValue === true)} disabled={!!issue}
                onChange={event => preview.setGrounded(event.currentTarget.checked)} />
              <span>Preview Grounded</span>
            </label>}
          </aside>
          {machine && <GameAnimationGraph machine={machine} scene={scene} selected={chosen}
            stateId={activeId} onSelect={select} onAdd={onEdit && showAddForm} addDisabled={editLocked}
            addForm={addForm} />}
          <aside className={styles.inspector} aria-label="Animation Inspector" data-show-pose-first={outputView === 'speed'}>
            <h3>Animation Inspector</h3>
            {editIssue && <p className={styles.notice} role="alert">{editIssue}</p>}
            {addForm && machine && <AnimationAddFields key={addForm} kind={addForm} machine={machine} scene={scene}
              selected={chosen} disabled={editLocked} onEdit={commit} onCancel={closeAddForm} />}
            {!addForm && chosenState && <>
              <h4>{chosenState.name}</h4>
              {onEdit && machine && <AnimationStateFields key={chosenState.id} state={chosenState} scene={scene}
                initialStateId={machine.initialStateId} disabled={editLocked} onEdit={commit} />}
              <dl className={styles.details}>
                {!onEdit && <><dt>2D Clip</dt><dd>{chosenClip?.id ?? 'Missing clip'}</dd></>}
                <dt>Duration</dt><dd>{chosenClip ? `${decimal.format(chosenClip.durationMs)} ms` : '—'}</dd>
                <dt>Playback</dt><dd>{chosenClip?.loop ? chosenClip.loopCount ? `${chosenClip.loopCount} cycles` : 'Loop' : 'Once'}</dd>
                {!onEdit && <><dt>Rate</dt><dd>{decimal.format(chosenState.speed ?? 1)}×</dd></>}
              </dl>
              <div className={styles.buttons}>
                <button type="button" className="desktop-project-button" disabled={live || !!issue}
                  onClick={() => { preview.reset(chosenState.id) }}>Preview State</button>
                {onOpenSource && chosenClip && <button type="button" className="desktop-project-button" disabled={editLocked}
                  onClick={() => onOpenSource(machineId, chosenClip.id)}>Open Clip Source</button>}
              </div>
            </>}
            {!addForm && transition && <>
              <h4>{stateName(transition.from)} → {stateName(transition.to)}</h4>
              {onEdit && <AnimationTransitionFields key={transition.id} transition={transition} scene={scene}
                speedParameterId={speedParameterId} disabled={editLocked} onEdit={commit} />}
              <dl className={styles.details}>
                {!onEdit && <>
                  <dt>Condition</dt><dd>{animationGuardLabel(transition, scene)}</dd>
                  <dt>Priority</dt><dd>{transition.priority ?? 0}</dd>
                  <dt>Blend Duration</dt><dd>{decimal.format(transition.blendMs ?? 0)} ms</dd>
                </>}
                <dt>Blend</dt><dd>{transition.blendMs ? 'Linear' : 'Cut'}</dd>
                <dt>Target clip</dt><dd>Restart</dd>
              </dl>
              {onOpenSource && <button type="button" className="desktop-project-button" disabled={editLocked}
                onClick={() => onOpenSource(machineId)}>Edit Transition Source</button>}
            </>}
            <section className={styles.posePreview}>
              <h4>Pose Preview</h4>
              <div className={styles.pose} role="img" aria-label={sample ? `${live ? actor.name : titleSource}, ${stateName(activeId)} pose` : 'Pose unavailable'}>
                {sample && <GameCompositionView scene={scene} timeMs={sample.timeMs} sample={sample} />}
              </div>
              <dl className={styles.details} aria-label="Committed animation sample">
                <dt>Active State</dt><dd data-game-animation-state="">{stateName(activeId)}</dd>
                <dt>Tick</dt><dd data-game-animation-tick="">{sample?.tick ?? '—'}</dd>
                {!live && sample?.grounded !== undefined && <><dt>Ground contact</dt><dd data-game-animation-grounded="">
                  {sample.grounded ? 'Grounded' : 'Airborne'}
                </dd></>}
                <dt>Clip time</dt><dd>{sample ? `${decimal.format(sample.clipTimeMs)} ms` : '—'}</dd>
                {!live && preview.state && <><dt>Preview mode</dt><dd>Single state</dd></>}
              </dl>
            </section>
          </aside>
        </div>
        <section className={styles.dock} aria-label="Animation output">
          <div className={styles.panelHeader} role="group" aria-label="Animation output views">
            <button type="button" className="desktop-project-button" aria-pressed={outputView === 'blend'} onClick={() => setDock('blend')}>Blend Timeline</button>
            <button type="button" className="desktop-project-button" aria-pressed={outputView === 'speed'} onClick={() => setDock('speed')}>Speed Blend</button>
            <button type="button" className="desktop-project-button" aria-pressed={outputView === 'trace'} onClick={() => setDock('trace')}>State Trace</button>
          </div>
          {outputView === 'blend' ? <AnimationBlendTimeline sample={sample} machine={machine} />
            : outputView === 'speed' ? <div className={styles.speedDock} data-editing={!!(chosenState && onEdit && !live)}>
              <GameSpeedBlendReadout sample={sample} />
              {chosenState && onEdit && !live && <GameSpeedBlendEditor key={chosenState.id} scene={scene} state={chosenState}
                disabled={editLocked} onEdit={commit} onOpenClip={onOpenSource && (id => onOpenSource(machineId, id))} />}
            </div> : <AnimationTrace events={trace} stateName={stateName} showSpeed={speedParameterId !== undefined || !!sample?.speedBlend} />}
        </section>
      </div>
    </div>
  </dialog>
}

/** Display the committed blend time and both weights. On a completed blend,
 * the target remains at full weight until another activation begins. */
function AnimationBlendTimeline({ sample, machine }: { sample?: GameAnimationFrameSample; machine?: StateMachineDefinition }) {
  const [previous, setPrevious] = useState<{ activation: number; blend: NonNullable<GameAnimationFrameSample['blend']> }>()
  useEffect(() => {
    if (sample?.blend) setPrevious({ activation: sample.activation, blend: sample.blend })
    else if (!sample || sample.tick === 0) setPrevious(undefined)
  }, [sample])
  const blend = sample?.blend ?? (sample && previous?.activation === sample.activation ? previous.blend : undefined)
  const weight = sample?.blend?.weight ?? 1
  const stateName = (id: string) => machine?.states.find(state => state.id === id)?.name ?? id
  const drawWeight = (label: string, value: number, kind: 'from' | 'to') =>
    <div className={styles.weight} data-kind={kind}>
      <span>{label}</span><progress max={1} value={value} aria-label={`${label} blend weight`} />
      <output data-game-animation-weight={kind} data-weight={value}>{decimal.format(100 * value)}%</output>
    </div>
  if (!sample) return <p className={styles.notice}>No committed animation pose.</p>
  return <div className={styles.blend}>
    <p className={styles.value}><strong>{blend ? 'Linear crossfade' : 'Current pose'}</strong>
      {blend && <span>{decimal.format(sample.blend?.elapsedMs ?? blend.durationMs)} / {decimal.format(blend.durationMs)} ms</span>}</p>
    {blend && drawWeight(stateName(blend.fromStateId), 1 - weight, 'from')}
    {drawWeight(stateName(sample.stateId), weight, 'to')}
  </div>
}

/** Render trace rows from committed sampler events, preserving event order. */
function AnimationTrace({ events, stateName, showSpeed }: { events: readonly GameAnimationEvent[]; stateName(id?: string): string; showSpeed: boolean }) {
  if (!events.length) return <p className={styles.notice}>Transition and clip events appear here as the controller runs.</p>
  const showGround = events.some(event => event.grounded !== undefined)
  return <div className={styles.trace}>
    <table aria-label="Animation State Trace">
      <thead><tr><th scope="col">Tick</th><th scope="col">Event</th>{showSpeed && <th scope="col">Speed</th>}
        {showGround && <th scope="col">Ground contact</th>}<th scope="col">Clip time</th></tr></thead>
      <tbody>{events.map((event, index) => <tr key={`${event.tick}/${event.type}/${index}`}>
        <td>{event.tick}</td>
        <td>{event.type === 'transition' ? `${stateName(event.fromStateId)} → ${stateName(event.toStateId)}`
          : event.type === 'timelineEvent' ? `${event.eventName} · ${event.timelineId} · activation ${event.activation}`
            : event.type === 'clipFinished' ? `${event.clipId} finished · activation ${event.activation}`
            : `${event.type === 'speedBlendLooped' ? 'Gait' : event.clipId} loop ${event.loop} · activation ${event.activation}`}</td>
        {showSpeed && <td>{decimal.format(event.speed)} du/s</td>}
        {showGround && <td>{event.grounded === undefined ? '—' : event.grounded ? 'Grounded' : 'Airborne'}</td>}
        <td>{decimal.format(event.clipTimeMs)} ms</td>
      </tr>)}</tbody>
    </table>
  </div>
}
