// ── Particle Rendering Types ───────────────────────────────────────────────────

export type ParticleBlendMode = 'normal' | 'screen' | 'additive' | 'multiply'

export interface ParticleGlowConfig {
  enabled:   boolean
  radius:    number
  intensity: number
}

export interface ParticleBlurConfig {
  enabled: boolean
  radius:  number
}

/** Screen-space drawing limit for each graph emitter. The solver count is independent. */
export const MAX_PARTICLE_DISPLAY_LIMIT = 4096

/** Portable, optional Canvas2D drawing source for a 2D Particle Graph. */
export type ParticleAppearancePrototype =
  | { readonly kind: 'primitive' }
  | { readonly kind: 'sceneLayer'; readonly layerId: string }
  | { readonly kind: 'image'; readonly assetId: string }

/** Max draw submissions per frame. Zero explicitly hides the particle art. */
export interface ParticleDisplayLimits {
  readonly viewport: number
  readonly final: number
}

export interface ParticleRenderingConfig {
  blendMode: ParticleBlendMode
  softEdges: boolean
  glow?:     ParticleGlowConfig
  blur?:     ParticleBlurConfig
  /**
   * 'low'    → skip glow/blur; pixel-level simplifications
   * 'medium' → glow allowed, blur skipped
   * 'high'   → all effects enabled
   */
  quality:   'low' | 'medium' | 'high'
  /** The existing particle shape is used by default. Legacy analytical and 3D profiles ignore this field. */
  prototype?: ParticleAppearancePrototype
  /** The maximum is used when absent. Neither limit changes physical frames, identities, or a bake. */
  displayLimits?: ParticleDisplayLimits
}
