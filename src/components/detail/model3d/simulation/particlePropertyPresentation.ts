import type { ParticleNodeKind } from '@/lib/particles/graph'
import type { ParticleNodeParameters } from '@/lib/particles/simulation/ParticleSimulationSource'

export const particlePropertyLabels = {
  rate: 'Emission Rate (particles/s)', count: 'Particles per Burst', timeSeconds: 'Time (s)', shape: 'Emitter Shape',
  position: 'Emitter Position (m)', extent: 'Emitter Size (m)', radius: 'Emitter Radius (m)', sourceLayerId: 'Source Geometry',
  boundary: 'Emission Region', velocity: 'Initial Velocity (m/s)', velocityJitter: 'Velocity Variation (m/s)',
  acceleration: 'Acceleration (m/s²)', lifetimeSeconds: 'Lifetime (s)', radiusMeters: 'Collision Radius (m)',
  group: 'Particle Group', value: 'Value', broadcast: 'Apply to Each Particle', operation: 'Write Operation',
  drag: 'Drag Coefficient (1/s)', operator: 'Comparison', threshold: 'Threshold', component: 'Vector Component',
  fieldCombine: 'Force Combination', colliderIds: 'Collider Filter', response: 'Collision Response',
  restitution: 'Bounce (Restitution)', friction: 'Contact Friction', skinMeters: 'Contact Margin (m)',
  maxContacts: 'Maximum Contacts per Tick', eventTypes: 'Event Types', maxDepth: 'Maximum Spawn Depth',
  cooldownTicks: 'Cooldown (ticks)', curveDurationSeconds: 'Curve Duration (s)', stops: 'Curve Points',
  limit: 'Maximum Inspection Rows',
} as const satisfies Record<keyof ParticleNodeParameters, string>

/** Keep inactive options in the saved source while showing the controls for the current mode. */
export function showParticleProperty(
  kind: ParticleNodeKind, key: keyof ParticleNodeParameters, parameters: ParticleNodeParameters, targetWind: boolean,
): boolean {
  switch (key) {
    case 'extent': return parameters.shape === 'box'
    case 'radius': return parameters.shape === 'sphere'
    case 'acceleration': return kind !== 'field.wind' || !targetWind
    case 'velocity': case 'drag': return kind !== 'field.wind' || targetWind
    case 'restitution': return parameters.response !== 'slide'
    default: return true
  }
}
