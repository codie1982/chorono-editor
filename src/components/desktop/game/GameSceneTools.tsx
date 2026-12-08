'use client'

import { useEffect, useId, useRef, type KeyboardEvent } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import {
  GAME_PLACEMENT_COUNT_LIMIT, GAME_PLACEMENT_DISTANCE_LIMIT, type GamePlacementRequest,
} from './gamePlacementTools'
import { GameSceneTransformFields } from './GameSceneTransformFields'
import type { GameSceneSnap, GameTransformDraftRequest, GameTransformTool } from './gameSceneTransformInput'
import styles from './gameSceneTools.module.css'

type PlacementKind = GamePlacementRequest['kind']
type ActorTool = GameTransformTool | PlacementKind
type SceneTool = 'select' | ActorTool

const transformTools = ['move', 'rotate', 'scale', 'pivot'] as const
const placementTools = ['clone', 'array', 'mirror'] as const
const toolLabels: Record<SceneTool, string> = {
  select: 'Select', move: 'Move', rotate: 'Rotate', scale: 'Scale', pivot: 'Pivot',
  clone: 'Clone', array: 'Array', mirror: 'Mirror',
}
const toolPaths: Record<SceneTool, string> = {
  select: 'M3 2l5 14 2.2-5.1L16 9 3 2z',
  move: 'M9 1v16 M1 9h16 M6 4l3-3 3 3 M6 14l3 3 3-3 M4 6 1 9l3 3 M14 6l3 3-3 3',
  rotate: 'M14 4 A6 6 0 1 0 15 12 M14 1v4h-4',
  scale: 'M2 10v6h6 M16 8V2h-6 M3 15 15 3',
  pivot: 'M9 1v4 M9 13v4 M1 9h4 M13 9h4 M13 9 A4 4 0 1 0 5 9 A4 4 0 1 0 13 9',
  clone: 'M6 6h10v10H6z M2 12V2h10',
  array: 'M2 2h5v5H2z M11 2h5v5h-5z M2 11h5v5H2z M11 11h5v5h-5z',
  mirror: 'M9 2v14 M2 4l5 5-5 5z M16 4l-5 5 5 5z',
}
const defaults: { [Kind in PlacementKind]: Extract<GamePlacementRequest, { kind: Kind }> } = {
  clone: { kind: 'clone', offset: 24 },
  array: { kind: 'array', count: 3, axis: 'x', spacing: 120 },
  mirror: { kind: 'mirror', axis: 'x', pivot: 'selection' },
}

interface SceneToolsProps {
  editable: boolean
  hasActor: boolean
  multipleActors: boolean
  placement?: { request: GamePlacementRequest; actorName: string; summary?: string; error?: string }
  transform?: {
    request: GameTransformDraftRequest; snap: GameSceneSnap; actorName: string
    summary?: string; error?: string; dirty?: boolean; optionsOpen: boolean; dragging?: boolean
  }
  onSelect(): void
  onOpen(kind: PlacementKind): void
  onChange(request: GamePlacementRequest): void
  onApply(): void
  onCancel(): void
  onOpenTransform(kind: GameTransformTool): void
  onChangeTransform(request: GameTransformDraftRequest): void
  onChangeTransformSnap(snap: GameSceneSnap): void
  onToggleTransformOptions(): void
  onApplyTransform(): void
  onCancelTransform(): void
}

/** Begin a fresh tool draft with defaults in world design units. */
export function defaultGamePlacementRequest(kind: PlacementKind): GamePlacementRequest {
  return { ...defaults[kind] }
}

/** Draw a compact icon paired with the tool's visible text label. */
function SceneToolIcon({ tool }: { tool: SceneTool }) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none"
    stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
    <path d={toolPaths[tool]} />
  </svg>
}

/** Draft placement fields only. Numeric changes use the shared scrub and
 * calculate-once controls, and the owning workspace decides when to commit. */
function PlacementFields({ request, onChange }: Pick<SceneToolsProps, 'onChange'> & { request: GamePlacementRequest }) {
  if (request.kind === 'clone') return <div className={styles.field}>
    <span>Offset <small>(world X, design units)</small></span>
    <ScrubInput fieldLabel="Offset" value={request.offset} min={1} max={GAME_PLACEMENT_DISTANCE_LIMIT} step={1}
      resetValue={defaults.clone.offset} className={styles.numeric} onChange={offset => onChange({ ...request, offset })} />
  </div>
  if (request.kind === 'array') return <>
    <div className={styles.field}>
      <span>Count <small>(source included)</small></span>
      <ScrubInput fieldLabel="Count" value={request.count} min={2} max={GAME_PLACEMENT_COUNT_LIMIT} integer
        resetValue={defaults.array.count} className={styles.numeric} onChange={count => onChange({ ...request, count })} />
    </div>
    <label className={styles.field}>
      <span>Array axis</span>
      <select value={request.axis} onChange={event => onChange({ ...request, axis: event.currentTarget.value === 'y' ? 'y' : 'x' })}>
        <option value="x">World X</option>
        <option value="y">World Y</option>
      </select>
    </label>
    <div className={styles.field}>
      <span>Spacing <small>(design units)</small></span>
      <ScrubInput fieldLabel="Spacing" value={request.spacing} min={1} max={GAME_PLACEMENT_DISTANCE_LIMIT} step={1}
        resetValue={defaults.array.spacing} className={styles.numeric} onChange={spacing => onChange({ ...request, spacing })} />
    </div>
  </>
  return <>
    <label className={styles.field}>
      <span>Mirror axis</span>
      <select value={request.axis} onChange={event => onChange({ ...request, axis: event.currentTarget.value === 'y' ? 'y' : 'x' })}>
        <option value="x">Flip X</option>
        <option value="y">Flip Y</option>
      </select>
    </label>
    <label className={styles.field}>
      <span>Mirror origin</span>
      <select value={request.pivot} onChange={event => onChange({ ...request, pivot: event.currentTarget.value === 'world' ? 'world' : 'selection' })}>
        <option value="selection">Selection</option>
        <option value="world">World origin</option>
      </select>
    </label>
  </>
}

/** Keep Scene transforms and placement tools on the perimeter. Opening moves
 * focus into the options without blocking the viewport. Dismissal returns it
 * to the tool. The workspace owns the draft, validation and source commit. */
export function GameSceneTools({ editable, hasActor, multipleActors, placement, transform, onSelect, onOpen, onChange, onApply, onCancel,
  onOpenTransform, onChangeTransform, onChangeTransformSnap, onToggleTransformOptions, onApplyTransform, onCancelTransform }: SceneToolsProps) {
  const dialogId = useId()
  const dialog = useRef<HTMLElement>(null)
  const rail = useRef<HTMLElement>(null)
  const toolButtons = useRef<Partial<Record<ActorTool, HTMLButtonElement | null>>>({})
  const restoreFocus = useRef<ActorTool>()
  const disabled = !editable || !hasActor
  const draft = disabled ? undefined : transform ?? placement
  const active = draft?.request.kind
  const openPanel = transform && !transform.optionsOpen ? undefined : active
  const dragging = !!transform?.dragging
  const onCancelActive = transform ? onCancelTransform : onCancel

  useEffect(() => {
    if (openPanel) {
      restoreFocus.current = undefined
      // At high zoom a compact dock can be scrolled below the entire options
      // panel. Reveal its heading and first field explicitly before focusing.
      dialog.current?.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
      dialog.current?.querySelector<HTMLElement>('input[type="text"], select')?.focus({ preventScroll: true })
    } else if (restoreFocus.current) {
      const opener = toolButtons.current[restoreFocus.current]
      opener?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      opener?.focus({ preventScroll: true })
      restoreFocus.current = undefined
    }
  }, [active, openPanel])

  useEffect(() => {
    const owner = rail.current?.ownerDocument
    if (!active || !owner || dragging) return
    /** Handle Escape after focus has moved from the nonmodal options to Scene. */
    const dismiss = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || owner.querySelector('dialog[open]') ||
        (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"]'))) return
      event.preventDefault()
      restoreFocus.current = active
      onCancelActive()
    }
    owner.addEventListener('keydown', dismiss)
    return () => owner.removeEventListener('keydown', dismiss)
  }, [active, dragging, onCancelActive])

  /** Keep invalid typed values from silently applying the previous draft. */
  const finish = (apply: boolean) => {
    if (!apply) {
      restoreFocus.current = active
      onCancelActive()
      return
    }
    const invalid = dialog.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (invalid) {
      invalid.focus()
      return
    }
    if (transform) {
      onApplyTransform()
      dialog.current?.querySelector<HTMLElement>('input[type="text"]')?.focus()
    } else {
      restoreFocus.current = active
      onApply()
    }
  }

  /** Cancel the tool before an Escape on its numeric draft is consumed. A
   * nested ScrubInput calculation or range portal handles its own dismissal. */
  const dismissOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || !active || dragging || !event.currentTarget.contains(event.target as Node)) return
    event.preventDefault()
    event.stopPropagation()
    finish(false)
  }

  /** Return to the rail while leaving the current transform mode active. */
  const hideTransformOptions = () => {
    restoreFocus.current = active
    onToggleTransformOptions()
  }

  /** Keep persistent transform mode and expanded settings distinct for assistive technology. */
  const actorToolButton = (tool: ActorTool, onClick: () => void, pressed?: boolean) => {
    const needsOneActor = multipleActors && (tool === 'clone' || tool === 'array')
    const title = !editable ? 'Switch to Scene to edit' : !hasActor || needsOneActor ? 'Select one Actor in Scene' : toolLabels[tool]
    return <button key={tool} type="button" className={styles.tool} ref={element => { toolButtons.current[tool] = element }}
      disabled={disabled || needsOneActor} aria-pressed={pressed} aria-expanded={openPanel === tool} aria-haspopup="dialog"
      aria-controls={openPanel === tool ? dialogId : undefined}
      title={title} onClick={onClick}><SceneToolIcon tool={tool} />{toolLabels[tool]}</button>
  }

  return <>
    <aside ref={rail} className={styles.rail} aria-label="Scene tools" data-game-scene-tools
      onKeyDownCapture={dismissOnEscape}>
      <button type="button" className={styles.tool} disabled={!editable} aria-pressed={editable && !active}
        onClick={onSelect}><SceneToolIcon tool="select" />Select</button>
      {transformTools.map(tool => actorToolButton(tool,
        () => active === tool ? onToggleTransformOptions() : onOpenTransform(tool), active === tool))}
      <div className={styles.divider} aria-hidden="true" />
      {placementTools.map(tool => actorToolButton(tool, () => active === tool ? finish(false) : onOpen(tool)))}
    </aside>
    {openPanel && draft && <section key={openPanel} id={dialogId} ref={dialog} role="dialog"
      aria-label={toolLabels[openPanel] + ' options'} className={styles.options} onKeyDownCapture={dismissOnEscape}>
      <header>
        <h2>{toolLabels[openPanel]}</h2>
        <button type="button" className={styles.close} aria-label={transform ? 'Hide tool options' : 'Close tool options'}
          onClick={transform ? hideTransformOptions : () => finish(false)}>×</button>
      </header>
      <p className={styles.actor}>{draft.actorName}</p>
      <div className={styles.fields}>
        {transform ? <GameSceneTransformFields request={transform.request} snap={transform.snap} disabled={dragging}
          onChange={onChangeTransform} onSnap={onChangeTransformSnap} />
          : placement && <PlacementFields request={placement.request} onChange={onChange} />}
      </div>
      {draft.error ? <p role="alert" className={styles.error}>{draft.error}</p>
        : draft.summary && <p role="status" className={styles.summary}>{draft.summary}</p>}
      <footer>
        <button type="button" className="desktop-project-button" aria-keyshortcuts="Escape" onClick={() => finish(false)}>Cancel</button>
        <button type="button" className="desktop-project-button desktop-primary" disabled={!!draft.error || (transform && (!transform.dirty || dragging))}
          onClick={() => finish(true)}>Apply</button>
      </footer>
    </section>}
  </>
}
