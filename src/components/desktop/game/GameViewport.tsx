'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { readGameLight2D, readGameShape2D } from '@/lib/game/componentRegistry'
import type { GameHudSourceV1 } from '@/lib/game/hud/gameHud'
import { gameHudHealth, gameHudTimeMs } from '@/lib/game/hud/gameHudPresentation'
import { gameAssemblyActorIds } from '@/lib/game/project'
import type { GameActorFrame, GameFrame } from '@/lib/game/runtime'
import type { ChronoScene } from '@/lib/types'
import { gameActorFallbackAppearance } from '@/lib/game/render/gameActorFallbackAppearance'
import { gameCamera2DProjectedRect, gameCamera2DWorldCorners, gameWorldProjection } from '@/lib/game/render/gameCamera2D'
import { interpolateGameActorPose } from '@/lib/game/render/interpolateGameActorPose'
import { sampleGameCamera2D } from '@/lib/game/render/sampleGameCamera2D'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'
import type { EntityDefinition, GameLevelProfile, Level } from '@/lib/game/types'
import type { GameUiScreenAction, GameUiScreenActionAvailability, GameUiScreenV1 } from '@/lib/game/ui-screen'
import { transformBounds } from '@/lib/geometry/boundsMath'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { LayerSelection } from '@/lib/selection/layerSelection'
import { GAME_COMPOSITION_DRAG_TYPE, GAME_SPRITE_DRAG_TYPE, type GameCompositionOption, type GamePlacement } from './gameAuthoring'
import { gameActorSelectionModifiers, type GameActorSelectionModifiers } from './gameInspection'
import { GameEmitterGizmos } from './GameEmitterGizmos'
import { GAME_DEFINITION_DRAG_TYPE, GAME_PREFAB_DRAG_TYPE } from './gameLibraryCatalog'
import { GameTransformGizmo, type GameTransformOverlay } from './GameTransformGizmo'
import { GameHudOverlay } from './GameHudOverlay'
import { GameUiScreenOverlay } from './GameUiScreenOverlay'
import { GameUiScreenActions } from './GameUiScreenActions'
import { GameLight2DLayer } from './GameLight2DLayer'
import { GameSceneGizmos } from './GameSceneGizmos'
import { GameShapeView } from './GameShapeView'
import type { GamePlacementPlan } from './gamePlacementTools'
import {
  frameGameCamera, gameFrameToDesign, gameFrameToWorld, gameViewportSvgPoints, resolveGameCameraFollowGuides, resolveGameSceneGeometry,
  resolveGameViewportGeometry, zoomGameEditorCamera,
  type GameEditorCamera, type GameViewportProjection, type GameViewportSize,
} from './gameViewportGeometry'
import viewportStyles from './gameViewportSettings.module.css'
import styles from './gameWorkspace.module.css'
import { findGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'
import { gameTileMapWorldVisuals, isGameTileMapVisualId } from '@/lib/game/tilemap/tileMapWorld'

export type GameVisualRenderer = (compositionId: string, timeMs: number, sample?: GameActorFrame['animation'], source?: ChronoScene, sourceLayerId?: string) => ReactNode

/** Adapt resolved source objects to the same visual shape as an isolated runtime frame. */
function authoredActors(entities: readonly Level['entities'][number][]): readonly GameActorFrame[] {
  const assemblyActors = gameAssemblyActorIds(entities)
  return entities.map(entity => {
    const visual = entity.components.find(component => component.type === 'visual2d')
    const box = entity.components.find(component => component.type === 'boxCollider2d')
    const sensor = entity.components.find(component => component.type === 'trigger2d')
    const { scaleX, scaleY } = entity.transform
    /** Sizes in the snapshot are world-aligned design units, with scale already applied. */
    const size = (shape: { width: number; height: number }) => ({ width: shape.width * Math.abs(scaleX), height: shape.height * Math.abs(scaleY) })
    return { id: entity.id, name: entity.name, ...entity.transform,
      compositionId: visual?.compositionId, shape: readGameShape2D(entity.components), collider: box && size(box), trigger: sensor && size(sensor),
      ...(visual?.sourceLayerId && { sourceLayerId: visual.sourceLayerId }),
      light2d: readGameLight2D(entity.components),
      ...(assemblyActors.has(entity.id) && { assemblyStructure: true }),
      isPlayer: entity.components.some(component => component.type === 'player2d'),
    }
  })
}

/** Size the Scene selection to the linked component's reference geometry. */
function visualSize(actor: GameActorFrame, composition?: GameCompositionOption) {
  if (actor.shape) return { width: actor.shape.width, height: actor.shape.height }
  const bounds = actor.sourceLayerId ? findGameLayerArtwork(composition?.source, actor.sourceLayerId) : composition
  return { width: bounds?.width ?? 96, height: bounds?.height ?? 96 }
}

/** Place a named object at its world center. Game debug geometry is separate from the artwork transform. */
function ViewportActor({ actor, previous, alpha, label, selected, primary, showDebug, showActorGizmos,
  canSelect, composition, timeMs, renderVisual, onSelect, onSelectCollision }: {
  actor: GameActorFrame; previous?: GameActorFrame; alpha: number; label: string
  selected: boolean; primary: boolean; showDebug: boolean; showActorGizmos: boolean; canSelect: boolean; composition?: GameCompositionOption
  timeMs: number; renderVisual?: GameVisualRenderer; onSelect(modifiers: GameActorSelectionModifiers): void
  onSelectCollision?(role: 'boxCollider2d' | 'trigger2d'): void
}) {
  const { x, y, rotation } = interpolateGameActorPose(actor, previous, alpha)
  const visual = actor.shape ? <GameShapeView shape={actor.shape} /> : actor.compositionId && renderVisual?.(actor.compositionId, timeMs, actor.animation, undefined, actor.sourceLayerId)
  const tileMap = isGameTileMapVisualId(actor.id)
  const doorAngle = actor.doorAngleDegrees ?? 0
  const visualStyle: CSSProperties = { ...visualSize(actor, composition),
    ...(tileMap && { imageRendering: 'pixelated' }),
    transform: `translate(-50%, -50%) rotate(${rotation + doorAngle}deg) scale(${actor.scaleX}, ${actor.scaleY})` }
  const size = (showDebug && (actor.collider ?? actor.trigger)) || { width: 20, height: 20 }
  const targetStyle = visual ? visualStyle : { width: Math.max(24, size.width), height: Math.max(24, size.height) }
  const fallback = !canSelect && !visual && !tileMap ? gameActorFallbackAppearance(actor) : undefined
  const actorGizmo = showActorGizmos && !actor.light2d
  return <div className={styles.actor} style={{ left: x, top: y }} data-selected={selected} data-primary={primary} data-player={actor.isPlayer}
    data-game-actor={actor.id} data-game-actor-rotation={rotation + doorAngle}>
    {visual && <div className={styles.visual} style={visualStyle}>{visual}</div>}
    {fallback && <div className={viewportStyles.playShape} data-game-fallback-actor={actor.id} aria-hidden="true" style={{
      width: fallback.width, height: fallback.height, background: fallback.fill, outlineColor: fallback.stroke,
      transform: `translate(-50%, -50%) rotate(${fallback.rotation}deg)`,
    }} />}
    {canSelect && showDebug && actor.collider && <div className={styles.collider} style={actor.collider} aria-hidden="true" />}
    {canSelect && showDebug && actor.trigger && <div className={styles.trigger} style={actor.trigger} aria-hidden="true" />}
    {canSelect && !visual && actor.doorProgress !== undefined && <div className={styles.door} aria-hidden="true"
      style={{ width: actor.collider?.width ?? previous?.collider?.width ?? 48, transform: `translate(-50%, -50%) rotate(${doorAngle}deg)` }} />}
    {canSelect && (visual || actorGizmo || (showDebug && (actor.collider || actor.trigger))) &&
      <button type="button" className={styles.actorTarget} style={targetStyle}
      aria-label={`Select ${label}`} aria-pressed={selected} aria-current={primary || undefined} data-primary={primary}
      onClick={event => onSelect(gameActorSelectionModifiers(event))}
      onKeyDown={event => {
        const modifiers = gameActorSelectionModifiers(event)
        if ((event.key !== 'Enter' && event.key !== ' ') || (!modifiers.range && !modifiers.additive)) return
        event.preventDefault()
        event.stopPropagation()
        onSelect(modifiers)
      }} />}
    {canSelect && showDebug && onSelectCollision && (['boxCollider2d', 'trigger2d'] as const).map(role => {
      const bounds = role === 'boxCollider2d' ? actor.collider : actor.trigger
      if (!bounds) return null
      return <svg key={role} className={styles.collisionTarget} width={bounds.width} height={bounds.height} aria-hidden="true">
        <rect width={bounds.width} height={bounds.height} fill="none" stroke="transparent" strokeWidth="8"
          vectorEffect="non-scaling-stroke" pointerEvents="stroke" data-game-collision-edge={role} onClick={event => {
            event.stopPropagation()
            onSelectCollision(role)
          }} />
      </svg>
    })}
    {canSelect && primary && actorGizmo && <span className={styles.actorLabel} aria-hidden="true">{label}</span>}
  </div>
}

/** Display detached transforms and world-aligned collision bounds over the Scene.
 * The outlines use the same composition sizes and world matrix as committed Actors.
 */
function PlacementGhost({ actor, composition, visual }: {
  actor: GameActorFrame; composition?: GameCompositionOption; visual?: ReactNode
}) {
  const shape = actor.collider ?? actor.trigger ?? { width: 20, height: 20 }
  const hasArtwork = actor.shape || actor.compositionId
  const outline: CSSProperties = hasArtwork
    ? { ...visualSize(actor, composition),
      transform: `translate(-50%, -50%) rotate(${actor.rotation}deg) scale(${actor.scaleX}, ${actor.scaleY})` }
    : shape
  return <div className={viewportStyles.placementGhost} aria-hidden="true" style={{ left: actor.x, top: actor.y }}
    data-game-placement-ghost data-world-x={actor.x} data-world-y={actor.y}
    data-world-rotation={actor.rotation}
    data-world-scale-x={actor.scaleX} data-world-scale-y={actor.scaleY}>
    <div className={viewportStyles.placementOutline} style={outline}>{visual}</div>
    {hasArtwork && actor.collider && <div className={styles.collider} style={actor.collider} />}
    {actor.trigger && (hasArtwork || actor.collider) && <div className={styles.trigger} style={actor.trigger} />}
  </div>
}

/** Serialize the shared affine transform without changing the CSS transform origin. */
function cssMatrix(matrix: Matrix2D): string { return `matrix(${matrix.toArray().join(',')})` }

/** Present the editable world or the isolated camera output. Scene navigation
 * and picking share a transform. Game Preview clips the world to the design
 * screen before applying the temporary device policy. */
export function GameViewport({ level, frame, timeMs, interpolate, showDebug, showGrid, showCameraFrame, showEmitterGizmos, emitterSources, view, realtimeEdit,
  showActorGizmos, showCameraGizmos, showLightGizmos, actorSelection, cameraSelected, spawnSelectedId,
  compositions, renderVisual, display, device, projection, profile, camera, onCamera, onPresented,
  onSelect, onSelectCamera, onSelectSpawn, onSelectRole, onPlaceVisual, onPlaceSprite, onPlaceDefinition, onPlacePrefab, placement, transform, hud, hudScreen, hudSources,
  activeHudSources = hudSources, previousHudSignals,
  pauseScreen, flowScreen, uiDefinitions, uiActions }: {
  level: Level; frame?: GameFrame; timeMs: number; interpolate: boolean; showDebug: boolean; actorSelection: LayerSelection
  showGrid: boolean; showCameraFrame: boolean; view: 'scene' | 'preview'; realtimeEdit: boolean; cameraSelected: boolean
  showEmitterGizmos?: boolean; emitterSources?: ReadonlyMap<string, ChronoScene>
  showActorGizmos?: boolean; showCameraGizmos?: boolean; showLightGizmos?: boolean; spawnSelectedId?: string
  compositions: readonly GameCompositionOption[]; renderVisual?: GameVisualRenderer
  display: GameDisplaySettings; device: GameViewportSize; projection: GameViewportProjection; profile: GameLevelProfile; camera: GameEditorCamera
  onCamera?: Dispatch<SetStateAction<GameEditorCamera>>; onPresented?(atMs: number | null): void
  onSelect(id?: string, modifiers?: GameActorSelectionModifiers): void; onPlaceVisual(composition: GameCompositionOption, placement: GamePlacement): void
  onSelectCamera(): void
  onSelectSpawn?(id: string): void
  onSelectRole?(id: string, role: 'light2d' | 'boxCollider2d' | 'trigger2d'): void
  onPlaceDefinition?(id: string, placement: GamePlacement): void
  onPlacePrefab?(id: string, placement: GamePlacement): void
  onPlaceSprite?(id: string, placement: GamePlacement): void
  placement?: Pick<GamePlacementPlan, 'entities' | 'mirrorLine'>
  transform?: GameTransformOverlay
  hud?: GameHudSourceV1
  hudScreen?: GameUiScreenV1
  hudSources?: ReadonlyMap<string, ChronoScene>
  activeHudSources?: ReadonlyMap<string, ChronoScene>
  previousHudSignals?: GameFrame['hudSignals']
  pauseScreen?: GameUiScreenV1
  flowScreen?: { screen?: GameUiScreenV1; availability?: GameUiScreenActionAvailability; fallback?: ReactNode }
  uiDefinitions?: readonly EntityDefinition[]
  uiActions?: { active: boolean; gamepadAllowed: boolean; focusFallback(): HTMLElement | null; onAction(action: GameUiScreenAction, commandId?: string): void }
}) {
  const host = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const pan = useRef<{ id: number; x: number; y: number }>()
  const transformPress = useRef(false)
  const [available, setAvailable] = useState({ width: 0, height: 0 })
  const [dragging, setDragging] = useState(false)
  const [panning, setPanning] = useState(false)
  const [editTime, setEditTime] = useState(0)
  const canEdit = view === 'scene'

  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    const view = element.ownerDocument.defaultView
    /** Leave a selection margin around the fitted level without changing its coordinate space. */
    const measure = () => {
      const width = Math.max(0, element.clientWidth - 28)
      const height = Math.max(0, element.clientHeight - 28)
      setAvailable(current => current.width === width && current.height === height ? current : { width, height })
    }
    measure()
    if (!view?.ResizeObserver) {
      view?.addEventListener('resize', measure)
      return () => view?.removeEventListener('resize', measure)
    }
    const observer = new view.ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const doc = host.current?.ownerDocument
    const view = doc?.defaultView
    if (!realtimeEdit || !view || !doc) return
    let handle: number | undefined
    let previous: number | undefined
    /** Advance only the editor's visual sampling clock while its tab is visible. */
    const advance = (now: number) => {
      const elapsed = previous === undefined ? 0 : now - previous
      previous = now
      if (elapsed > 0) setEditTime(time => time + elapsed)
      handle = view.requestAnimationFrame(advance)
    }
    /** Keep the frozen sample across visibility changes and exclude hidden time. */
    const update = () => {
      if (handle !== undefined) view.cancelAnimationFrame(handle)
      previous = undefined
      handle = doc.hidden ? undefined : view.requestAnimationFrame(advance)
    }
    update()
    doc.addEventListener('visibilitychange', update)
    return () => {
      if (handle !== undefined) view.cancelAnimationFrame(handle)
      doc.removeEventListener('visibilitychange', update)
    }
  }, [realtimeEdit])

  const width = frame?.width ?? level.width
  const height = frame?.height ?? level.height
  const { width: designWidth, height: designHeight } = frame?.cameraDesign ?? display
  const { scaling } = display
  const { width: deviceWidth, height: deviceHeight } = device
  const runtimeCamera = frame ? sampleGameCamera2D(frame) : level.camera2d
  const geometry = useMemo(() => canEdit
    ? resolveGameSceneGeometry(available, { width, height }, projection, camera)
    : resolveGameViewportGeometry(available, { width, height }, { width: designWidth, height: designHeight, scaling },
      { width: deviceWidth, height: deviceHeight }, projection, camera, runtimeCamera, true),
  [available, canEdit, width, height, designWidth, designHeight, scaling, deviceWidth, deviceHeight, projection, camera, runtimeCamera])
  const worldToFrame = useMemo(() => geometry?.designToFrame.multiply(geometry.worldToDesign), [geometry])
  const cameraRect = canEdit && gameCamera2DProjectedRect(level, display, level.camera2d, profile)
  const cameraCorners = canEdit && geometry
    ? gameCamera2DWorldCorners(level, display, level.camera2d, profile).map(point => geometry.worldToDesign.applyToPoint(point)) : undefined
  const cameraBadge = canEdit && level.camera2d && worldToFrame?.applyToPoint(level.camera2d)
  const followGuides = canEdit && cameraSelected && showCameraFrame && geometry && level.camera2d
    ? resolveGameCameraFollowGuides(level, profile, level.camera2d, geometry.worldToDesign) : undefined
  const planarGuide = profile === '2d' && projection === '2d'
  const sourceActors = useMemo(() => authoredActors([...gameTileMapWorldVisuals(level), ...level.entities]), [level])
  const ghosts = useMemo(() => placement ? authoredActors(placement.entities) : [], [placement])
  const mirror = placement?.mirrorLine
  const actors = frame?.actors ?? sourceActors
  const hudHealth = !canEdit && hud ? gameHudHealth(frame) : undefined
  const sampledTime = frame ? timeMs : editTime
  const visible = Boolean(geometry)

  useLayoutEffect(() => { if (!visible) onPresented?.(null) }, [visible, onPresented])
  useLayoutEffect(() => {
    const doc = host.current?.ownerDocument
    if (visible && !doc?.hidden) onPresented?.(doc?.defaultView?.performance.now() ?? performance.now())
  }, [visible, frame, sampledTime, onPresented])

  useEffect(() => {
    const element = stage.current
    if (!element || !geometry || !onCamera) return
    /** Zoom around the pointer in the design screen, inverting the device scale and offset. */
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const bounds = element.getBoundingClientRect()
      const point = gameFrameToDesign(geometry, { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1)
      onCamera(current => zoomGameEditorCamera(current, Math.exp(-pixels / 500),
        { x: point.x - geometry.design.width / 2, y: point.y - geometry.design.height / 2 }))
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [geometry, onCamera])

  /** Release a captured pan gesture on completion, cancellation, or capture loss. */
  const endPan = (id: number) => {
    if (pan.current?.id !== id) return
    pan.current = undefined
    setPanning(false)
  }

  return <div ref={host} className={`${styles.viewport} ${viewportStyles.host}`} data-dragging={dragging}
    data-game-viewport-view={view} data-game-level-profile={profile} data-game-view-projection={projection}
    onPointerDownCapture={event => {
      if (!event.isPrimary || event.button !== 0) return
      transformPress.current = event.target instanceof Element && !!event.target.closest('[data-game-transform-gizmo]')
    }}
    onClickCapture={event => {
      // Escape or capture loss can retarget the eventual click to the Scene
      // background. A handle press must never change the authored selection.
      if (!transformPress.current || event.detail === 0) return
      transformPress.current = false
      event.preventDefault()
      event.stopPropagation()
    }}
    onClick={event => {
    if (event.currentTarget === event.target && canEdit) onSelect()
  }}>
    {geometry && <div ref={stage} className={`${styles.stage} ${viewportStyles.stage}`} style={geometry.frame} data-panning={panning}
      onPointerDown={event => {
        if (!onCamera || event.button !== 1) return
        event.preventDefault()
        pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        event.currentTarget.setPointerCapture?.(event.pointerId)
        setPanning(true)
      }} onPointerMove={event => {
        const gesture = pan.current
        if (!onCamera || gesture?.id !== event.pointerId) return
        const dx = (event.clientX - gesture.x) / geometry.designToFrame.a
        const dy = (event.clientY - gesture.y) / geometry.designToFrame.d
        pan.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        onCamera(current => ({ ...current, x: current.x + dx, y: current.y + dy }))
      }} onPointerUp={event => endPan(event.pointerId)} onPointerCancel={event => endPan(event.pointerId)}
      onLostPointerCapture={event => endPan(event.pointerId)}
      onClick={event => { if (event.currentTarget === event.target && canEdit) onSelect() }}
      onDragOver={event => {
        const types = event.dataTransfer.types
        if (!canEdit || !types.some(type => type === GAME_COMPOSITION_DRAG_TYPE || type === 'text/plain'
          || (onPlaceSprite && type === GAME_SPRITE_DRAG_TYPE)
          || (onPlacePrefab && type === GAME_PREFAB_DRAG_TYPE)
          || (onPlaceDefinition && type === GAME_DEFINITION_DRAG_TYPE))) return
        event.preventDefault()
        const bounds = event.currentTarget.getBoundingClientRect()
        const position = gameFrameToWorld(geometry, { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
        event.dataTransfer.dropEffect = position ? 'copy' : 'none'
        setDragging(Boolean(position))
      }} onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }} onDrop={event => {
        setDragging(false)
        if (!canEdit) return
        const bounds = event.currentTarget.getBoundingClientRect()
        const position = gameFrameToWorld(geometry, { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
        if (!position) return
        const spriteId = event.dataTransfer.getData(GAME_SPRITE_DRAG_TYPE)
        if (spriteId && onPlaceSprite) {
          event.preventDefault()
          onPlaceSprite(spriteId, position)
          return
        }
        const definitionId = event.dataTransfer.getData(GAME_DEFINITION_DRAG_TYPE)
        if (definitionId && onPlaceDefinition) {
          event.preventDefault()
          onPlaceDefinition(definitionId, position)
          return
        }
        const prefabId = event.dataTransfer.getData(GAME_PREFAB_DRAG_TYPE)
        if (prefabId && onPlacePrefab) {
          event.preventDefault()
          onPlacePrefab(prefabId, position)
          return
        }
        const id = event.dataTransfer.getData(GAME_COMPOSITION_DRAG_TYPE) || event.dataTransfer.getData('text/plain')
        const composition = compositions.find(item => item.id === id)
        if (!composition) return
        event.preventDefault()
        onPlaceVisual(composition, position)
      }}>
      {!flowScreen && <div className={viewportStyles.design}
        style={{ width: geometry.design.width, height: geometry.design.height, transform: cssMatrix(geometry.designToFrame) }}
        onClick={event => { if (event.currentTarget === event.target && canEdit) onSelect() }}>
        <div className={styles.world} data-grid={showGrid} style={{ width, height, transform: cssMatrix(geometry.worldToDesign) }} onClick={event => {
          if (event.currentTarget === event.target && canEdit) onSelect()
        }}>
          {actors.map((actor, index) => {
            if (actor.hidden) return null
            const old = frame?.previousActors[index]
            const composition = compositions.find(item => item.id === actor.compositionId)
            const tileMap = isGameTileMapVisualId(actor.id)
            return <ViewportActor key={actor.id} actor={actor} previous={interpolate && old?.id === actor.id ? old : undefined}
              alpha={frame?.alpha ?? 1} label={actor.name} selected={canEdit && actorSelection.selectedIds.has(actor.id)}
              primary={canEdit && actor.id === actorSelection.primaryId}
              canSelect={canEdit && !tileMap} showDebug={showDebug} showActorGizmos={showActorGizmos !== false}
              composition={composition} timeMs={tileMap ? 0 : sampledTime} renderVisual={renderVisual}
              onSelect={modifiers => onSelect(actor.id, modifiers)}
              onSelectCollision={onSelectRole && (role => onSelectRole(actor.id, role))} />
          })}
          {showCameraFrame && cameraRect && planarGuide && <div className={viewportStyles.cameraFrame} aria-hidden="true" data-game-camera-frame
            data-selected={cameraSelected}
            style={{
              left: cameraRect.x, top: cameraRect.y, width: cameraRect.width, height: cameraRect.height,
              '--game-frame-stroke': `${1 / geometry.projectedToDesign.a}px`,
              '--game-frame-shade': `${Math.max(geometry.design.width, geometry.design.height) * 3 / geometry.projectedToDesign.a}px`,
            } as CSSProperties} />}
          {canEdit && mirror && <div className={viewportStyles.placementAxis} data-axis={mirror.axis} aria-hidden="true"
            style={mirror.axis === 'x'
              ? { left: mirror.position, top: -height, height: height * 3 }
              : { left: -width, top: mirror.position, width: width * 3 }} />}
          {canEdit && ghosts.map(actor => <PlacementGhost key={actor.id} actor={actor}
            composition={compositions.find(item => item.id === actor.compositionId)}
            visual={ghosts.length > 16 ? undefined : actor.shape ? <GameShapeView shape={actor.shape} />
              : actor.compositionId ? renderVisual?.(actor.compositionId, sampledTime, undefined, undefined, actor.sourceLayerId) : undefined} />)}
        </div>
        <GameLight2DLayer actors={actors} previousActors={interpolate ? frame?.previousActors : undefined}
          alpha={frame?.alpha ?? 1} worldToDesign={geometry.worldToDesign} design={geometry.design} />
        {showCameraFrame && !planarGuide && cameraCorners && <svg className={viewportStyles.projectedCameraFrame}
          width={geometry.design.width} height={geometry.design.height} aria-hidden="true">
          <path fillRule="evenodd" fill="rgb(5 12 23 / 28%)" d={`M0 0 H${geometry.design.width} V${geometry.design.height} H0 Z M${
            cameraCorners.map(point => `${point.x} ${point.y}`).join(' L')} Z`} />
          <polygon data-game-camera-frame data-selected={cameraSelected} points={gameViewportSvgPoints(cameraCorners)} />
        </svg>}
        {followGuides && <svg className={viewportStyles.followGuides}
          width={geometry.design.width} height={geometry.design.height} aria-hidden="true">
          {followGuides.bounds && <polygon data-game-camera-bounds points={gameViewportSvgPoints(followGuides.bounds)} />}
          {level.camera2d?.follow?.deadZone.x || level.camera2d?.follow?.deadZone.y
            ? <polygon data-game-camera-dead-zone points={gameViewportSvgPoints(followGuides.deadZone)} />
            : <circle data-game-camera-dead-zone cx={followGuides.deadZone[0].x} cy={followGuides.deadZone[0].y} r="3" />}
        </svg>}
        {hud && frame && hudHealth !== undefined && <GameHudOverlay hud={hud} design={geometry.design} device={device}
          scaling={scaling} health={hudHealth} artwork={hud.compositionId
            ? renderVisual?.(hud.compositionId, gameHudTimeMs(frame), undefined, activeHudSources?.get(hud.compositionId)) : undefined} />}
      </div>}
      {flowScreen?.screen && <GameUiScreenOverlay screen={flowScreen.screen} sources={hudSources} definitions={uiDefinitions}
        device={device} size={geometry.frame} availability={flowScreen.availability} independentClock />}
      {flowScreen?.fallback}
      {!canEdit && hudScreen && frame && <GameUiScreenOverlay screen={hudScreen} sources={activeHudSources} definitions={uiDefinitions}
        device={device} size={geometry.frame} frame={frame} previousSignals={previousHudSignals} hidden={!!flowScreen} />}
      {!flowScreen && !canEdit && pauseScreen && frame && <GameUiScreenOverlay screen={pauseScreen} sources={hudSources} definitions={uiDefinitions}
        device={device} size={geometry.frame} frame={frame} independentClock />}
      {!canEdit && (frame || flowScreen?.screen) && uiActions && <GameUiScreenActions
        screen={flowScreen ? flowScreen.screen : pauseScreen ?? (uiActions.active ? hudScreen : undefined)}
        device={device} size={geometry.frame} gamepadAllowed={uiActions.gamepadAllowed} availability={flowScreen?.availability}
        trapTab={flowScreen?.screen?.role !== 'main-menu'}
        onAction={uiActions.onAction} focusFallback={uiActions.focusFallback} />}
      {canEdit && worldToFrame && <GameSceneGizmos actors={level.entities} spawns={level.spawns}
        actorSelection={actorSelection} spawnSelectedId={spawnSelectedId} frame={geometry.frame} worldToFrame={worldToFrame}
        showActorGizmos={showActorGizmos ?? true} showLightGizmos={showLightGizmos ?? true} showCollisionGizmos={showDebug}
        onSelectActor={onSelect} onSelectSpawn={onSelectSpawn} onSelectRole={onSelectRole} />}
      {canEdit && showEmitterGizmos && worldToFrame && <GameEmitterGizmos actors={level.entities} selection={actorSelection}
        sources={emitterSources} frame={geometry.frame} timeMs={sampledTime} worldToFrame={worldToFrame} onSelect={onSelect} />}
      {canEdit && transform && worldToFrame && <GameTransformGizmo overlay={transform} worldToFrame={worldToFrame} />}
      {showCameraGizmos !== false && level.camera2d && cameraBadge && cameraBadge.x >= 0 && cameraBadge.x < geometry.frame.width - 25
        && cameraBadge.y >= 25 && cameraBadge.y < geometry.frame.height && <button type="button"
        className={`desktop-project-button ${viewportStyles.cameraBadge}`} style={{ left: cameraBadge.x, top: cameraBadge.y }}
        aria-label="Select Camera2D" title={level.camera2d.name} aria-pressed={cameraSelected} onClick={onSelectCamera}>
        <WelcomeIcon name="viewport" size={14} />
      </button>}
      {showCameraFrame && cameraRect && <div className={viewportStyles.cameraReadout}>
        {level.camera2d && showCameraGizmos !== false
          ? <button type="button" className="desktop-project-button" aria-label="Select Game Camera" aria-pressed={cameraSelected}
            onClick={onSelectCamera}><WelcomeIcon name="viewport" size={13} />{level.camera2d.name}</button>
          : <span>{level.camera2d?.name ?? 'Automatic camera'}</span>}
        <span>{designWidth} × {designHeight} px</span>
        {followGuides && <span>{followGuides.bounds ? 'Dead zone · Camera bounds' : 'Dead zone · Unbounded'}</span>}
        {onCamera && <button type="button" className="desktop-project-button" title="Frame Game Camera" aria-label="Frame Game Camera"
          onClick={() => onCamera(frameGameCamera(geometry, transformBounds(cameraRect,
            geometry.worldToProjected.multiply(gameWorldProjection(profile).invert())), 'projected'))}>
          <WelcomeIcon name="fit" size={14} />
        </button>}
      </div>}
    </div>}
  </div>
}
