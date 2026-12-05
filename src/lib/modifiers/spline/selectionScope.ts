import type { SplineEditMode } from '../../spline/selection'
import type { SplinePathData } from '../../types/spline'
import type { GeometryModifierDescriptor } from '../geometryTypes'
import type { ModifierField } from '../types'
import { splineEdgeTargetSignature, splineTopologySignature } from './identity'

export interface SplineModifierSelection {
  readonly mode?: SplineEditMode
  readonly pointIds?: readonly string[]
  readonly segmentIds?: readonly string[]
  readonly contourIds?: readonly string[]
  readonly objectIds?: readonly string[]
}

/** Map descriptor targets to the editor's actual Point, Edge and Object modes.
 * Object-level operations may target all contours of a selected Object. */
function splineTargetField(definition: GeometryModifierDescriptor, mode?: SplineEditMode): ModifierField | undefined {
  return definition.fields.find(({ kind }) => {
    switch (mode) {
      case 'point': return kind === 'points'
      case 'edge': return kind === 'segments'
      case 'object': return kind === 'objects' || kind === 'contours'
      default: return kind === 'points' || kind === 'objects' || kind === 'contours' || kind === 'segments'
    }
  })
}

/** Whether the add menu should offer this spline modifier in a component mode. */
export function modifierSupportsSplineMode(definition: GeometryModifierDescriptor, mode: SplineEditMode): boolean {
  return definition.inputs.includes('spline') && !!splineTargetField(definition, mode)
}

/** Capture explicitly selected components in one modifier stage. Legacy
 * callers without a mode keep their default/all and topology guard semantics.
 * Existing Object targets can supply all their owned contours for offsets. */
export function captureSplineModifierSelection(data: SplinePathData, definition: GeometryModifierDescriptor,
  selection: SplineModifierSelection, settings: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const field = splineTargetField(definition, selection.mode)
  if (!field) {
    if (selection.mode) throw new Error(`${definition.label} is unavailable in this Spline edit mode.`)
    return settings
  }
  if (selection.mode === 'object' && selection.objectIds?.some(id => !Object.hasOwn(data.subShapes, id)))
    throw new Error('Select existing Objects in this modifier’s input.')
  const ids = field.kind === 'points' ? selection.pointIds : field.kind === 'segments' ? selection.segmentIds
    : field.kind === 'objects' ? selection.objectIds : selection.contourIds ?? selection.objectIds?.flatMap(id => data.subShapes[id]?.contourIds ?? [])
  if (!ids?.length) {
    if (selection.mode) throw new Error(`Select ${field.label.toLowerCase()} in Spline Edit first.`)
    return settings
  }
  return applySplineModifierTargets(data, definition, settings, { [field.key]: ids }, !selection.mode)
}

/** Validate current stage IDs, retaining order and a per-edge identity guard
 * for new Edge recipes. A switched scope clears mutually exclusive targets. */
export function applySplineModifierTargets(data: SplinePathData, definition: GeometryModifierDescriptor,
  settings: Readonly<Record<string, unknown>>, patch: Readonly<Record<string, unknown>>, guardWholeTopology: boolean): Readonly<Record<string, unknown>> {
  const next = { ...settings }
  for (const field of definition.fields) {
    const key = field.key
    const records = field.kind === 'points' ? data.points : field.kind === 'segments' ? data.segments
      : field.kind === 'objects' ? data.subShapes : field.kind === 'contours' ? data.contours : undefined
    if (!records || !Object.hasOwn(patch, key)) continue
    const ids = patch[key]
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !Object.hasOwn(records, id)))
      throw new Error('Select existing elements in this modifier’s input.')
    next[key] = [...ids]
    if (field.kind === 'segments' && definition.fields.some(({ kind }) => kind === 'objects')) next.objectIds = []
    if (field.kind === 'objects' && definition.fields.some(({ kind }) => kind === 'segments')) next.segmentIds = []
    delete next.selectionTopology
    delete next.edgeTopology
    if (ids.length && field.kind === 'segments') next.edgeTopology = splineEdgeTargetSignature(data, ids)
    else if (ids.length && guardWholeTopology && !definition.sourceEditing) next.selectionTopology = splineTopologySignature(data)
  }
  return next
}
