import { describe, expect, it } from 'vitest'
import { newMotionPathLayer, newPathStrokeLayer } from '../defaults'
import { canEditPathPoints, getEditablePath, withEditedPath } from './editablePath'
import { moveAnchor } from './pathOps'
import { pathStrokeGeometry } from './pathStrokeGeometry'

function stroke(customPath: string) {
  const source = newPathStrokeLayer()
  source.pathStroke!.path = { shapeType: 'custom', customPath }
  return source
}

describe('Pen geometry on original source layers', () => {
  it('keeps native paths editable in Select, reserving Custom points for Pen', () => {
    const native = newMotionPathLayer(), custom = stroke('')
    expect(getEditablePath(native)).toBe(native.path)
    expect(canEditPathPoints(native, false)).toBe(true)
    expect(canEditPathPoints(custom, false)).toBe(false)
    expect(canEditPathPoints(custom, true)).toBe(true)
    expect(getEditablePath(custom)).toEqual({ anchors: [], closed: false })
    expect(canEditPathPoints(newPathStrokeLayer(), true)).toBe(false)
    for (const flag of [{ locked: true }, { frozen: true }, { hidden: true }, { instanceOf: 'source' }]) {
      expect(canEditPathPoints({ ...custom, ...flag }, true)).toBe(false)
    }
  })

  it.each(['M0 0 L8 8 M0 0 L20 20', 'M1 2 L2 3 Z L8 8', 'M1 2 Z', 'M2 3 A8 8 45 1 0 6 7',
    'M2 3 a8 8 45 1 0 6 7', 'M1 2 C3 4', 'M4 5 L6 7??'])('leaves unsupported SVG intact for text editing — %s', svg => {
    const source = stroke(svg)
    expect(getEditablePath(source)).toBeUndefined()
    expect(withEditedPath(source, { anchors: [], closed: false })).toBe(source)
    expect(source.pathStroke?.path.customPath).toBe(svg)
  })

  it('elevates a local relative quadratic exactly and preserves a two-anchor curved closure after reload', () => {
    const source = stroke('m0 0 q30 60 60 0 c-10 30 -20 -30 -60 0 z')
    const before = structuredClone(source)
    const parsed = getEditablePath(source)!
    expect(parsed.anchors).toMatchObject([
      { x: 0, y: 0, inX: 40, inY: -30, outX: 20, outY: 40 },
      { x: 60, y: 0, inX: 40, inY: 40, outX: 50, outY: 30 },
    ])
    const saved = withEditedPath(source, moveAnchor(parsed, 0, 3, -4))
    expect(saved.path).toBeUndefined()
    expect(saved.transform).toBe(source.transform)
    expect(saved.pathStroke?.stroke).toBe(source.pathStroke?.stroke)
    expect(saved.pathStroke?.trim).toBe(source.pathStroke?.trim)
    expect(saved.id).toBe(source.id)
    expect(saved.type).toBe('pathStroke')
    expect(source).toEqual(before)
    const reloaded = structuredClone(saved), path = getEditablePath(reloaded)!
    expect(path.anchors).toHaveLength(2)
    expect(path.closed).toBe(true)
    expect(pathStrokeGeometry(reloaded.pathStroke!.path)?.commands).toEqual([
      { type: 'M', x: 3, y: -4 },
      { type: 'C', x1: 23, y1: 36, x2: 40, y2: 40, x: 60, y: 0 },
      { type: 'C', x1: 50, y1: 30, x2: 43, y2: -34, x: 3, y: -4 },
      { type: 'Z' },
    ])
    expect(withEditedPath(reloaded, path)).toEqual(saved)
  })
})
