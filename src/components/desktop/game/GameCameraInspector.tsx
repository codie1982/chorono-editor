'use client'

import {
  createGameCamera2D, createGameCamera2DFollow, GAME_CAMERA2D_MAX_BOUNDS_SIZE, GAME_CAMERA2D_MAX_DEAD_ZONE,
  GAME_CAMERA2D_MAX_HEIGHT, GAME_CAMERA2D_MAX_SMOOTHING_SECONDS, GAME_CAMERA2D_MIN_BOUNDS_SIZE,
  GAME_CAMERA2D_MIN_HEIGHT, GAME_CAMERA2D_POSITION_LIMIT, gameCamera2DProjectedRect,
} from '@/lib/game/render/gameCamera2D'
import { describeGameCameraFollowIssue, isGameCameraFollowTarget } from '@/lib/game/render/gameCamera2DSource'
import type { GameCamera2D, GameCamera2DBounds, GameCamera2DFollow, Level, SceneEntity } from '@/lib/game/types'
import { NameField, NumberField } from './GameInspectorInputs'
import cameraStyles from './gameCameraAuthoring.module.css'
import styles from './gameWorkspace.module.css'

const zoneFields = [
  { key: 'x', label: 'Camera Zone X', min: -GAME_CAMERA2D_POSITION_LIMIT, max: GAME_CAMERA2D_POSITION_LIMIT },
  { key: 'y', label: 'Camera Zone Y', min: -GAME_CAMERA2D_POSITION_LIMIT, max: GAME_CAMERA2D_POSITION_LIMIT },
  { key: 'width', label: 'Camera Zone Width', min: GAME_CAMERA2D_MIN_BOUNDS_SIZE, max: GAME_CAMERA2D_MAX_BOUNDS_SIZE },
  { key: 'height', label: 'Camera Zone Height', min: GAME_CAMERA2D_MIN_BOUNDS_SIZE, max: GAME_CAMERA2D_MAX_BOUNDS_SIZE },
] as const

/** Edit the selected level's orthographic camera through the same command as
 * level properties. The pose and Camera Zone are in XY world units. Follow
 * dead zone and frame coverage are in projected units. */
export function GameCameraInspector({ level, actors = level.entities, display, disabled, onEditLevel, onBack }: {
  level: Level; display: { width: number; height: number }; disabled: boolean
  actors?: readonly SceneEntity[]
  onEditLevel(label: string, edit: (current: Level) => Level): boolean | void
  onBack(): void
}) {
  const camera = level.camera2d
  if (!camera) return null
  const follow = camera.follow
  const zone = follow?.bounds.kind === 'custom' ? follow.bounds : undefined
  const followDefaults = follow && createGameCamera2DFollow(follow.targetId)
  const targets = actors.filter(isGameCameraFollowTarget)
  const missingTarget = follow && !targets.some(actor => actor.id === follow.targetId)
  const issue = describeGameCameraFollowIssue(level, actors)
  const defaults = createGameCamera2D(camera.id, level, display)
  const rect = gameCamera2DProjectedRect(level, display, camera)

  /** Apply one field edit to its current camera, preserving edits in unrelated fields. */
  const editCamera = (label: string, update: (active: GameCamera2D, current: Level) => GameCamera2D) => onEditLevel(label, current => {
    const active = current.camera2d
    if (current.id !== level.id || !active || active.id !== camera.id) return current
    const next = update(active, current)
    return next === active ? current : { ...current, camera2d: next }
  })

  /** Update the fixed authored frame. Fit stages its three values in the same command. */
  const edit = (label: string, change: Partial<Pick<GameCamera2D, 'name' | 'x' | 'y' | 'viewHeight'>>) => editCamera(label, active =>
    Object.entries(change).some(([key, value]) => active[key as keyof GameCamera2D] !== value) ? { ...active, ...change } : active)

  /** Select a resolved Player Actor. Replacing a target keeps the current
   * policy, while clearing follow removes its optional authored data. */
  const selectFollow = (targetId: string) => editCamera(targetId ? 'Set camera follow target' : 'Clear camera follow target', (active, current) => {
    if (active.follow?.targetId !== follow?.targetId || targetId === (active.follow?.targetId ?? '')) return active
    if (targetId) {
      if (!targets.some(item => item.id === targetId) || !current.entities.some(item => item.id === targetId)) return active
      return { ...active, follow: active.follow ? { ...active.follow, targetId } : createGameCamera2DFollow(targetId) }
    }
    const { follow: _cleared, ...fixed } = active
    return fixed
  })

  /** Apply settings to the active target only. A draft left open during a
   * target replacement cannot change the replacement's policy. */
  const editFollow = (label: string, update: (follow: GameCamera2DFollow, current: Level) => GameCamera2DFollow) =>
    editCamera(label, (active, current) => {
      if (!active.follow || active.follow.targetId !== follow?.targetId) return active
      const next = update(active.follow, current)
      return next === active.follow ? active : { ...active, follow: next }
    })

  /** Initialize a Camera Zone with the current whole-level world bounds. */
  const selectBounds = (kind: GameCamera2DBounds['kind']) => editFollow('Set camera bounds', (active, current) => {
    if (active.bounds.kind === kind) return active
    const bounds: GameCamera2DBounds = kind === 'custom'
      ? { kind, x: 0, y: 0, width: current.width, height: current.height }
      : { kind }
    return { ...active, bounds }
  })

  return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
    <h2 className={styles.dockTitle}>Inspector <small>Level camera</small></h2>
    <div className={styles.dockContent} key={camera.id}>
      <fieldset className={styles.fields}>
        <legend>Camera2D · Orthographic</legend>
        <NameField label="Camera name" value={camera.name} disabled={disabled} onChange={name => edit('Rename game camera', { name })} />
        <NumberField label="Camera center X" unit="wu" step={0.1} sourceRevision={camera} value={camera.x} disabled={disabled}
          min={-GAME_CAMERA2D_POSITION_LIMIT} max={GAME_CAMERA2D_POSITION_LIMIT} resetValue={defaults.x}
          onChange={x => edit('Move game camera X', { x })} />
        <NumberField label="Camera center Y" unit="wu" step={0.1} sourceRevision={camera} value={camera.y} disabled={disabled}
          min={-GAME_CAMERA2D_POSITION_LIMIT} max={GAME_CAMERA2D_POSITION_LIMIT} resetValue={defaults.y}
          onChange={y => edit('Move game camera Y', { y })} />
        <NumberField label="Camera view height" unit={level.profile === '2.5d' ? 'projected u' : 'wu'} step={1}
          sourceRevision={camera} value={camera.viewHeight} disabled={disabled}
          min={GAME_CAMERA2D_MIN_HEIGHT} max={GAME_CAMERA2D_MAX_HEIGHT} resetValue={defaults.viewHeight}
          onChange={viewHeight => edit('Set game camera coverage', { viewHeight })} />
        <p className={cameraStyles.readout}>Coverage · {Number(rect.width.toFixed(2))} × {Number(rect.height.toFixed(2))}
          {level.profile === '2.5d' ? ' projected units' : ' world units'}</p>
        <p className={cameraStyles.readout}>Design · {display.width} × {display.height} px</p>
        <div className={styles.groupActions}>
          <button type="button" className="desktop-project-button" disabled={disabled}
            onClick={() => edit('Fit game camera to level', { x: defaults.x, y: defaults.y, viewHeight: defaults.viewHeight })}>
            Fit level coverage
          </button>
          <button type="button" className="desktop-project-button" disabled={disabled} onClick={onBack}>Level properties</button>
        </div>
      </fieldset>
      <fieldset className={styles.fields}>
        <legend>Follow &amp; Bounds</legend>
        <label className={styles.field}>
          <span>Follow Target</span>
          <select className={`${styles.input} ${cameraStyles.select}`} disabled={disabled} value={follow?.targetId ?? ''}
            aria-invalid={missingTarget || undefined} onChange={event => selectFollow(event.currentTarget.value)}>
            <option value="">None · Fixed camera</option>
            {missingTarget && <option value={follow.targetId} disabled>Missing Player Actor · {follow.targetId}</option>}
            {targets.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
          </select>
        </label>
        {!targets.length && <p className={cameraStyles.readout}>Add Player Motion to an Actor in this level to make it available here.</p>}
        {missingTarget && <p className={cameraStyles.readout}>Choose a Player Actor or select None to clear the missing link.</p>}
        {follow && followDefaults && <>
          <NumberField label="Dead Zone X" unit="projected u" step={0.1} sourceRevision={follow} value={follow.deadZone.x}
            min={0} max={GAME_CAMERA2D_MAX_DEAD_ZONE} disabled={disabled} resetValue={followDefaults.deadZone.x}
            onChange={x => editFollow('Set camera dead zone X', active => x === active.deadZone.x ? active : { ...active, deadZone: { ...active.deadZone, x } })} />
          <NumberField label="Dead Zone Y" unit="projected u" step={0.1} sourceRevision={follow} value={follow.deadZone.y}
            min={0} max={GAME_CAMERA2D_MAX_DEAD_ZONE} disabled={disabled} resetValue={followDefaults.deadZone.y}
            onChange={y => editFollow('Set camera dead zone Y', active => y === active.deadZone.y ? active : { ...active, deadZone: { ...active.deadZone, y } })} />
          <p className={cameraStyles.readout}>Dead zone values are distances from the frame center along each projected axis.</p>
          <NumberField label="Smoothing" unit="s" step={0.01} sourceRevision={follow} value={follow.smoothingSeconds}
            min={0} max={GAME_CAMERA2D_MAX_SMOOTHING_SECONDS} disabled={disabled} resetValue={followDefaults.smoothingSeconds}
            onChange={smoothingSeconds => editFollow('Set camera smoothing', active => smoothingSeconds === active.smoothingSeconds
              ? active : { ...active, smoothingSeconds })} />
          <label className={styles.field}>
            <span>Camera Bounds</span>
            <select className={`${styles.input} ${cameraStyles.select}`} disabled={disabled} value={follow.bounds.kind}
              onChange={event => {
                const kind = event.currentTarget.value
                if (kind === 'level' || kind === 'unbounded' || kind === 'custom') selectBounds(kind)
              }}>
              <option value="unbounded">Unbounded</option><option value="level">Level Bounds</option><option value="custom">Camera Zone</option>
            </select>
          </label>
          {zone && <>
            <div className={cameraStyles.zoneFields} role="group" aria-label="Camera Zone">
              {zoneFields.map(({ key, label, min, max }) => {
                const resetValue = key === 'width' || key === 'height' ? level[key] : 0
                return <NumberField key={key} label={label} unit="wu" sourceRevision={zone} value={zone[key]}
                  min={min} max={max} resetValue={resetValue} disabled={disabled}
                  onChange={value => editFollow(`Set ${label}`, active => active.bounds.kind !== 'custom' || active.bounds[key] === value
                    ? active : { ...active, bounds: { ...active.bounds, [key]: value } })} />
              })}
            </div>
            <p className={cameraStyles.readout}>Camera Zone starts at the world-space top-left corner and must fit inside the level.</p>
          </>}
        </>}
        {issue && <p role="alert" className={cameraStyles.issue}>{issue}</p>}
      </fieldset>
    </div>
  </aside>
}
