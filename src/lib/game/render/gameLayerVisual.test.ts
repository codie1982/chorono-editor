import { expect, it } from 'vitest'
import { DEFAULT_TRANSFORM, emptyScene, newRectLayer } from '../../defaults'
import { LayerDrawVisibility } from '../../render/visibility/LayerDrawVisibility'
import type { ChronoScene, Layer } from '../../types'
import { prepareGameLayerArtwork } from './gameLayerVisual'

const group: Layer = { id: 'group', name: 'Group', type: 'group', opacity: 1,
  transform: { ...DEFAULT_TRANSFORM, x: 100, y: 200 } }
const part = { ...newRectLayer(), id: 'part', parentId: group.id,
  transform: { ...DEFAULT_TRANSFORM, x: 12, y: 16, anchorX: 5, anchorY: 10 }, size: { width: 10, height: 20 } }
const sibling = { ...part, id: 'sibling', solo: true, transform: { ...part.transform, x: 42 } }

it('isolates a nested layer, keeps its parent space and replaces only the drawing Solo scope', () => {
  const scene: ChronoScene = { ...emptyScene(), layers: [group, part, sibling] }
  const artwork = prepareGameLayerArtwork(scene, part.id)
  expect(artwork).toMatchObject({ width: 10, height: 20, centerX: 117, centerY: 226 })
  expect(artwork.scene.layers).toHaveLength(3)
  const visibility = new LayerDrawVisibility(artwork.scene.layers, 0)
  expect(artwork.scene.layers.filter(layer => visibility.sceneChild(layer)).map(layer => layer.id)).toEqual(['group', 'part'])
  expect(scene.layers[2].solo).toBe(true)
  expect(prepareGameLayerArtwork(scene, part.id)).toBe(artwork)
  expect(prepareGameLayerArtwork(scene, group.id)).toMatchObject({ width: 40, height: 20, centerX: 132, centerY: 226 })
  expect(() => prepareGameLayerArtwork({ ...scene, layers: [group, sibling] }, part.id)).toThrow('/part')
})
