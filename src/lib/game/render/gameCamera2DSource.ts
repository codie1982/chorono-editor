import type { Level, SceneEntity } from '../types'

/** The 2D follow profile binds to the resolved Player Motion role. A Player
 * inherited from a reusable definition is eligible once its components resolve. */
export function isGameCameraFollowTarget(actor: Pick<SceneEntity, 'components'>): boolean {
  return actor.components.some(component => component.type === 'player2d')
}

/** Describe broken authoring links that must be repaired before Play/Build.
 * Camera Zones are XY world rectangles inside the owning level. Supplying
 * resolved actors keeps definition-inherited targets valid in the Inspector. */
export function describeGameCameraFollowIssue(level: Level, actors = level.entities): string | undefined {
  const camera = level.camera2d
  if (!camera?.follow) return
  const follow = camera.follow
  const label = `Camera2D ${camera.name} (${camera.id})`
  const target = actors.find(actor => actor.id === follow.targetId)
  if (!target || !isGameCameraFollowTarget(target)) {
    return `${label} · Follow Target (${follow.targetId}): choose a Player Actor in this level.`
  }
  const bounds = follow.bounds
  if (bounds.kind === 'custom' && (bounds.x < 0 || bounds.y < 0
    || bounds.x + bounds.width > level.width || bounds.y + bounds.height > level.height)) {
    return `${label} · Camera Zone must be contained in the level bounds.`
  }
}
