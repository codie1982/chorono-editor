/** Inclusive composition pixel limits for new local layer depth edits. */
export interface Depth25DLayerZRange { readonly min: number; readonly max: number }
/** Portable opt-in planar perspective. The optional authoring range leaves
 * previously authored depths and playback unchanged. No 3D camera is used. */
export interface Depth25DSettings {
  readonly schemaVersion: 1 | 2
  readonly enabled: boolean
  readonly cameraId: string
  readonly layerZRange?: Depth25DLayerZRange
}
/** Local card Z in composition pixels and optional X/Y Euler tilt in degrees.
 * V1 depths add. V2 composes through the full parent spatial transform. */
export interface Depth25DLayer { readonly z: number; readonly tiltXDeg?: number; readonly tiltYDeg?: number }
/** Independent empty group camera. depth25d.z is absolute optical Z. V1 fixes
 * the principal point/orientation; additive v2 pose fields default to zero. */
export interface Depth25DCamera {
  readonly schemaVersion: 1 | 2; readonly focalLength: number; readonly near: number
  /** Optical offsets from composition center. Legacy group TRS stays non-optical. */
  readonly positionX?: number; readonly positionY?: number
  readonly rotationXDeg?: number; readonly rotationYDeg?: number; readonly rotationZDeg?: number
}
