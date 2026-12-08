'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import type { GameAnimationAuthoringEdit } from '@/lib/game/animation/animationAuthoring'
import { gameAnimationGroundedCandidates, gameAnimationSpeedCandidates } from '@/lib/game/animation/animationBinding'
import type { ChronoScene } from '@/lib/types'
import modal from './gameSetup.module.css'
import styles from './gameAnimationDocument.module.css'

type CreateAnimation = Extract<GameAnimationAuthoringEdit, { kind: 'create' }>
type CreateAnimationScope =
  | { actorName: string; scene: ChronoScene; sideScroller?: boolean; onCreate(edit: CreateAnimation): boolean }
  | { compositions: ReadonlyMap<string, ChronoScene>; compositionId?: string; onCreateSource(id: string, edit: CreateAnimation): boolean }

/** Draft a locomotion graph in a shared 2D source. The caller commits it
 * together with an Actor binding when launched from the Actor Inspector. */
export function GameAnimationCreateDialog(props: CreateAnimationScope & {
  locked: boolean
  onClose(): void
}) {
  const { locked, onClose } = props
  const librarySource = 'compositions' in props
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [compositionId, setCompositionId] = useState(() => {
    if (!librarySource) return ''
    if (props.compositionId && props.compositions.has(props.compositionId)) return props.compositionId
    return props.compositions.size === 1 ? props.compositions.keys().next().value ?? '' : ''
  })
  const [name, setName] = useState('Locomotion')
  const [idleTimelineId, setIdleTimelineId] = useState('')
  const [runTimelineId, setRunTimelineId] = useState('')
  const [useSpeedBlend, setUseSpeedBlend] = useState(false)
  const [walkTimelineId, setWalkTimelineId] = useState('')
  const [speedParameterId, setSpeedParameterId] = useState('')
  const [includeJump, setIncludeJump] = useState(!librarySource && !!props.sideScroller)
  const [jumpTimelineId, setJumpTimelineId] = useState('')
  const [groundedParameterId, setGroundedParameterId] = useState('')
  const [issue, setIssue] = useState<string>()
  const scene = librarySource ? props.compositions.get(compositionId) : props.scene
  const autofocus = useRef(librarySource && !scene ? '[data-controller-composition]' : '[data-game-controller-name]')
  useNativeModal(dialog, autofocus.current)

  /** Validate and submit in one step. Blank source choices create new clips
   * or a new parameter in the linked composition. */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (locked || !scene || !name.trim()) return
    try {
      const edit: CreateAnimation = { kind: 'create', name: name.trim(), idleTimelineId: idleTimelineId || undefined,
        runTimelineId: runTimelineId || undefined, speedParameterId: speedParameterId || undefined,
        ...(useSpeedBlend && { speedBlend: { walkTimelineId: walkTimelineId || undefined } }),
        ...(includeJump && { jump: { timelineId: jumpTimelineId || undefined, groundedParameterId: groundedParameterId || undefined } }) }
      const accepted = librarySource ? props.onCreateSource(compositionId, edit) : props.onCreate(edit)
      setIssue(accepted ? undefined : 'The controller could not be created. Check the linked composition and clip choices.')
    } catch (cause) {
      setIssue(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return <dialog ref={dialog} className={`${modal.dialog} ${styles.createDialog}`} aria-labelledby={title}
    data-game-animation-create-source={librarySource || undefined} data-game-animation-create-jump={includeJump || undefined}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form className={modal.form} onSubmit={submit}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={title}>Create Animation Controller</h2>
          <p>{librarySource ? 'Content Library · Shared 2D source' : `${props.actorName} · Linked 2D composition`}</p>
        </div>
      </header>
      <div className={`${styles.scroll} ${styles.createBody}`}>
        {librarySource && <label className={modal.control}>
          <span>2D composition</span>
          <select data-controller-composition="" required value={scene ? compositionId : ''} disabled={locked}
            onChange={event => {
              setCompositionId(event.currentTarget.value)
              setIdleTimelineId('')
              setRunTimelineId('')
              setWalkTimelineId('')
              setSpeedParameterId('')
              setJumpTimelineId('')
              setGroundedParameterId('')
              setIssue(undefined)
            }}>
            <option value="">Choose a 2D composition</option>
            {Array.from(props.compositions, ([id, source]) => <option key={id} value={id}>{source.composition.id}</option>)}
          </select>
        </label>}
        <label className={modal.control}>
          <span>Controller name</span>
          <input data-game-controller-name="" required maxLength={100} value={name} disabled={locked}
            onChange={event => { setName(event.currentTarget.value); setIssue(undefined) }} />
        </label>
        <fieldset className={styles.createClips} disabled={locked || !scene}>
          <legend>Locomotion clips</legend>
          <label className={styles.jumpToggle}>
            <input type="checkbox" checked={useSpeedBlend} onChange={event => {
              setUseSpeedBlend(event.currentTarget.checked)
              setIssue(undefined)
            }} />
            <span>Idle–Walk–Run Speed Blend</span>
          </label>
          <div className={modal.pair}>
            <label className={modal.control}>
              <span>Idle clip</span>
              <select value={idleTimelineId} onChange={event => { setIdleTimelineId(event.currentTarget.value); setIssue(undefined) }}>
                <option value="">Create an empty Idle clip</option>
                {scene?.timelines.map(clip => <option key={clip.id} value={clip.id}>{clip.id}</option>)}
              </select>
            </label>
            {useSpeedBlend && <label className={modal.control}>
              <span>Walk clip</span>
              <select value={walkTimelineId} onChange={event => { setWalkTimelineId(event.currentTarget.value); setIssue(undefined) }}>
                <option value="">Create an empty Walk clip</option>
                {scene?.timelines.map(clip => <option key={clip.id} value={clip.id}>{clip.id}</option>)}
              </select>
            </label>}
            <label className={modal.control}>
              <span>Run clip</span>
              <select value={runTimelineId} onChange={event => { setRunTimelineId(event.currentTarget.value); setIssue(undefined) }}>
                <option value="">Create an empty Run clip</option>
                {scene?.timelines.map(clip => <option key={clip.id} value={clip.id}>{clip.id}</option>)}
              </select>
            </label>
          </div>
        </fieldset>
        <label className={modal.control}>
          <span>Physics Speed parameter</span>
          <select value={speedParameterId} disabled={locked || !scene}
            onChange={event => { setSpeedParameterId(event.currentTarget.value); setIssue(undefined) }}>
            <option value="">Create a numeric Speed parameter</option>
            {scene && gameAnimationSpeedCandidates(scene).map(parameter => <option key={parameter.id} value={parameter.id}>{parameter.name}</option>)}
          </select>
        </label>
        {(librarySource || props.sideScroller) && <label className={styles.jumpToggle}>
          <input type="checkbox" checked={includeJump} disabled={locked || !scene}
            onChange={event => { setIncludeJump(event.currentTarget.checked); setIssue(undefined) }} />
          <span>Include Jump</span>
        </label>}
        {includeJump && <div className={modal.pair}>
          <label className={modal.control}>
            <span>Jump clip</span>
            <select value={jumpTimelineId} disabled={locked || !scene}
              onChange={event => { setJumpTimelineId(event.currentTarget.value); setIssue(undefined) }}>
              <option value="">Create an empty Jump clip</option>
              {scene?.timelines.map(clip => <option key={clip.id} value={clip.id}>{clip.id}</option>)}
            </select>
          </label>
          <label className={modal.control}>
            <span>Grounded parameter</span>
            <select value={groundedParameterId} disabled={locked || !scene}
              onChange={event => { setGroundedParameterId(event.currentTarget.value); setIssue(undefined) }}>
              <option value="">Create a Boolean Grounded parameter</option>
              {scene && gameAnimationGroundedCandidates(scene).map(parameter => <option key={parameter.id} value={parameter.id}>{parameter.name}</option>)}
            </select>
          </label>
        </div>}
        <p className={styles.draftHint}>{includeJump ? 'Jump starts when Grounded is false. Landing returns to Idle.'
          : librarySource ? 'Starts in Idle. The numeric Speed parameter drives the Idle and Run transitions.'
          : 'Starts in Idle and connects Idle and Run using the Actor’s physics speed.'}</p>
        {issue && <p role="alert" className={styles.notice}>{issue}</p>}
      </div>
      <footer className={modal.footer}>
        <button type="button" className="desktop-project-button" onClick={onClose}>Cancel</button>
        <button type="submit" className="desktop-project-button desktop-primary" disabled={locked || !scene || !name.trim()}>Create Controller</button>
      </footer>
    </form>
  </dialog>
}
