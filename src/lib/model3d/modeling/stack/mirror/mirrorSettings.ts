import type { MeshSnapshot } from '../../poly/meshSnapshot'
import { topologyFingerprint } from '../contracts'

export type MirrorAxis = 'x' | 'y' | 'z'
export const mirrorAxes = ['x', 'y', 'z'] as const
/** Authored Mirror limits in object-local metres. */
export const mirrorFieldLimits = {
  offset: { min: -1e5, max: 1e5 },
  mergeThreshold: { min: 0, max: 1 },
} as const

export interface MirrorClipping {
  readonly inputFingerprint: string
  readonly vertices: Readonly<Partial<Record<MirrorAxis, readonly string[]>>>
}
export interface MirrorSettings extends Readonly<Record<string, unknown>> {
  readonly offset: number
  readonly axes?: readonly MirrorAxis[]
  readonly offsetY?: number
  readonly offsetZ?: number
  readonly bisect?: boolean
  readonly flipAxes?: readonly MirrorAxis[]
  readonly merge?: boolean
  readonly mergeThreshold?: number
  readonly clipping?: MirrorClipping | null
}

/** Legacy offset-only records retain the local-X, separate-copy profile.
 * Advanced lengths are object-local metres. Clipping captures explicit input
 * boundary IDs; moving a captured vertex later keeps it on that plane. */
export function assertMirrorSettings(value: Readonly<Record<string, unknown>>): asserts value is MirrorSettings {
  const keys = ['offset', 'axes', 'offsetY', 'offsetZ', 'bisect', 'flipAxes', 'merge', 'mergeThreshold', 'clipping']
  const axes = (v: unknown) => Array.isArray(v) && v.length <= 3 && new Set(v).size === v.length && v.every(a => mirrorAxes.includes(a))
  if (Object.keys(value).some(key => !keys.includes(key)) || typeof value.offset !== 'number' || !Number.isFinite(value.offset) || Math.abs(value.offset) > mirrorFieldLimits.offset.max
    || ['offsetY', 'offsetZ'].some(key => value[key] !== undefined && (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || Math.abs(value[key] as number) > mirrorFieldLimits.offset.max))
    || value.axes !== undefined && (!axes(value.axes) || !(value.axes as unknown[]).length)
    || value.flipAxes !== undefined && !axes(value.flipAxes)
    || ['bisect', 'merge'].some(key => value[key] !== undefined && typeof value[key] !== 'boolean')
    || value.mergeThreshold !== undefined && (typeof value.mergeThreshold !== 'number' || !Number.isFinite(value.mergeThreshold) || value.mergeThreshold < mirrorFieldLimits.mergeThreshold.min || value.mergeThreshold > mirrorFieldLimits.mergeThreshold.max)
  ) throw new Error('Mirror requires finite local plane offsets, one to three unique axes and a merge threshold within 0–1 m.')
  const clip = value.clipping as MirrorClipping | null | undefined
  if (clip != null && (!clip || typeof clip !== 'object' || Array.isArray(clip) || Object.keys(clip).sort().join(',') !== 'inputFingerprint,vertices'
    || typeof clip.inputFingerprint !== 'string' || clip.inputFingerprint.length > 2_000_000 || !clip.vertices || typeof clip.vertices !== 'object' || Array.isArray(clip.vertices)
    || Object.entries(clip.vertices).some(([axis, ids]) => !mirrorAxes.includes(axis as MirrorAxis) || !Array.isArray(ids) || ids.length > 8192
      || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !id.length || id.length > 160)))) throw new Error('Invalid captured Mirror clipping seam.')
}

/** Resolve one axis plane without changing the historical X offset field. */
export function mirrorOffset(settings: MirrorSettings, axis: MirrorAxis): number { return axis === 'x' ? settings.offset : axis === 'y' ? settings.offsetY ?? 0 : settings.offsetZ ?? 0 }

/** Capture only input boundary vertices near enabled planes, deterministically
 * by ID. This is a source command payload, not a runtime proximity weld. */
export function captureMirrorClipping(mesh: MeshSnapshot, settings: MirrorSettings): MirrorClipping {
  const boundary = new Set(mesh.edges.filter(edge => edge.halfEdgeIds.length === 1).flatMap(edge => [...edge.vertices]))
  return { inputFingerprint: topologyFingerprint(mesh), vertices: Object.fromEntries((settings.axes ?? ['x']).map(axis => [axis,
    mesh.vertices.filter(v => boundary.has(v.id) && Math.abs(v.position[axis] - mirrorOffset(settings, axis)) <= (settings.mergeThreshold ?? 1e-5)).map(v => v.id).sort()])) }
}
