import { describe, expect, it } from 'vitest'
import { newRectLayer } from '../../defaults'
import { LayerIndex } from '../../scene/LayerIndex'
import { canvasClonePickTarget, canvasSelectionPickTarget } from '../pickTarget'

describe('copy gesture subtree targeting', () => {
  it('keeps the selected child subtree instead of promoting it to the outer parent', () => {
    const outer = { ...newRectLayer(), id: 'outer', type: 'group' as const }
    const selected = { ...newRectLayer(), id: 'selected', parentId: outer.id }
    const painted = { ...newRectLayer(), id: 'painted', parentId: selected.id }
    const index = new LayerIndex([outer, selected, painted])
    expect(canvasClonePickTarget(painted.id, index, new Set([selected.id]))).toBe(selected.id)
    expect(canvasClonePickTarget(painted.id, index, new Set([outer.id]))).toBe(outer.id)
    expect(canvasClonePickTarget(painted.id, index, new Set(), true)).toBe(painted.id)
    expect(canvasClonePickTarget(painted.id, index, new Set())).toBe(outer.id)
  })
})

describe('direct inspection targeting', () => {
  it('opens the actual fragment hit while its group is selected and leaves every other hit alone', () => {
    const group = { ...newRectLayer(), id: 'group', type: 'group' as const }
    const fragment = { ...newRectLayer(), id: 'fragment', parentId: group.id }
    const occluder = { ...newRectLayer(), id: 'occluder' }
    const index = new LayerIndex([group, fragment, occluder])
    const selected = new Set([group.id])
    const inspection = new Set([fragment.id, 'missing'])

    expect(canvasSelectionPickTarget(fragment.id, index, selected)).toBe(group.id)
    expect(canvasSelectionPickTarget(fragment.id, index, selected, false, inspection)).toBe(fragment.id)
    expect(canvasSelectionPickTarget(occluder.id, index, selected, false, inspection)).toBe(occluder.id)
    expect(canvasSelectionPickTarget(group.id, index, selected, false, inspection)).toBe(group.id)
    expect(canvasSelectionPickTarget('missing', index, selected, false, inspection)).toBeNull()
    expect(canvasSelectionPickTarget(null, index, selected, false, inspection)).toBeNull()
  })
})
