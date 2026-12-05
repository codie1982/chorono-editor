'use client'

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { GameCompositionView } from '../GameCompositionView'
import { IKReachGuide } from '@/components/rig2d/IKReachGuide'
import { gameIKActorSource, gameIKChains, setGameIKBindings } from '@/lib/game/ik/ikBinding'
import { gameIKTargets, resolveGameIKTargetActor } from '@/lib/game/ik/ikTargets'
import { gameIKPreviewSpace, gameIKPreviewTarget, sampleGameIKPreview } from '@/lib/game/ik/ikPreview'
import { GAME_IK_FIELDS, gameIKBindings, type GameIKBinding, type GameIKChainRef, type GameIKTarget } from '@/lib/game/ik/types'
import { GAME_STEP_HZ } from '@/lib/game/runtime/GameClock'
import { readGameShape2D } from '@/lib/game/componentRegistry'
import { resolveGameComponents } from '@/lib/game/project'
import type { RigGoal } from '@/lib/rig2d/frame'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { GameProjectSourceV1, GameShape2D, Level, SceneEntity } from '@/lib/game/types'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { ChronoScene } from '@/lib/types'
import { GameIKTargetFields } from './GameIKTargetFields'
import { NumberField } from './GameInspectorInputs'
import { GameShapeView } from './GameShapeView'
import type { GameSourceEdit } from './gameAuthoring'
import dialogStyles from './gameSetup.module.css'
import panelStyles from './gameWorkspace.module.css'
import styles from './gameIKEditor.module.css'

interface IKControlProps {
  project: GameProjectSourceV1
  level: Level
  actor: SceneEntity
  compositions?: ReadonlyMap<string, ChronoScene>
  disabled: boolean
  onEdit: GameSourceEdit
  onOpenComposition(id: string): void
}

/** Host the IK workbench in the Inspector's owner window. Applying an IK
 * binding is a single Actor edit, including when no controller exists yet. */
export function GameIKControl(props: IKControlProps) {
  const [open, setOpen] = useState(false)
  const { compositionId, controller } = gameIKActorSource(props.project, props.actor)
  const scene = compositionId && props.compositions?.get(compositionId)
  if ((!scene || !compositionId) && !controller) return null
  const bindings = gameIKBindings(controller)
  const first = bindings[0]?.chain.upperId
  return <fieldset className={panelStyles.fields}>
    <legend>IK Controller</legend>
    <span>{bindings.length > 1 ? `${bindings.length} bound chains` : first
      ? `Bound chain · ${scene && scene.layers.find(layer => layer.id === first)?.name || first}`
      : 'Bind a 2D rig chain to a level target.'}</span>
    <button className="desktop-project-button" type="button" aria-haspopup="dialog"
      disabled={props.disabled || !scene} onClick={() => setOpen(true)}>Edit IK</button>
    {open && scene && compositionId && <GameIKEditor {...props} scene={scene} compositionId={compositionId}
      controller={controller} onClose={() => setOpen(false)} />}
  </fieldset>
}

const defaultFields: Pick<GameIKBinding, keyof typeof GAME_IK_FIELDS> = {
  goalWeight: GAME_IK_FIELDS.goalWeight.defaultValue, blendInMs: GAME_IK_FIELDS.blendInMs.defaultValue,
  blendOutMs: GAME_IK_FIELDS.blendOutMs.defaultValue, reachThreshold: GAME_IK_FIELDS.reachThreshold.defaultValue,
}
type IKDraft = Omit<GameIKBinding, 'target'> & { target?: GameIKTarget }

const sameChain = (a: GameIKChainRef, b?: GameIKChainRef) =>
  a.upperId === b?.upperId && a.lowerId === b.lowerId && a.targetId === b.targetId

/** Edit one Actor binding on a private preview clock. Committing rechecks the
 * captured composition and effective component before publishing the draft. */
function GameIKEditor({ project, level, actor, scene, compositionId, controller, disabled, onEdit, onOpenComposition, onClose }:
  IKControlProps & { scene: ChronoScene; compositionId: string; controller: ReturnType<typeof gameIKActorSource>['controller']; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const baseline = useRef({ scene, controller })
  const chains = useMemo(() => gameIKChains(scene), [scene])
  const original = gameIKBindings(baseline.current.controller)
  const [chainId, selectChain] = useState(() => original[0]?.chain.upperId ?? chains[0]?.upper.id)
  const [drafts, setDrafts] = useState(() => new Map<string, IKDraft>(original.map(binding => [binding.chain.upperId, binding])))
  const [free, setFree] = useState<Vec2>()
  const [testPoint, setTestPoint] = useState(false)
  const [bones, setBones] = useState(true)
  const [goals, setGoals] = useState(true)
  const [timelineId, setTimelineId] = useState('')
  const [tick, setTick] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [applyError, setApplyError] = useState<string>()
  useNativeModal(dialog, '[data-ik-chain]:not(:disabled), [data-ik-cancel]')

  const activeChain = chains.find(item => item.upper.id === chainId)
  const selected = chainId && drafts.get(chainId)
  const target = selected ? selected.target : undefined
  const fields = selected || defaultFields
  const unavailable = Array.from(drafts.values()).filter(binding => !chains.some(item => sameChain(item.ref, binding.chain)))

  /** Draft one chain at a time. Switching the selected row keeps earlier edits. */
  const editDraft = (patch: Partial<IKDraft>) => {
    if (!activeChain) return
    const id = activeChain.upper.id
    setDrafts(current => new Map(current).set(id, {
      ...defaultFields, ...current.get(id), ...patch, compositionId, chain: activeChain.ref,
    }))
    setApplyError(undefined)
  }

  /** Stage removal so Apply can commit the full chain list as one Undo step. */
  const removeDraft = (id: string) => {
    setDrafts(current => {
      const next = new Map(current)
      next.delete(id)
      return next
    })
    setApplyError(undefined)
  }
  const targetActor = useMemo(() => {
    try { return target && resolveGameIKTargetActor(level, target) }
    catch { return undefined }
  }, [level, target])
  const selectedTarget = targetActor && target?.kind !== 'actor' && gameIKTargets(level).find(item => item.member.id === targetActor.id)
  const space = useMemo(() => {
    try { return { value: gameIKPreviewSpace(level, actor.id, scene) } }
    catch (error) { return { issue: (error as Error).message } }
  }, [level, actor.id, scene])
  const clip = scene.timelines.find(item => item.id === timelineId)
  const duration = clip?.durationMs ?? 0
  const frameCount = Math.max(1, Math.ceil(duration * GAME_STEP_HZ / 1000))
  const timeMs = clip ? Math.min(tick * 1000 / GAME_STEP_HZ, duration) : 0
  useEffect(() => {
    if (!playing || !duration || disabled) return
    const timer = window.setInterval(() => setTick(current => (current + 1) % frameCount), 1000 / GAME_STEP_HZ)
    return () => window.clearInterval(timer)
  }, [playing, duration, frameCount, disabled])

  const preview = useMemo(() => {
    if (!space.value || !activeChain) return undefined
    const basis = space.value
    const others = new Map<string, RigGoal>()
    for (const item of chains) {
      if (item === activeChain) continue
      const draft = drafts.get(item.upper.id)
      if (!draft?.target || !sameChain(item.ref, draft.chain)) continue
      try {
        others.set(item.upper.id, { point: gameIKPreviewTarget(level, basis, draft.target), space: 'composition', weight: draft.goalWeight })
      } catch { /* A broken goal remains editable on its own row. */ }
    }
    try {
      const bound = target && gameIKPreviewTarget(level, basis, target)
      const goal = testPoint ? free ?? bound : bound
      return { value: sampleGameIKPreview(scene, activeChain.ref, goal, fields.goalWeight, timeMs, timelineId, basis.compositionToWorld, others),
        otherIds: Array.from(others.keys()) }
    } catch (error) { return { issue: (error as Error).message } }
  }, [scene, activeChain, chains, drafts, timeMs, timelineId, fields.goalWeight, free, testPoint, target, level, space])
  const diagnostic = preview?.value?.diagnostic
  const solved = diagnostic && diagnostic.status !== 'inactive' ? diagnostic : undefined
  const otherSolved = (preview?.otherIds ?? []).flatMap(id => {
    const result = preview?.value?.diagnostics.get(id)
    return result && result.status !== 'inactive' ? [result] : []
  })
  const distance = preview?.value?.worldDistance
  const sourceChanged = baseline.current.scene !== scene || baseline.current.controller !== controller
  const selectedName = selectedTarget ? `${selectedTarget.root.name} / ${selectedTarget.member.name}`
    : targetActor?.name ?? (target?.kind === 'world' ? 'World Position' : undefined)
  const targetShapes = useMemo(() => {
    const basis = space.value
    if (!basis || !targetActor) return []
    return level.entities.flatMap(part => {
      if (part.id !== targetActor.id && (!selectedTarget || part.assemblyMember?.rootId !== selectedTarget.root.id)) return []
      const shape = readGameShape2D(resolveGameComponents(part, project.definitions.find(item => item.id === part.definitionId)))
      return shape ? [{ id: part.id, shape, basis: basis.worldToComposition.multiply(basis.matrices.get(part.id)!) }] : []
    })
  }, [level, project.definitions, selectedTarget, space, targetActor])
  /** Publish all staged bindings together. Pose-test points stay local. */
  const apply = () => {
    if (!space.value || sourceChanged || disabled) return
    const bindings: GameIKBinding[] = []
    for (const item of Array.from(drafts.values())) {
      if (!item.target) {
        const name = scene.layers.find(layer => layer.id === item.chain.upperId)?.name ?? item.chain.upperId
        setApplyError(`Choose a target for "${name}".`)
        return
      }
      bindings.push({ ...item, target: item.target })
    }
    let issue: string | undefined
    const ok = onEdit('Bind 2D IK Controller', source => {
      try {
        if (!source) throw new Error('The Game project is unavailable.')
        return setGameIKBindings(source, level.id, actor.id, scene, bindings, baseline.current.controller, () => crypto.randomUUID())
      } catch (error) { issue = (error as Error).message; throw error }
    })
    if (ok === false) setApplyError(issue ?? 'The binding could not be saved.')
    else onClose()
  }

  return <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.editor}`} aria-labelledby={title}
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className={dialogStyles.form}>
      <header className={styles.header}>
        <div><h2 id={title}>IK Editor</h2><p>{actor.name} / {scene.composition.id}</p></div>
        <div className={styles.actions}>
          <button className="desktop-project-button" type="button" onClick={() => { setTimelineId(''); setPlaying(false); setTick(0) }}>Rest Pose</button>
          <button className="desktop-project-button" type="button" disabled={!clip || disabled} onClick={() => setPlaying(value => !value)}>{playing ? 'Pause Preview' : 'Preview'}</button>
          <button className="desktop-project-button" type="button" disabled={!clip || playing || disabled} onClick={() => setTick(value => (value + 1) % frameCount)}>Step</button>
          <button className="desktop-project-button" type="button" onClick={() => { setTick(0); setPlaying(false); setFree(undefined); setTestPoint(false) }}>Reset Preview</button>
        </div>
      </header>
      <div className={styles.layout}>
        <section className={styles.pane} aria-label="Rig">
          <h3>Rig</h3>
          <fieldset className={styles.chains} aria-label="2D IK chains">
            {chains.map(item => <label key={item.upper.id}>
              <input data-ik-chain type="radio" name={title} checked={item === activeChain} disabled={disabled}
                onChange={() => { selectChain(item.upper.id); setFree(undefined); setTestPoint(false); setApplyError(undefined) }} />
              <span>{item.upper.name}<small>{item.lower.name} → {item.target.name}</small>
                {drafts.has(item.upper.id) && <small>{drafts.get(item.upper.id)?.target ? 'Configured' : 'Choose target'}</small>}</span>
            </label>)}
          </fieldset>
          {!activeChain && <p role="status">{chainId ? 'The selected chain is unavailable. Choose a compatible chain.'
            : 'No two-bone IK chain is available in this composition.'}</p>}
          {unavailable.map(item => <div key={item.chain.upperId}>
            <p>Unavailable · {item.chain.upperId}</p>
            <button className="desktop-project-button" type="button" disabled={disabled}
              onClick={() => removeDraft(item.chain.upperId)}>Remove {item.chain.upperId} Binding</button>
          </div>)}
          <button className="desktop-project-button" type="button"
            onClick={() => { onClose(); onOpenComposition(compositionId) }}>Open 2D Source</button>
        </section>
        <section className={styles.preview} aria-label="Pose Preview">
          <div className={styles.actions}>
            <button type="button" className="desktop-project-button" aria-pressed={bones} onClick={() => setBones(!bones)}>Bones</button>
            <button type="button" className="desktop-project-button" aria-pressed={goals} onClick={() => setGoals(!goals)}>Goals</button>
            <button type="button" className="desktop-project-button" aria-pressed={testPoint} disabled={!activeChain}
              onClick={() => { if (!testPoint && solved) setFree(solved.composition.target); setTestPoint(!testPoint) }}>Preview Point</button>
          </div>
          <GameIKViewport scene={scene} preview={preview?.value} solved={solved} otherSolved={otherSolved} showBones={bones} showGoals={goals}
            targetShapes={targetShapes} targetName={testPoint ? 'Preview Point' : selectedName} onPick={testPoint ? setFree : undefined} />
          {(space.issue || preview?.issue) && <p role="alert">{space.issue || preview?.issue}</p>}
          {diagnostic && <p role="status"><strong>{diagnostic.status}</strong>{diagnostic.status === 'inactive'
            ? ` · ${diagnostic.reason}` : distance !== undefined && ` · ${distance.toFixed(2)} du · ${distance <= fields.reachThreshold ? 'Within Reach' : 'Out of Reach'}`}</p>}
        </section>
        <section className={styles.pane} aria-label="Goal">
          <h3>{activeChain ? `${activeChain.upper.name} Goal` : 'Goal'}</h3>
          <p>Two Bone 2D</p>
          <GameIKTargetFields key={chainId} level={level} target={target} disabled={disabled || !activeChain} onChange={value => {
            editDraft({ target: value }); setFree(undefined); setTestPoint(false)
          }} />
          {selected && <button className="desktop-project-button" type="button" disabled={disabled}
            onClick={() => { removeDraft(selected.chain.upperId); setFree(undefined); setTestPoint(false) }}>Remove Chain Binding</button>}
          {(Object.keys(GAME_IK_FIELDS) as (keyof typeof GAME_IK_FIELDS)[]).map(key => {
            const { defaultValue, ...field } = GAME_IK_FIELDS[key]
            return <NumberField key={key} {...field} resetValue={defaultValue} value={fields[key]} disabled={disabled || !activeChain}
              onChange={value => editDraft({ [key]: value })} />
          })}
          {testPoint && free && (['x', 'y'] as const).map(axis => <NumberField key={axis} label={`Preview ${axis.toUpperCase()}`}
            unit="px" value={free[axis]} disabled={disabled} onChange={value => setFree(current => current && ({ ...current, [axis]: value }))} />)}
        </section>
      </div>
      {(sourceChanged || applyError) && <p className={styles.issue} role="alert">{applyError ?? 'The IK source changed. Reopen IK Editor.'}</p>}
      <footer className={styles.footer}>
        <label className={styles.control}>Preview Clip<select value={timelineId}
          onChange={event => { setTimelineId(event.currentTarget.value); setTick(0); setPlaying(false) }}>
          <option value="">Rest Pose</option>
          {scene.timelines.map((item, index) => <option key={item.id} value={item.id}>{scene.stateMachines?.flatMap(machine => machine.states)
            .find(state => state.timelineId === item.id)?.name ?? `Timeline ${index + 1}`}</option>)}
        </select></label>
        <input aria-label="Preview tick" type="range" min={0} max={frameCount - 1} value={tick} disabled={!clip}
          onChange={event => { setTick(Number(event.currentTarget.value)); setPlaying(false) }} />
        <output>{Math.round(timeMs)} ms</output>
        <button className="desktop-project-button" type="button" data-ik-cancel onClick={onClose}>Cancel</button>
        <button className="desktop-project-button desktop-primary" type="button"
          disabled={disabled || sourceChanged || (!drafts.size && !original.length) || !space.value} onClick={apply}>Apply</button>
      </footer>
    </div>
  </dialog>
}

/** Scale the actual composition canvas and planar rig overlay together.
 * Bounds include the goal even when it falls outside the source canvas. */
function GameIKViewport({ scene, preview, solved, otherSolved, showBones, showGoals, targetShapes, targetName, onPick }: {
  scene: ChronoScene; preview?: ReturnType<typeof sampleGameIKPreview>
  solved?: Exclude<ReturnType<typeof sampleGameIKPreview>['diagnostic'], { status: 'inactive' } | undefined>
  otherSolved: readonly Exclude<ReturnType<typeof sampleGameIKPreview>['diagnostic'], { status: 'inactive' } | undefined>[]
  showBones: boolean; showGoals: boolean; targetName?: string; onPick?(point: Vec2): void
  targetShapes: readonly { id: string; shape: GameShape2D; basis: Matrix2D }[]
}) {
  const { width, height } = scene.composition
  const stage = useRef<HTMLDivElement>(null)
  const [displayWidth, setDisplayWidth] = useState(0)
  useLayoutEffect(() => {
    const target = stage.current!
    const observer = new ResizeObserver(() => setDisplayWidth(target.clientWidth))
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  const measured = solved ? [...otherSolved, solved] : otherSolved
  const xs = measured.map(chain => chain.composition.target.x), ys = measured.map(chain => chain.composition.target.y)
  const x = Math.min(0, ...xs), y = Math.min(0, ...ys)
  const right = Math.max(width, ...xs), bottom = Math.max(height, ...ys)
  const pad = Math.max(width, height) * .08
  const area = { x: x - pad, y: y - pad, width: right - x + pad * 2, height: bottom - y + pad * 2 }
  const ratio = area.width / area.height
  const zoom = displayWidth > 0 ? displayWidth / area.width : 1
  return <div ref={stage} className={styles.stage} style={{ aspectRatio: ratio, '--ik-preview-ratio': ratio } as CSSProperties}>
    <div className={styles.artwork} style={{ left: `${-area.x / area.width * 100}%`, top: `${-area.y / area.height * 100}%`,
      width: `${width / area.width * 100}%`, height: `${height / area.height * 100}%` }}>
      {preview && <GameCompositionView scene={scene} timeMs={preview.sample.timeMs} sample={preview.sample} />}
    </div>
    <svg viewBox={`${area.x} ${area.y} ${area.width} ${area.height}`} aria-label="2D IK pose and target"
      onPointerDown={event => {
        if (!onPick || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const transform = event.currentTarget.getScreenCTM()
        if (transform) onPick(new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse()))
      }}
      onPointerMove={event => {
        if (!onPick || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        const transform = event.currentTarget.getScreenCTM()
        if (!transform) return
        const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
        onPick({ x, y })
      }}>
      {targetShapes.map(({ id, shape, basis }) => <foreignObject key={id}
        x={-shape.width / 2} y={-shape.height / 2} width={shape.width} height={shape.height}
        transform={`matrix(${basis.toArray().join(' ')})`} opacity={.7} pointerEvents="none">
        <GameShapeView shape={shape} />
      </foreignObject>)}
      {measured.map(chain => {
        const { shoulder, elbow, tip } = chain.composition
        const selected = chain === solved
        const label = selected ? targetName ?? 'Authored target'
          : scene.layers.find(layer => layer.id === chain.upperId)?.name ?? chain.upperId
        return <g key={chain.upperId} data-ik-preview-chain={chain.upperId} opacity={selected ? 1 : .65}>
          {showBones && <polyline points={`${shoulder.x},${shoulder.y} ${elbow.x},${elbow.y} ${tip.x},${tip.y}`}
            fill="none" stroke="#84c1ff" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
          {showGoals && <g transform={`scale(${1 / zoom})`}>
            <IKReachGuide chain={chain} zoom={zoom} label={label} />
          </g>}
        </g>
      })}
    </svg>
    {targetName && <div className={styles.target}>{targetName}</div>}
  </div>
}
