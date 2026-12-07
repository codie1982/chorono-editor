import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { prepareFractureGeometry } from '@/lib/fracture/FractureGeometryAuthoring'
import { DestructionViewportOverlay } from './DestructionViewportOverlay'

it('projects the preview rings through the authored transform without modifying the source', () => {
  const rect = newRectLayer()
  const layer = { ...rect, transform: { ...rect.transform, x: 31, y: 47, scaleX: 2, scaleY: 1, anchorX: 9, anchorY: 5 } }
  const scene = { ...emptyScene(), layers: [layer] }
  const before = JSON.stringify(scene)
  const preview = prepareFractureGeometry(scene, { sourceLayerId: layer.id, fragmentCount: 6, seed: 11 })
  const first = preview.generation.fragments[0].boundaryRings[0].points[0]
  const markup = renderToStaticMarkup(<DestructionViewportOverlay scene={scene} timeMs={0} preview={preview} />)
  expect(markup).toContain(`data-destruction-preview="${layer.id}"`)
  expect(markup.match(/data-destruction-fragment/g)).toHaveLength(preview.generation.fragments.length)
  const move = markup.match(/ d="M([^ ]+) ([^ ]+) /)
  expect(move).not.toBeNull()
  expect(Number(move?.[1])).toBeCloseTo(31 + 2 * first.x - 9, 8)
  expect(Number(move?.[2])).toBeCloseTo(47 + first.y, 8)
  expect(markup).toContain('fill-rule="evenodd"')
  expect(JSON.stringify(scene)).toBe(before)
})

it('keeps a preview outside the isolated viewport when its source is unavailable there', () => {
  const layer = newRectLayer(), scene = { ...emptyScene(), layers: [layer] }
  const preview = prepareFractureGeometry(scene, { sourceLayerId: layer.id, fragmentCount: 6, seed: 11 })
  const hidden = { ...scene, layers: [{ ...layer, hidden: true }] }
  expect(renderToStaticMarkup(<DestructionViewportOverlay scene={hidden} timeMs={0} preview={preview} />)).toBe('')
})

it('draws traced mask boundaries in composition coordinates independently of fragment fills', () => {
  const layer = newRectLayer(), scene = { ...emptyScene(), layers: [layer] }
  const preview = prepareFractureGeometry(scene, { sourceLayerId: layer.id, fragmentCount: 6, seed: 11 })
  const maskCrackPreview = [[{ x: 27, y: 31 }, { x: 27, y: 81 }], [{ x: 27, y: 52 }, { x: 95, y: 52 }]]
  const markup = renderToStaticMarkup(<DestructionViewportOverlay scene={scene} timeMs={0} preview={{ ...preview, maskCrackPreview }} />)
  expect(markup.match(/data-destruction-fragment/g)).toHaveLength(preview.generation.fragments.length)
  expect(markup.match(/data-destruction-mask-crack=""/g)).toHaveLength(2)
  expect(markup).toContain('d="M27 31 L27 81"')
  expect(markup).toContain('d="M27 52 L95 52"')
})
