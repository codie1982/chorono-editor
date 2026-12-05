'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import {
  applyGameCollisionDraft, createGameCollisionShape, gameCollisionDraftIssue, readGameCollisionTarget,
  type GameCollisionRole, type GameCollisionShape,
} from '@/lib/game/collisionAuthoring'
import { createGameCollisionPreview } from '@/lib/game/collisionPreview'
import { GAME_COMPONENT_FIELDS, GAME_PLAYER_BOX_SIZE, isGameComponentFieldValue, readGameShape2D } from '@/lib/game/componentRegistry'
import type { GameProjectSourceV1, SceneEntity } from '@/lib/game/types'
import { GameCollisionPreview } from './GameCollisionPreview'
import { NumberField } from './GameInspectorInputs'
import type { GameVisualRenderer } from './GameViewport'
import { findGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'
import type { GameCompositionOption, GameSourceEdit } from './gameAuthoring'
import styles from './gameCollisionEditor.module.css'
import dialogStyles from './gameSetup.module.css'

type Scope = 'instance' | 'definition'
type CollisionTarget = ReturnType<typeof readGameCollisionTarget>

const roleLabels = { boxCollider2d: 'Box', trigger2d: 'Sensor' } satisfies Record<GameCollisionRole, string>
const collisionRoles: readonly GameCollisionRole[] = ['boxCollider2d', 'trigger2d']
const dimensionFields = ['width', 'height'] as const

interface CollisionControlProps {
  source: GameProjectSourceV1
  levelId: string
  actor: SceneEntity
  disabled: boolean
  compositions: readonly GameCompositionOption[]
  renderVisual?: GameVisualRenderer
  onEdit: GameSourceEdit
}

/** Open the workbench in the Inspector's owner window so native focus and
 * Escape return to the same Actor, including an undocked Inspector. */
export function GameCollisionControl(props: CollisionControlProps) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="desktop-project-button" disabled={props.disabled} aria-haspopup="dialog"
      onClick={() => setOpen(true)}>Edit Collision</button>
    {open && <GameCollisionEditor {...props} onClose={() => setOpen(false)} />}
  </>
}

/** Capture the current target and effective values for a private draft. Report
 * a broken source inside the workbench, where the user can still exit safely. */
function capture(source: GameProjectSourceV1, levelId: string, entityId: string, scope: Scope) {
  try {
    const target = readGameCollisionTarget(source, { scope, levelId, entityId })
    return { target, shapes: target.rows.map(row => row.shape) }
  } catch (reason) {
    return { issue: reason instanceof Error ? reason.message : String(reason), shapes: [] }
  }
}

/** Compare the authored fields, treating an omitted priority as its registered default. */
function sameCollisionShape(a: GameCollisionShape, b: GameCollisionShape | undefined): boolean {
  if (!b || a.id !== b.id || a.type !== b.type || a.width !== b.width || a.height !== b.height) return false
  return a.type !== 'trigger2d' || (a.priority ?? 0) === (b.type === 'trigger2d' ? b.priority ?? 0 : 0)
}

/** Prepare a centered local fit from an authored Shape2D or composition frame. */
function fitDimensions(target: CollisionTarget, compositions: readonly GameCompositionOption[]) {
  const components = (target.request.scope === 'definition' ? target.definition?.components : target.worldActor?.components)
    ?? target.actor.components
  const shape = readGameShape2D(components)
  const visual = components.find(component => component.type === 'visual2d')
  const composition = visual && compositions.find(item => item.id === visual.compositionId)
  const sourceLayerId = visual?.sourceLayerId
  const size = visual?.sprite ?? (sourceLayerId ? findGameLayerArtwork(composition?.source, sourceLayerId) : composition)
  const width = shape?.width ?? size?.width
  const height = shape?.height ?? size?.height
  const sprite = !!visual?.sprite
  return { components, compositionId: (sprite || composition) ? visual?.compositionId : undefined, sourceLayerId, width, height, sprite,
    label: shape ? 'Shape2D' : sprite ? 'Sprite' : sourceLayerId ? '2D Motion layer' : 'Composition frame' }
}

/** Edit one Actor's effective collision roles or its linked definition. All
 * preview state belongs to this modal. A single checked command publishes Apply. */
function GameCollisionEditor({ source, levelId, actor, disabled, compositions, renderVisual, onEdit, onClose }: CollisionControlProps & { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [scope, setScope] = useState<Scope>('instance')
  const [baseline, setBaseline] = useState(() => capture(source, levelId, actor.id, 'instance'))
  const [draft, setDraft] = useState<readonly GameCollisionShape[]>(baseline.shapes)
  const [selectedRole, setSelectedRole] = useState<GameCollisionRole | undefined>(draft[0]?.type)
  const [fit, setFit] = useState<GameCollisionShape>()
  const [showSaved, setShowSaved] = useState(true)
  const [showDraft, setShowDraft] = useState(true)
  const [testSweep, setTestSweep] = useState(false)
  const [commandIssue, setCommandIssue] = useState<string>()
  useNativeModal(dialog, '[data-collision-scope]')

  const target = baseline.target
  const selected = draft.find(shape => shape.type === selectedRole)
  const selectedRow = target?.rows.find(row => row.shape.id === selected?.id)
  const shared = scope === 'instance' ? target?.definition?.components.find(component => component.type === selected?.type) : undefined
  const sharedShape = shared?.type === 'boxCollider2d' || shared?.type === 'trigger2d' ? shared : undefined
  const dirty = draft.length !== baseline.shapes.length || baseline.shapes.some(saved =>
    !sameCollisionShape(saved, draft.find(shape => shape.type === saved.type)))
  const candidateIssue = useMemo(() => target && dirty ? gameCollisionDraftIssue(source, target, draft) : undefined,
    [source, target, dirty, draft])
  const visual = useMemo(() => target && fitDimensions(target, compositions), [target, compositions])
  const pose = target?.worldActor
  const previews = useMemo(() => {
    if (!pose || !visual) return {}
    const geometryActor = { ...pose, components: visual.components }
    const frame = visual.compositionId && visual.width !== undefined && visual.height !== undefined
      ? { width: visual.width, height: visual.height } : undefined
    return {
      saved: createGameCollisionPreview(geometryActor, baseline.shapes, frame),
      draft: createGameCollisionPreview(geometryActor, fit ? draft.map(shape => shape.id === fit.id ? fit : shape) : draft, frame),
    }
  }, [pose, visual, baseline.shapes, draft, fit])
  const player = (scope === 'definition' ? target?.definition?.components : pose?.components ?? actor.components)
    ?.some(component => component.type === 'player2d') ?? false
  const probeBlocked = player || !!pose?.components.some(component => component.type === 'player2d')
  const canAdd = (role: GameCollisionRole) => !draft.some(shape => shape.type === role) && !(player && role === 'trigger2d')
  const editLocked = disabled || !target
  const shapeTitle = selected ? roleLabels[selected.type] : 'Selected Shape'
  const removeIssue = selectedRow?.removeIssue ?? (selected?.type === 'boxCollider2d' && player ? 'Player motion requires a Box collider.' : undefined)
  const canFit = !!selected && isGameComponentFieldValue(`${selected.type}.width`, visual?.width)
    && isGameComponentFieldValue(`${selected.type}.height`, visual?.height)
  const fitReason = canFit ? undefined : 'Select a shape on an Actor with a Shape2D or a composition frame to fit.'
  const fitIssue = fit && (fit.width !== visual?.width || fit.height !== visual?.height)
    ? 'The visual bounds changed. Discard the fit and preview it again.' : undefined
  const notice = baseline.issue ?? commandIssue ?? candidateIssue ?? fitIssue ?? target?.geometryIssue
  const definition = target?.definition
  const linkedActors = scope === 'definition' && definition
    ? source.levels.reduce((total, level) => total + level.entities.filter(entity => entity.definitionId === definition.id).length, 0) : 0

  /** Change to a clean scope, drawing the same placed Actor in its world pose. */
  const chooseScope = (next: Scope) => {
    if (dirty || fit || editLocked || next === scope) return
    const state = capture(source, levelId, actor.id, next)
    setBaseline(state)
    setDraft(state.shapes)
    setSelectedRole(state.shapes[0]?.type)
    setScope(next)
    setTestSweep(false)
    setCommandIssue(undefined)
  }

  /** Edit a private shape while preserving its identity across subsequent field edits. */
  const updateShapes = (next: readonly GameCollisionShape[]) => {
    setDraft(next)
    setCommandIssue(undefined)
    setShowDraft(true)
  }

  /** Add a collision role to the draft; IDs are allocated only on a user action. */
  const add = (role: GameCollisionRole) => {
    if (editLocked || fit || !canAdd(role)) return
    const removed = baseline.shapes.find(shape => shape.type === role)
    updateShapes([...draft, removed ?? createGameCollisionShape(role, crypto.randomUUID())])
    setSelectedRole(role)
  }

  /** Publish against the live source. The command owner retains Undo and the
   * domain validates dependencies and source revisions again at publication. */
  const apply = () => {
    if (!target || editLocked || fit || candidateIssue) return
    const invalid = dialog.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
    if (invalid) {
      invalid.focus()
      return
    }
    if (!dirty) { onClose(); return }
    try {
      const result = onEdit('Edit collision', current => {
        if (!current) throw new Error('The Game source is no longer available.')
        return applyGameCollisionDraft(current, target, draft)
      })
      if (result === false) setCommandIssue('The collision changes could not be applied.')
      else onClose()
    } catch (reason) {
      setCommandIssue(reason instanceof Error ? reason.message : String(reason))
    }
  }

  return <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.editor}`} aria-labelledby={title} data-game-collision-editor
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className={dialogStyles.form}>
      <header className={styles.header}>
        <div><h2 id={title}>Collision Editor</h2><p>{actor.name}{definition && ` · ${definition.name} · Rev ${definition.revision}`}
          {scope === 'definition' && ` · ${linkedActors} linked ${linkedActors === 1 ? 'Actor' : 'Actors'}`}</p></div>
        <label className={styles.scope}><span>Scope</span><select data-collision-scope value={scope}
          disabled={editLocked || dirty || !!fit} onChange={event => chooseScope(event.currentTarget.value === 'definition' ? 'definition' : 'instance')}>
          <option value="instance">Scene instance</option>
          <option value="definition" disabled={!target?.definition}>Object definition</option>
        </select></label>
      </header>
      <div className={styles.layout}>
        <section className={styles.list} aria-label="Collision Shapes">
          <h3>Collision Shapes <small>{draft.length}</small></h3>
          {draft.length === 0 && <p className={styles.hint}>Add a Box to block motion or a Sensor to report contact.</p>}
          <ul>{draft.map(shape => <li key={shape.id}>
            <button type="button" className={styles.shape} data-game-collision-row={shape.type}
              aria-label={roleLabels[shape.type]} aria-pressed={shape.id === selected?.id} disabled={!!fit && shape.id !== selected?.id}
              onClick={() => setSelectedRole(shape.type)}>
              <WelcomeIcon name={shape.type === 'boxCollider2d' ? 'box' : 'viewport'} size={16} />
              <span>{roleLabels[shape.type]}</span><small>{shape.type === 'boxCollider2d' ? player ? 'Player controlled' : 'Solid' : 'Trigger area'}</small>
            </button>
          </li>)}</ul>
          <label className={styles.add}><span>Add Shape</span><select value="" disabled={editLocked || !!fit || !collisionRoles.some(canAdd)}
            onChange={event => {
              const role = event.currentTarget.value
              if (role === 'boxCollider2d' || role === 'trigger2d') add(role)
            }}>
            <option value="" disabled>Choose shape…</option>
            {collisionRoles.map(role => <option key={role} value={role} disabled={!canAdd(role)}>
              {roleLabels[role]}
            </option>)}
          </select></label>
          {selected && <button type="button" className="desktop-project-button" disabled={editLocked || !!fit || !!removeIssue}
            title={removeIssue} onClick={() => {
              const remaining = draft.filter(shape => shape.id !== selected.id)
              updateShapes(remaining)
              setSelectedRole(remaining[0]?.type)
            }}>Remove</button>}
          {removeIssue && <p className={styles.hint}>{removeIssue}</p>}
          {player && <p className={styles.hint}>Player-controlled bodies use Box colliders.</p>}
        </section>
        <section className={styles.preview} aria-label="Top XY collision preview">
          <div className={styles.previewBar}>
            <h3>Top XY</h3>
            <label><input type="checkbox" checked={showSaved} onChange={event => setShowSaved(event.currentTarget.checked)} /> Show saved</label>
            <label><input type="checkbox" checked={showDraft} onChange={event => setShowDraft(event.currentTarget.checked)} /> Show draft</label>
          </div>
          <div className={styles.previewBar}>
            <button type="button" className="desktop-project-button" disabled={editLocked || !canFit || !!fit} title={fitReason}
              onClick={() => {
                if (!selected || visual?.width === undefined || visual.height === undefined) return
                setFit({ ...selected, width: visual.width, height: visual.height })
                setShowDraft(true)
              }}>Fit to Bounds</button>
            <button type="button" className="desktop-project-button" aria-pressed={testSweep} disabled={!pose || !draft.length || probeBlocked}
              title={probeBlocked ? 'Test Sweep uses a fixed Box or Sensor.' : undefined}
              onClick={() => setTestSweep(value => !value)}>Test Sweep</button>
          </div>
          <GameCollisionPreview saved={previews.saved} draft={previews.draft} showSaved={showSaved} showDraft={showDraft}
            testSweep={testSweep && !probeBlocked} selectedRole={selectedRole} fitRole={fit?.type}
            artworkLabel={visual?.sourceLayerId || visual?.sprite ? visual.label : undefined}
            compositionArtwork={visual?.compositionId && (visual.sourceLayerId
              ? renderVisual?.(visual.compositionId, 0, undefined, undefined, visual.sourceLayerId) : renderVisual?.(visual.compositionId, 0))}
            onSelectRole={fit ? undefined : setSelectedRole} />
          {fit && <div className={styles.fit} role="group" aria-label="Fit candidate">
            <span>{visual?.label} · {Number(fit.width.toFixed(2))} × {Number(fit.height.toFixed(2))} design units</span>
            <button type="button" className="desktop-project-button" onClick={() => setFit(undefined)}>Discard Fit</button>
            <button type="button" className="desktop-project-button desktop-primary" disabled={!!fitIssue || editLocked} onClick={() => {
              updateShapes(draft.map(shape => shape.id === fit.id ? fit : shape))
              setFit(undefined)
            }}>Use Fit</button>
          </div>}
        </section>
        <section className={styles.properties} aria-label="Collision Properties">
          <h3>Collision Properties</h3>
          <dl className={styles.body}>
            <dt>Body</dt><dd>{player ? 'Player controlled' : draft.some(shape => shape.type === 'boxCollider2d') ? 'Static' : draft.length ? 'Sensor' : 'None'}</dd>
            <dt>Solver</dt><dd>Planar XY</dd>
          </dl>
          {selected ? <fieldset className={styles.fields} key={selected.id}>
            <legend>{shapeTitle}</legend>
            {selectedRow && scope === 'instance' && <p className={styles.hint}>
              {selectedRow.overridden ? 'Instance override' : selectedRow.inherited ? 'Inherited' : 'Local component'}
            </p>}
            {dimensionFields.map(field => {
              const spec = GAME_COMPONENT_FIELDS[`${selected.type}.${field}`]
              const reset = sharedShape?.[field] ?? (selected.type === 'boxCollider2d' && player ? GAME_PLAYER_BOX_SIZE : spec.defaultValue)
              return <div key={field}>
                <NumberField label={field === 'width' ? 'Width' : 'Height'} resetValue={reset}
                  unit={spec.unit} min={spec.min} max={spec.max} step={spec.step}
                  value={selected[field]} disabled={editLocked || !!fit} sourceRevision={target}
                  onChange={value => updateShapes(draft.map(shape => shape.id === selected.id ? { ...shape, [field]: value } : shape))} />
                {sharedShape && selected[field] !== sharedShape[field] && <small className={styles.hint}>Definition · {sharedShape[field]}</small>}
              </div>
            })}
            {selected.type === 'trigger2d' && <NumberField label="Priority" value={selected.priority ?? 0}
              resetValue={(sharedShape?.type === 'trigger2d' ? sharedShape.priority : undefined) ?? GAME_COMPONENT_FIELDS['trigger2d.priority'].defaultValue}
              min={GAME_COMPONENT_FIELDS['trigger2d.priority'].min} max={GAME_COMPONENT_FIELDS['trigger2d.priority'].max}
              disabled={editLocked || !!fit} sourceRevision={target}
              onChange={priority => updateShapes(draft.map(shape => shape.id === selected.id && shape.type === 'trigger2d'
                ? { ...shape, priority } : shape))} />}
          </fieldset> : <p className={styles.hint}>Select a shape to edit its properties.</p>}
        </section>
      </div>
      <footer className={`${dialogStyles.footer} ${styles.footer}`}>
        {notice ? <p role="alert">{notice}</p> : <span role="status">{fit ? 'Review the fit candidate' : dirty ? 'Unsaved changes' : 'Saved'}</span>}
        <button type="button" className="desktop-project-button" onClick={onClose}>Cancel</button>
        <button type="button" className="desktop-primary desktop-project-submit" disabled={editLocked || !!fit || !!candidateIssue}
          onClick={apply}>Apply</button>
      </footer>
    </div>
  </dialog>
}
