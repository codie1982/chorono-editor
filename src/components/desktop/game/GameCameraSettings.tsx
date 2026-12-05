'use client'

import { gameCamera2DProjectedRect } from '@/lib/game/render/gameCamera2D'
import { describeGameCameraFollowIssue, isGameCameraFollowTarget } from '@/lib/game/render/gameCamera2DSource'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'
import type { Level, SceneEntity } from '@/lib/game/types'
import cameraStyles from './gameCameraAuthoring.module.css'
import styles from './gameSetup.module.css'

const units = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

/** Preview the selected level's resolved Camera2D coverage against the Display
 * draft. The Scene Inspector owns edits to the level's camera record. */
export function GameCameraSettings({ level, actors, display, onOpenCamera, navigationBlocked }: {
  level?: Level
  actors?: readonly SceneEntity[]
  display: GameDisplaySettings
  navigationBlocked?: boolean
  onOpenCamera?(): void
}) {
  if (!level) return <p role="status">Select a level to view its Camera2D.</p>
  const camera = level.camera2d
  const follow = camera?.follow
  const issue = describeGameCameraFollowIssue(level, actors)
  const target = (actors ?? level.entities).find(entity => entity.id === follow?.targetId && isGameCameraFollowTarget(entity))
  const bounds = follow?.bounds
  const frame = gameCamera2DProjectedRect(level, display, camera)
  const isometric = level.profile === '2.5d'
  const frameScale = Math.min(140 / display.width, 76 / display.height)
  return <div className={styles.startupGrid}>
    <div className={cameraStyles.stack}>
      <section className={styles.settingsCard} aria-label="Runtime Camera2D">
        <h4>Runtime Camera2D</h4>
        <dl className={styles.summary}>
          <dt>Level</dt><dd>{level.name}</dd>
          <dt>Active camera</dt><dd>{camera?.name ?? 'Automatic level framing'}</dd>
          <dt>Projection</dt><dd>{isometric ? '2.5D orthographic' : 'Orthographic'}</dd>
          <dt>{isometric ? 'Projected coverage' : 'World coverage'}</dt><dd>{units.format(frame.width)} × {units.format(frame.height)} u</dd>
        </dl>
        {onOpenCamera && <button type="button" className="desktop-project-button" disabled={navigationBlocked} onClick={onOpenCamera}>
          {camera ? 'Edit Camera2D in Scene' : 'Add Camera2D in Scene'}
        </button>}
        {onOpenCamera && navigationBlocked && <small>Apply or revert pending settings before opening Scene.</small>}
      </section>
      <section className={styles.settingsCard} aria-label="Camera follow and bounds">
        <h4>Follow &amp; Bounds</h4>
        <dl className={styles.summary}>
          <dt>Source</dt><dd>{camera ? 'Level Camera2D · Next Play' : 'Automatic level framing'}</dd>
          <dt>Follow Target</dt><dd>{target?.name ?? (follow ? 'Missing Player Actor' : 'None · Fixed camera')}</dd>
          {follow && <>
            <dt>Camera Bounds</dt><dd>{bounds?.kind === 'custom' ? 'Camera Zone' : bounds?.kind === 'level' ? 'Level Bounds' : 'Unbounded'}</dd>
            {bounds?.kind === 'custom' && <><dt>Camera Zone</dt><dd>{units.format(bounds.x)}, {units.format(bounds.y)} · {units.format(bounds.width)} × {units.format(bounds.height)} wu</dd></>}
            <dt>Dead Zone X / Y</dt><dd>{units.format(follow.deadZone.x)} / {units.format(follow.deadZone.y)} projected u</dd>
            <dt>Smoothing</dt><dd>{units.format(follow.smoothingSeconds)} s</dd>
          </>}
        </dl>
        {issue && <p role="alert" className={cameraStyles.issue}>{issue}</p>}
      </section>
    </div>
    <section className={styles.settingsCard} aria-label="Game frame">
      <h4>Game frame</h4>
      <div className={styles.cameraSettingFrame} aria-hidden="true">
        <span className={cameraStyles.frameOutline} style={{ width: display.width * frameScale, aspectRatio: display.width / display.height }}>
          {follow && (follow.deadZone.x > 0 || follow.deadZone.y > 0) && <i className={cameraStyles.deadZone} style={{
            width: `${Math.min(100, 200 * follow.deadZone.x / frame.width)}%`,
            height: `${Math.min(100, 200 * follow.deadZone.y / frame.height)}%`,
          }} />}
        </span>
      </div>
      <dl className={styles.summary}>
        <dt>Design resolution</dt><dd>{display.width} × {display.height} px</dd>
        <dt>Authored center</dt><dd>{units.format(camera?.x ?? level.width / 2)}, {units.format(camera?.y ?? level.height / 2)} wu</dd>
      </dl>
    </section>
  </div>
}
