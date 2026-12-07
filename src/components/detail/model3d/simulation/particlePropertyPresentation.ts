import type { ParticleNodeKind } from '@/lib/particles/graph'
import type { ParticleNodeParameters } from '@/lib/particles/simulation/ParticleSimulationSource'

export const particlePropertyLabels = {
  rate: 'Emission Rate (particles/s)', count: 'Particles per Burst', timeSeconds: 'Time (s)', shape: 'Emitter Shape',
  position: 'Emitter Position (m)', extent: 'Emitter Size (m)', radius: 'Emitter Radius (m)', sourceLayerId: 'Source Geometry',
  boundary: 'Emission Region', followSurface: 'Follow Surface', pointHelperId: 'Point Helper',
  recordingLayerId: 'Recorded Emitter', recordingParticleId: 'Recorded Particle ID', recordingEventId: 'Recorded Event ID',
  gridColumns: 'Grid Columns', gridRows: 'Grid Rows', gridSpacingX: 'Grid Spacing X (m)', gridSpacingY: 'Grid Spacing Y (m)',
  targetLayerId: 'IK Target', distanceMeters: 'Distance Range (m)',
  minVisualScale: 'Minimum Visual Scale', maxVisualScale: 'Maximum Visual Scale',
  velocity: 'Initial Velocity (m/s)', velocityJitter: 'Velocity Variation (m/s)',
  acceleration: 'Acceleration (m/s²)', helperId: 'Acceleration Source', lifetimeSeconds: 'Lifetime (s)', radiusMeters: 'Collision Radius (m)',
  lifetimeMinSeconds: 'Lifetime Min (s)', lifetimeMaxSeconds: 'Lifetime Max (s)',
  group: 'Particle Group', value: 'Value', broadcast: 'Apply to Each Particle', operation: 'Write Operation',
  drag: 'Drag Coefficient (1/s)', operator: 'Comparison', threshold: 'Threshold', component: 'Vector Component',
  fieldCombine: 'Force Combination', colliderIds: 'Collider Filter', response: 'Collision Response',
  restitution: 'Bounce (Restitution)', friction: 'Contact Friction', skinMeters: 'Contact Margin (m)',
  maxContacts: 'Maximum Contacts per Tick', eventTypes: 'Event Types', maxDepth: 'Maximum Spawn Depth',
  cooldownTicks: 'Cooldown (ticks)', curveDurationSeconds: 'Curve Duration (s)', stops: 'Curve Points',
  limit: 'Maximum Inspection Rows',
} as const satisfies Record<keyof ParticleNodeParameters, string>

/** Show parameters supported by the active 3D source or field mode. */
export function showParticleProperty(
  kind: ParticleNodeKind, key: keyof ParticleNodeParameters, parameters: ParticleNodeParameters, targetWind: boolean,
): boolean {
  switch (key) {
    case 'helperId':
    case 'lifetimeMinSeconds':
    case 'lifetimeMaxSeconds':
    case 'pointHelperId':
    case 'followSurface':
    case 'recordingLayerId':
    case 'recordingParticleId':
    case 'recordingEventId':
    case 'gridColumns':
    case 'gridRows':
    case 'gridSpacingX':
    case 'gridSpacingY':
    case 'targetLayerId':
    case 'distanceMeters':
    case 'minVisualScale':
    case 'maxVisualScale': return false
    case 'extent': return parameters.shape === 'box'
    case 'radius': return parameters.shape === 'sphere'
    case 'acceleration': return kind !== 'field.wind' || !targetWind
    case 'velocity': case 'drag': return kind !== 'field.wind' || targetWind
    case 'restitution': return parameters.response !== 'slide'
    default: return true
  }
}
