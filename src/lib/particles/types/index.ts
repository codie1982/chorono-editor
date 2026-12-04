// ── Particle Types barrel ─────────────────────────────────────────────────────

export type {
  RangeNumber, RangeOrFixed,
  EmitterMode, EmitterShape, EmitterArea,
  ParticleEmitterConfig,
  ParticleShape, ParticleColorMode,
  ParticleStrokeConfig, ParticleVisualConfig,
  ParticleRandomConfig,
  ParticleEmitterData,
} from './ParticleEmitterTypes'

export type {
  LifeGradientStop,
  ParticleLifeGradient,
  MotionModifierType, MotionModifierConfig,
  ParticleAnimationConfig,
  ParticleBurstMarker,
} from './ParticleAnimationTypes'

export type {
  ParticleBlendMode,
  ParticleGlowConfig, ParticleBlurConfig,
  ParticleRenderingConfig, ParticleAppearancePrototype, ParticleDisplayLimits,
} from './ParticleRenderingTypes'
export { MAX_PARTICLE_DISPLAY_LIMIT } from './ParticleRenderingTypes'

export type {
  ParticleChannels,
  ParticleFlowGraphStub,
} from './ParticleChannelTypes'
