// ── Runtime export types ─────────────────────────────────────────────────────
//
// Minimal JSON format consumed by the standalone runtime (Android/iOS/Web
// players). Stripped of editor-only fields (locked, hidden, colorLabel, etc.)
// and with paths compressed to short strings.

import type { ChronoScene } from './core'
import type { AssetType } from './media'

/** Complete interactive scene graph after editor-only/source-only fields are
 * removed. The remaining shape is directly consumable by ChronoPlayer. */
export type RuntimeAnimation = Omit<
  ChronoScene,
  'assetCollections' | 'editorGuides' | 'authoring' | 'physics'
>

export interface RuntimePackage {
  version:   '1.0'
  runtime:   RuntimeAnimation
  warnings:  RuntimeWarning[]
  /** Emitted by application exports. Older package consumers can ignore it. */
  dependencies?: {
    audio: 'none' | 'separate'
    assets: { id: string; type: AssetType; storage: 'embedded' | 'external' }[]
  }
}

export type RuntimeWarningCode =
  | 'UNSUPPORTED_PARTICLE_SIMULATION'
  | 'UNSUPPORTED_LIQUID_PLAYBACK'
  | 'UNSUPPORTED_GAS_PLAYBACK'
  | 'INVALID_VERTEX_DEPTH'
  | 'REQUIRES_VERTEX_DEPTH'
  | 'INVALID_STRAND'
  | 'REQUIRES_STRAND'
  | 'INVALID_SURFACE_INK'
  | 'REQUIRES_SURFACE_INK'
  | 'REQUIRES_FOOT_CONTACT'
  | 'INVALID_FOOT_CONTACT'
  | 'REQUIRES_DEPTH25D'
  | 'INVALID_DEPTH25D'
  | 'REQUIRES_MESH_SKIN'
  | 'INVALID_MESH_SKIN'
  | 'UNSUPPORTED_3D'
  | 'REQUIRES_LIVE_EXPRESSIONS'
  | 'REQUIRES_TYPED_WIRES'
  | 'INVALID_EXPRESSION'
  | 'UNSUPPORTED_EFFECT'
  | 'MISSING_ASSET'
  | 'AUDIO_SEPARATE_OUTPUT'
  | 'MISSING_LAYER'
  | 'INVALID_PATH'
  | 'EMPTY_SCENE'
  | 'EXCESSIVE_LAYERS'
  | 'CYCLIC_REFERENCE'

export interface RuntimeWarning {
  code:    RuntimeWarningCode
  message: string
  layerId?: string
}

export type RuntimeErrorCode = RuntimeWarningCode | 'INVALID_COMPOSITION' | 'INVALID_PAINT'

export interface RuntimeError {
  code:    RuntimeErrorCode
  message: string
  layerId?: string
}

export interface RuntimeValidationResult {
  errors:   RuntimeError[]
  warnings: RuntimeWarning[]
}
