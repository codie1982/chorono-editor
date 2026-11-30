import type { SkinPaintOptions } from '@/lib/mesh2d/skin2d'

/** Ephemeral brush preference owned by the document host, never serialized. */
export interface SkinPaintSettings {
  readonly layerId: string
  readonly boneId: string
  readonly active: boolean
  readonly mode: SkinPaintOptions['mode']
  readonly radius: number
  readonly strength: number
  readonly falloff: number
}
