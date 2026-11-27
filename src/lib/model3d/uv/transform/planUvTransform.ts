import type { UvCornerEdit } from '../uvCornerEdit'
import type { UvPin, UvPoint, UvWinding } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import { type UvLayoutTriangle, validateUnwrappedUv } from '../validateUvLayout'
import { expectedUvWinding, uvFaceTriangles } from '../uvWinding'
import { affineUvPoint, type UvAffineOptions, type UvAxis, type UvPivot } from './uvAffine'
import { alignUvChain, type UvAlignOptions } from './uvAlign'
import { snapUvPoints, type UvSnapOptions } from './uvSnap'
import { resolveUvTransformSelection, type UvTransformScope } from './uvTransformSelection'

export type UvTransformOperation =
  | { readonly kind: 'affine'; readonly options: UvAffineOptions }
  | { readonly kind: 'mirror'; readonly axis: UvAxis; readonly pivot: UvPivot }
  | { readonly kind: 'align'; readonly options: UvAlignOptions }
  | { readonly kind: 'snap'; readonly options: UvSnapOptions }

export interface UvTransformRequest {
  readonly topology: UvTopology
  readonly scope: UvTransformScope
  readonly pins: Readonly<Record<string, UvPin>>
  readonly resolution: UvPoint
  readonly operation: UvTransformOperation
}
export interface UvTransformResult extends UvCornerEdit {
  readonly operation: UvTransformOperation['kind']
  readonly pointCount: number
  readonly mirroredCount: number
}

/** Build a detached UV edit over selected corner fans with exact pins and
 * source UV ownership intact. Only the explicit whole-island Mirror changes
 * expected winding. Check changed triangles against the rest of the channel. */
export function planUvTransform({ topology, scope, pins, resolution, operation }: UvTransformRequest): UvTransformResult {
  if (!resolution.every(value => Number.isInteger(value) && value >= 1 && value <= 32768))
    throw new Error('Texture dimensions must be between 1 and 32768 pixels.')
  const selection = resolveUvTransformSelection(topology, scope)
  const expected = expectedUvWinding(topology)
  const winding: Record<string, UvWinding> = {}
  const mirror = operation.kind === 'mirror'
  if (mirror) {
    const islands = new Set(Array.from(selection.faces, id => topology.faceIsland.get(id)!))
    for (const island of Array.from(islands)) {
      const faces = topology.islands.get(island)!
      if (!faces.every(face => topology.faces.get(face)!.corners.every(corner => selection.byCorner.has(corner.id))))
        throw new Error('Mirror requires complete UV islands.')
      for (const id of faces) winding[id] = expected.get(id) === -1 ? 1 : -1
    }
  }
  const coordinates = selection.points.map(point => point.point)
  const affine = operation.kind === 'affine' ? affineUvPoint(coordinates, resolution, operation.options)
    : operation.kind === 'mirror' ? affineUvPoint(coordinates, resolution,
      { pivot: operation.pivot, units: 'uv', angle: 0, offset: [0, 0], scale: [1, 1] }, operation.axis) : undefined
  const moves = operation.kind === 'align' ? alignUvChain(topology, scope, selection, operation.options, resolution)
    : operation.kind === 'snap' ? snapUvPoints(topology, selection, resolution, operation.options) : undefined
  const corners: Record<string, UvPoint> = {}, points: Record<string, UvPoint> = {}
  let pointCount = 0
  for (const group of selection.points) {
    let moved = false
    for (const corner of group.corners) {
      const target = affine?.(corner.uv) ?? moves?.get(group)
      if (!target) continue
      const pin = pins[corner.id]
      let uv = target
      if (pin && pin.weight === undefined) {
        if (Math.hypot(pin.uv[0] - uv[0], pin.uv[1] - uv[1]) > 1e-10) throw new Error('The UV edit would move a hard pin.')
        uv = pin.uv
      }
      if (uv[0] !== corner.uv[0] || uv[1] !== corner.uv[1]) {
        corners[corner.id] = uv
        points[corner.pointId] = uv
        moved = true
      }
    }
    if (moved) pointCount++
  }
  if (!pointCount) throw new Error(operation.kind === 'snap' ? 'No selected UV can snap within the chosen reach.' : 'The UV edit would make no change.')

  const edited: UvLayoutTriangle[] = [], fixed: UvLayoutTriangle[] = []
  for (const face of Array.from(topology.faces.values())) {
    if (Object.hasOwn(winding, face.id) || face.corners.some(corner => Object.hasOwn(corners, corner.id)))
      edited.push(...uvFaceTriangles(face, corner => corners[corner.id] ?? corner.uv, winding[face.id] ?? expected.get(face.id)))
    else fixed.push(...uvFaceTriangles(face))
  }
  validateUnwrappedUv(edited, fixed)
  return { operation: operation.kind, corners, points, pointCount, winding: mirror ? winding : undefined,
    mirroredCount: Object.values(winding).filter(sign => sign === -1).length }
}
