import { describe, expect, it } from 'vitest'
import { emptyScene, newBezierPathLayer, newCircleLayer, newPathStrokeLayer, newTimeline } from '../defaults'
import { makeAssignMotionPathCmd } from '../editor/commands-motion-path'
import { exportSVG } from '../export/vector/SVGExporter'
import { resolveLayerWorldMatrix } from '../geometry/resolveLayerWorldMatrix'
import { followPathGeometry, isFollowPathSource } from '../path/followPathSource'
import { PathSampler } from '../path/PathSampler'
import type { ChronoScene, Layer } from '../types'
import { LayerDrawVisibility } from './visibility/LayerDrawVisibility'
import { resolveDisplayTransform } from './resolveDisplayTransform'

/** Map the center of a real 60px circle through the evaluated hierarchy. */
function pivot(layer: Layer, scene: ChronoScene, timeMs = 0) {
  return resolveLayerWorldMatrix(layer, scene, timeMs).applyToPoint({ x: 30, y: 30 })
}

describe('Follow Path editor and output contract', () => {
  it('keeps the same source and follower, aligns the pivot and round trips authored progress', () => {
    const guide = newBezierPathLayer(), ball = newCircleLayer()
    guide.path = { closed: false, anchors: [{ x: 100, y: 80 }, { x: 300, y: 80 }] }
    guide.pathRole = 'motion'
    const scene = { ...emptyScene(), layers: [guide, ball], timelines: [newTimeline()] }
    const snapshot = JSON.stringify(scene)
    const cmd = makeAssignMotionPathCmd(scene, ball.id, guide.id, { seedIfEmpty: true })
    const linked = cmd.execute(scene)
    expect(JSON.stringify(scene)).toBe(snapshot)
    expect(linked.layers).toHaveLength(2)
    expect(linked.layers[0]).toEqual(guide)
    const saved: ChronoScene = JSON.parse(JSON.stringify(linked))
    for (const t of [0, 500, 1000]) {
      const point = pivot(saved.layers[1], saved, t)
      expect(point.x).toBeCloseTo(100 + t / 5)
      expect(point.y).toBeCloseTo(80)
    }
    expect(exportSVG(saved, { timeMs: 500 }).svg).toContain('translate(200 80)')
    expect(() => exportSVG(saved, { animated: true })).toThrow(/Follow Path/)
    expect(cmd.undo(linked)).toEqual(scene)
  })

  it('preserves old origin attachment until explicitly aligned', () => {
    const guide = newBezierPathLayer(), ball = newCircleLayer()
    guide.path = { closed: false, anchors: [{ x: 100, y: 80 }, { x: 300, y: 80 }] }
    ball.followPath = { pathLayerId: guide.id }
    const scene = { ...emptyScene(), layers: [guide, ball] }
    expect(pivot(ball, scene)).toEqual({ x: 130, y: 110 })
    ball.followPath = { ...ball.followPath, attachment: 'pivot' }
    expect(pivot(ball, scene)).toEqual({ x: 100, y: 80 })
  })

  it('keeps X/Y and orientation in scene axes under a rotated, stretched parent', () => {
    const guide = newPathStrokeLayer(), ball = newCircleLayer()
    const parent: Layer = { ...newBezierPathLayer(), type: 'group' }
    Object.assign(parent.transform, { x: 150, y: -25, scaleX: 3, scaleY: 2, rotationDeg: 90 })
    ball.parentId = parent.id
    guide.pathStroke!.path = { shapeType: 'custom', customPath: 'M10 20 L10 120' }
    guide.pathStroke!.trim = { mode: 'movingSegment', offset: .6, segmentLength: .1 }
    const scene = { ...emptyScene(), layers: [guide, parent, ball] }
    const linked = makeAssignMotionPathCmd(scene, ball.id, guide.id, {
      orientToNormal: true, offsetX: -13, offsetY: 26, progress: 0,
    }).execute(scene)
    const world = resolveLayerWorldMatrix(linked.layers[2], linked)
    const center = world.applyToPoint({ x: 30, y: 30 })
    expect(center.x).toBeCloseTo(80 + 10 - 13)
    expect(center.y).toBeCloseTo(80 + 20 + 26)
    const facing = world.applyToVector({ x: 1, y: 0 })
    expect(facing.x).toBeGreaterThan(0)
    expect(facing.y).toBeCloseTo(0)
    expect(guide.pathStroke!.path.customPath).toBe('M10 20 L10 120')
  })

  it.each([
    ['circle', 200, 100, 90], ['ellipse', 200, 50, 90], ['rect', 0, 0, 0], ['custom', 10, 20, 90],
  ] as const)('matches %s start and tangent independently of trim', (shapeType, x, y, angle) => {
    const source = newPathStrokeLayer()
    source.pathStroke!.path = { shapeType, width: 200, height: 100, customPath: 'M10 20 C10 20 10 80 80 80' }
    const table = new PathSampler().buildLengthTable(followPathGeometry(source)!)
    expect(table.pointAtProgress(0)).toMatchObject({ x, y, angle })
    expect(table.totalLength).toBeGreaterThan(0)
    if (shapeType === 'circle') {
      expect(table.pointAtProgress(.25).x).toBeCloseTo(100)
      expect(table.pointAtProgress(.25).y).toBeCloseTo(200)
    }
  })

  it('rejects incomplete SVG and keeps the follower at the authored position until repair', () => {
    const source = newPathStrokeLayer(), ball = newCircleLayer()
    ball.followPath = { pathLayerId: source.id, attachment: 'pivot' }
    for (const customPath of ['', 'M1 2 L1 2', 'M 1 2', 'M 0 0 L 100 200 C 1']) {
      source.pathStroke!.path = { shapeType: 'custom', customPath }
      expect(isFollowPathSource(source)).toBe(false)
      expect(resolveDisplayTransform(ball, { ...emptyScene(), layers: [ball, source] }, 0, new Map()).x).toBe(ball.transform.x)
    }
  })

  it('suppresses only the previewed source, without removing mask dependencies or hiding it from output', () => {
    const guide = newPathStrokeLayer(), other = newBezierPathLayer()
    const layers = [guide, other]
    const editor = new LayerDrawVisibility(layers, 0, undefined, guide.id)
    expect(editor.root(guide)).toBe(false)
    expect(editor.sceneChild(guide)).toBe(false)
    expect(editor.active(guide)).toBe(true)
    expect(editor.root(other)).toBe(true)
    const output = new LayerDrawVisibility(layers, 0)
    expect(output.root(guide)).toBe(true)
    expect(output.root({ ...guide, pathRole: 'motion' })).toBe(false)
  })
})

it('rejects coincident points but keeps a closed looping cubic selectable', () => {
  const source = newBezierPathLayer()
  source.path = { closed: false, anchors: [{ x: 5, y: 0 }, { x: 5, y: 0 }] }
  expect(isFollowPathSource(source)).toBe(false)
  source.path.anchors[0].outX = 120
  source.path.anchors[0].outY = 40
  expect(isFollowPathSource(source)).toBe(true)
  source.path.anchors[0].outX = NaN
  expect(isFollowPathSource(source)).toBe(false)
})
