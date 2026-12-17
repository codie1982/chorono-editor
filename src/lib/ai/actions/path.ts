// ── Path & Motion Actions (BL-66 / BL-67 AI surface) ──────────────────────────
// add_path builds a bezier path layer from points; assign_motion_path makes a
// layer follow a path (followPath) and optionally animates progress 0→1;
// trim_path reveals part of a stroke.

import { isFollowPathSource } from '../../path/followPathSource'
import { errorCmd } from './_shared'
import type { Layer } from '@/lib/types'
import { pathFromPoints } from '@/lib/types/path'
import { newBezierPathLayer, newMotionPathLayer } from '@/lib/defaults'
import { makeAddLayerCmd, makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { makeAssignMotionPathCmd, type AssignMotionPathOptions } from '@/lib/editor/commands-motion-path'
import type { ActionRegistry } from '../ActionRegistry'

const PATH_ROLE_ENUM = ['visual', 'motion']

interface AddPathParams {
  id: string
  name?: string
  points: number[][]
  closed?: boolean
  role?: 'visual' | 'motion'
  x?: number; y?: number
  strokeColor?: string
  strokeWidth?: number
}

interface AssignMotionPathParams extends AssignMotionPathOptions {
  layerId: string
  pathLayerId: string
}

interface TrimPathParams {
  layerId: string
  start?: number
  end?: number
  offset?: number
}

export function registerPathActions(reg: ActionRegistry): void {
  // ── add_path ──────────────────────────────────────────────────────────────
  reg.register<AddPathParams>({
    id: 'path.add',
    toolName: 'add_path',
    description:
      'Create a bezier path layer from an array of [x,y] points. role="visual" draws a ' +
      'stroke; role="motion" is an invisible guide for assign_motion_path. Points are in ' +
      'layer-local px; set x/y to position the path.',
    parameters: {
      type: 'object',
      required: ['id', 'points'],
      properties: {
        id:    { type: 'string', description: 'Unique layer id' },
        name:  { type: 'string', description: 'Display name' },
        points: {
          type: 'array',
          description: 'Array of [x,y] pairs, e.g. [[0,0],[100,50],[200,0]]',
          minItems: 2, items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } },
        },
        closed:      { type: 'boolean', description: 'Close the path into a loop (default false)' },
        role:        { type: 'string', enum: PATH_ROLE_ENUM, description: 'visual or motion (default visual)' },
        x:           { type: 'number', description: 'Layer x position' },
        y:           { type: 'number', description: 'Layer y position' },
        strokeColor: { type: 'string', description: 'Stroke hex color' },
        strokeWidth: { type: 'number', description: 'Stroke width in px' },
      },
    },
    toCommand: (p, scene) => {
      if (!p.id) return errorCmd('add_path missing id')
      if (!Array.isArray(p.points) || p.points.length < 2) {
        return errorCmd('add_path needs at least 2 points')
      }
      if (scene.layers.some((l) => l.id === p.id)) {
        return errorCmd(`layer id "${p.id}" already exists`)
      }
      if (p.points.some(point => !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)))
        return errorCmd('Each path point must be a finite [x,y] pair.')
      const pts = p.points.map(([x, y]) => [x, y] as [number, number])
      const base = p.role === 'motion' ? newMotionPathLayer() : newBezierPathLayer()
      const layer: Layer = {
        ...base,
        id: p.id,
        name: p.name ?? p.id,
        transform: { ...base.transform, x: p.x ?? base.transform.x, y: p.y ?? base.transform.y },
        path: pathFromPoints(pts, p.closed ?? false),
        ...(p.strokeColor || p.strokeWidth != null
          ? { style: { ...base.style, stroke: {
              color: p.strokeColor ?? base.style?.stroke?.color ?? '#60A5FA',
              width: p.strokeWidth ?? base.style?.stroke?.width ?? 3,
              ...base.style?.stroke,
              ...(p.strokeColor ? { color: p.strokeColor } : {}),
              ...(p.strokeWidth != null ? { width: p.strokeWidth } : {}),
            } } }
          : {}),
      }
      if (p.role === 'motion' && !isFollowPathSource(layer)) return errorCmd('A motion guide must have nonzero length.')
      return makeAddLayerCmd(layer)
    },
  })

  // ── assign_motion_path ──────────────────────────────────────────────────────
  reg.register<AssignMotionPathParams>({
    id: 'path.assignMotion',
    toolName: 'assign_motion_path',
    description:
      'Follow an existing Path, Spline or Path Stroke. New or changed guides align the follower pivot. Offsets move only the follower. ' +
      'Rebinding preserves omitted settings and existing progress keys. ' +
      'Use seedIfEmpty on an existing timeline to author progress over the layer range.',
    parameters: {
      type: 'object',
      required: ['layerId', 'pathLayerId'],
      properties: {
        layerId:     { type: 'string', description: 'Layer that should follow the path' },
        pathLayerId: { type: 'string', description: 'ID of an existing Path, Spline or Path Stroke with at least one segment.' },
        orientToPath: { type: 'boolean', description: 'Rotate with the path. False also clears normal alignment.' },
        orientToNormal: { type: 'boolean', description: 'Face the path normal (tangent minus 90 degrees) instead of the tangent. Enables alignment unless orientToPath is explicitly false.' },
        rotationOffset:      { type: 'number', description: 'Extra rotation after tangent or normal alignment (degrees).' },
        perpendicularOffset: { type: 'number', description: 'Offset perpendicular to path (px)' },
        offsetX: { type: 'number', description: 'Follower displacement in composition pixels, positive right. Defaults to 0 on first binding.' },
        offsetY: { type: 'number', description: 'Follower displacement in composition pixels, positive down. Defaults to 0 on first binding.' },
        progress: { type: 'number', minimum: 0, maximum: 1, description: 'Optional static progress. Omission preserves current value.' },
        seedIfEmpty: { type: 'boolean', description: 'Seed an empty progress track over the layer range on an existing timeline.' },
        animateMs: { type: 'number', minimum: 0, description: 'Seed an empty progress track from 0 over this duration. Supersedes the layer range.' },
        timelineId: { type: 'string', description: 'Explicit timeline for the progress keys. Defaults to the first scene timeline.' },
      },
    },
    toCommand: ({ layerId, pathLayerId, ...options }, scene) => makeAssignMotionPathCmd(scene, layerId, pathLayerId, options),
  })

  // ── trim_path ─────────────────────────────────────────────────────────────
  reg.register<TrimPathParams>({
    id: 'path.trim',
    toolName: 'trim_path',
    description:
      'Reveal only part of a layer\'s stroke (line-draw / progress effect). start/end/offset ' +
      'are 0–1. Animate the reveal by keyframing layers.<id>.style.stroke.trim.end.',
    parameters: {
      type: 'object',
      required: ['layerId'],
      properties: {
        layerId: { type: 'string', description: 'Layer with a stroke to trim' },
        start:   { type: 'number', description: 'Visible segment start 0–1 (default 0)' },
        end:     { type: 'number', description: 'Visible segment end 0–1 (default 1)' },
        offset:  { type: 'number', description: 'Shift the trim window 0–1 (default 0)' },
      },
    },
    toCommand: (p, scene) => {
      if (!p.layerId) return errorCmd('trim_path missing layerId')
      const target = scene.layers.find((l) => l.id === p.layerId)
      if (!target) return errorCmd(`layer "${p.layerId}" not found`)
      if (!target.style?.stroke) return errorCmd(`layer "${p.layerId}" has no stroke to trim`)
      const style = {
        ...target.style,
        stroke: {
          ...target.style.stroke,
          trim: { start: p.start ?? 0, end: p.end ?? 1, offset: p.offset ?? 0 },
        },
      }
      return makeUpdateLayerCmd(p.layerId, { style }, target)
    },
  })
}

