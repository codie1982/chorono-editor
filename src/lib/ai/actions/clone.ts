// ── Clone & Array Actions (BL-59 AI surface) ──────────────────────────────────
// Wraps makeCloneCmd / makeArrayCmd. The AI picks a source layer and either
// duplicates it (copy / live instance) or lays out N copies in a
// linear / grid / radial / path pattern.

import { errorCmd } from './_shared'
import type { FlatArrayParams } from '@/lib/array/buildArraySettings'
import type { CloneMode } from '@/lib/clone/CloneTypes'
import { makeCloneCmd } from '@/lib/editor/commands-clone'
import { arrayPlacedLayers, clonePlacedLayers, mirrorPlacedLayers, type MirrorOrigin, type PlacementTiming } from '@/lib/editor/placement/placementCommands'
import type { ActionRegistry } from '../ActionRegistry'

const CLONE_MODE_ENUM: CloneMode[] = ['copy', 'instance']
const ARRAY_PATTERN_ENUM = ['linear', 'grid', 'radial', 'path']

interface CloneLayerParams {
  layerId: string
  count?: number
  offsetX?: number
  offsetY?: number
  mode?: CloneMode
}

interface ArrayLayerParams extends FlatArrayParams, PlacementTiming {
  layerId?: string
  layerIds?: string[]
}

const layerIds = { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Source layer IDs. Nested selections collapse to their root.' }
const duplicateAnimation = { type: 'boolean', description: 'Copy animation tracks, default true.' }
const timing = {
  timeMs: { type: 'number', minimum: 0, description: 'Composition time in ms for placement, default 0.' },
  timelineIds: { type: 'array', items: { type: 'string' }, description: 'Timeline scope for copied animation tracks.' },
  duplicateAnimation,
}

/** Register the legacy single-copy action and shared editor placement actions. */
export function registerCloneActions(reg: ActionRegistry): void {
  // ── clone_layer ─────────────────────────────────────────────────────────────
  reg.register<CloneLayerParams>({
    id: 'clone.layer',
    toolName: 'clone_layer',
    description:
      'Duplicate a layer. mode="copy" makes independent copies; mode="instance" makes ' +
      'live instances that mirror the source visual (editing the source updates them). ' +
      'count = number of NEW copies, each offset by (offsetX, offsetY) from the last.',
    parameters: {
      type: 'object',
      required: ['layerId'],
      properties: {
        layerId: { type: 'string', description: 'Source layer id to clone' },
        count:   { type: 'number', description: 'Number of new copies (default 1)' },
        offsetX: { type: 'number', description: 'Per-copy x offset in px (default 20)' },
        offsetY: { type: 'number', description: 'Per-copy y offset in px (default 20)' },
        mode:    { type: 'string', enum: CLONE_MODE_ENUM, description: 'copy or instance (default copy)' },
      },
    },
    toCommand: (p, scene) => {
      if (!p.layerId) return errorCmd('clone_layer missing layerId')
      const source = scene.layers.find((l) => l.id === p.layerId)
      if (!source) return errorCmd(`layer "${p.layerId}" not found`)
      return makeCloneCmd({
        source,
        count: p.count ?? 1,
        ...(p.offsetX != null ? { offsetX: p.offsetX } : {}),
        ...(p.offsetY != null ? { offsetY: p.offsetY } : {}),
        ...(p.mode ? { mode: p.mode } : {}),
        timeline: scene.timelines[0] ?? null,
        allLayers: scene.layers,
      })
    },
  })

  // ── array_layer ─────────────────────────────────────────────────────────────
  reg.register<ArrayLayerParams>({
    id: 'clone.array',
    toolName: 'array_layer',
    description:
      'Lay out copies of a layer in a pattern: "linear" (row/column via moveX/moveY), ' +
      '"grid" (columns×rows), "radial" (count around a circle: radius + angles), or "path" ' +
      '(distribute along a path layer). Linear/radial count includes the source. Path count gives new copies. cloneMode copy|instance.',
    parameters: {
      type: 'object',
      required: ['pattern'],
      properties: {
        layerId:   { type: 'string', description: 'Single source layer ID. Supply either layerId or layerIds.' },
        layerIds, ...timing,
        space: { description: 'Axes used for placement deltas. Default world.', enum: ['world', 'parent', 'local'] },
        transformMode: { description: 'Interpret transforms as steps per occurrence or a total span.', enum: ['incremental', 'total'] },
        sourcePolicy: { description: 'Whether the original is counted as the first placement.', enum: ['include-source', 'clone-source-too'] },
        timeOffsetMs: { type: 'number', description: 'Per-occurrence offset for copied keys and clip ranges in ms.' },
        pattern:   { type: 'string', enum: ARRAY_PATTERN_ENUM, description: 'Array layout' },
        cloneMode: { type: 'string', enum: CLONE_MODE_ENUM, description: 'copy or instance' },
        count:     { type: 'number', description: 'Total including source (linear/radial), or new copies (path)' },
        moveX:     { type: 'number', description: 'Linear: x step per copy' },
        moveY:     { type: 'number', description: 'Linear: y step per copy' },
        rotationDeg: { type: 'number', description: 'Linear: rotation step per copy (deg)' },
        scaleX:    { type: 'number', description: 'Linear: scaleX step (multiplicative)' },
        scaleY:    { type: 'number', description: 'Linear: scaleY step' },
        columns:   { type: 'number', description: 'Grid: column count' },
        rows:      { type: 'number', description: 'Grid: row count' },
        columnMoveX: { type: 'number', description: 'Grid: x step between columns' },
        columnMoveY: { type: 'number', description: 'Grid: y step between columns' },
        rowMoveX:  { type: 'number', description: 'Grid: x step between rows' },
        rowMoveY:  { type: 'number', description: 'Grid: y step between rows' },
        centerX:   { type: 'number', description: 'Radial: center x' },
        centerY:   { type: 'number', description: 'Radial: center y' },
        radius:    { type: 'number', description: 'Radial: ring radius' },
        startAngleDeg: { type: 'number', description: 'Radial: start angle (deg)' },
        totalAngleDeg: { type: 'number', description: 'Radial: total arc span (deg)' },
        closed:    { type: 'boolean', description: 'Radial: distribute evenly around full circle' },
        orientToAngle: { type: 'boolean', description: 'Radial: rotate each to face outward' },
        pathLayerId: { type: 'string', description: 'Path: id of the path layer to follow' },
        startOffset: { type: 'number', description: 'Path: skip arc-length at start' },
        endOffset:   { type: 'number', description: 'Path: skip arc-length at end' },
        orientation: { enum: ['fixed', 'tangent', 'normal'], description: 'Path heading. Takes precedence over alignToTangent.' },
        normalOffset: { type: 'number', description: 'Path offset in pixels, perpendicular to the tangent.' },
        rotationOffsetDeg: { type: 'number', description: 'Additional Path or Radial rotation in degrees.' },
        stagger: { description: 'Offset odd or even Grid rows in layout pixels.', type: 'object', properties: { enabled: { type: 'boolean', description: 'Enable the grid stagger.' }, mode: { enum: ['odd-rows', 'even-rows'], description: 'Which rows receive the extra offset.' },
          offset: { type: 'object', description: 'X and Y shift for the selected rows, in layout pixels.', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] } },
          required: ['enabled', 'mode', 'offset'] },
        alignToTangent: { type: 'boolean', description: 'Path: rotate to path tangent' },
        reverse:   { type: 'boolean', description: 'Path: distribute in reverse' },
      },
    },
    toCommand: (p, scene) => {
      if (!!p.layerId === (p.layerIds !== undefined)) return errorCmd('Use exactly one of layerId and layerIds.')
      return arrayPlacedLayers(scene, p.layerIds ?? [p.layerId!], p, {
        timeMs: p.timeMs, duplicateAnimation: p.duplicateAnimation, legacySingle: !p.layerIds && p.timelineIds === undefined, timelineIds: p.timelineIds ?? (p.layerIds ? undefined : scene.timelines.slice(0, 1).map(item => item.id)),
      })
    },
  })
  reg.register<Omit<CloneLayerParams, 'layerId'> & { layerIds: string[]; timelineIds?: string[]; duplicateAnimation?: boolean }>({
    id: 'clone.forest', toolName: 'clone_layers',
    description: 'Copy or instance an editable selection and its descendants. Offsets are parent-local pixels. Copies tracks from all timelines by default.',
    parameters: { type: 'object', required: ['layerIds'], properties: { layerIds, timelineIds: timing.timelineIds,
      duplicateAnimation, count: { type: 'integer', minimum: 1, description: 'Number of new occurrences. Default 1.' },
      offsetX: { type: 'number', description: 'X step in parent-local pixels. Default 20.' }, offsetY: { type: 'number', description: 'Y step in parent-local pixels. Default 20.' },
      mode: { type: 'string', enum: CLONE_MODE_ENUM, description: 'Independent copy or linked instance. Default copy.' } } },
    toCommand: ({ layerIds: sourceIds, ...options }, scene) => clonePlacedLayers(scene, { sourceIds, ...options }),
  })
  reg.register<PlacementTiming & { layerIds: string[]; axes: MirrorOrigin[] }>({
    id: 'clone.mirror', toolName: 'mirror_layers',
    description: 'Make one editable reflected copy of the selected layers for each origin. Axis x reflects the x coordinate across a vertical line, axis y across a horizontal line. Origins are in composition pixels.',
    parameters: { type: 'object', required: ['layerIds', 'axes'], properties: { layerIds, ...timing,
      axes: { description: 'One reflection line per new occurrence. Each origin is in composition pixels.', type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', additionalProperties: false, properties: {
        x: { type: 'number' }, y: { type: 'number' }, axis: { type: 'string', enum: ['x', 'y'], description: 'Coordinate to reflect around the origin.' },
      }, required: ['x', 'y', 'axis'] } } } },
    toCommand: ({ layerIds: sourceIds, axes, ...options }, scene) => mirrorPlacedLayers(scene, sourceIds, axes, options),
  })
}
