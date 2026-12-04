import type { HelperKind, PhysicsHelperKind, PhysicsHelperSettings, ViewportHelper } from './ViewportMeasurement'

/** The same bounded acceleration domain as the 2D particle field inputs. */
export const MAX_HELPER_ACCELERATION = 1_000_000

/** Separate the simulation contract from measurement and snapping behavior. */
export function isPhysicsHelperKind(kind: HelperKind): kind is PhysicsHelperKind {
  return kind === 'ground' || kind === 'collider' || kind === 'gravity' || kind === 'wind'
}

/** Gravity and acceleration Wind use the same explicit physical units. */
export function isAccelerationHelperKind(kind: HelperKind): kind is 'gravity' | 'wind' {
  return kind === 'gravity' || kind === 'wind'
}

/** Default acceleration for a newly placed helper. Existing physical fields
 * remain independent until explicitly bound to that helper. */
export function defaultPhysicsHelperSettings(kind: HelperKind): PhysicsHelperSettings | undefined {
  if (kind === 'gravity') return { magnitude: 9.81 }
  if (kind === 'wind') return { magnitude: 1 }
  return undefined
}

/** Validate a physics record without resolving external references. Deleting
 * an attached layer is allowed and diagnosed by the simulation source owner. */
export function assertPhysicsHelper(helper: ViewportHelper, maxRadiusPx: number): void {
  const settings = helper.physics
  if (settings !== undefined && (!settings || typeof settings !== 'object' || Array.isArray(settings) ||
      Object.keys(settings).some(key => !['layerId', 'magnitude', 'radiusPx'].includes(key))))
    throw new Error('Invalid physics helper settings.')
  if (!isPhysicsHelperKind(helper.kind)) {
    if (settings !== undefined) throw new Error('Physics settings require a physics helper.')
    return
  }
  const [a, b] = helper.points
  const dx = b.x - a.x, dy = b.y - a.y
  if (isAccelerationHelperKind(helper.kind)) {
    if (!settings || settings.layerId !== undefined || typeof settings.magnitude !== 'number' ||
        !Number.isFinite(settings.magnitude) || settings.magnitude < 0 || settings.magnitude > MAX_HELPER_ACCELERATION ||
        settings.radiusPx !== undefined && (!Number.isFinite(settings.radiusPx) || settings.radiusPx <= 0 || settings.radiusPx > maxRadiusPx))
      throw new Error('Choose a finite acceleration and an optional positive radius.')
    if (Math.hypot(dx, dy) <= 1e-8) throw new Error('Place a second point to set the acceleration direction.')
    return
  }
  if (settings?.magnitude !== undefined || settings?.radiusPx !== undefined || settings?.layerId !== undefined &&
      (helper.kind !== 'collider' || typeof settings.layerId !== 'string' || !settings.layerId.length || settings.layerId.length > 256))
    throw new Error('Only a Collider can reference a layer.')
  if (Math.abs(dx) <= 1e-8 || Math.abs(dy) <= 1e-8) throw new Error('Draw a box with nonzero width and height.')
}
