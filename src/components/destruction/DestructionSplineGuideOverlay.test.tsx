import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { emptyScene, newSplineLayerFromData } from '@/lib/defaults'
import { createPolylineSpline } from '@/lib/spline'
import type { FractureSplineGuide } from '@/lib/types/fracture'
import { DestructionSplineGuideOverlay } from './DestructionSplineGuideOverlay'

it('draws the hidden authored contour and the exact prepared line without reversing its physical path', () => {
  const spline = createPolylineSpline([{ x: 0, y: 0 }, { x: 20, y: 10 }, { x: 40, y: 0 }], false)
  const layer = { ...newSplineLayerFromData(spline, { x: 35, y: 50 }), hidden: true }
  const scene = { ...emptyScene(), layers: [layer] }
  const guide: FractureSplineGuide = { schemaVersion: 1, layerId: layer.id, contourId: Object.keys(spline.contours)[0],
    mode: 'density', startSizePx: 10, endSizePx: 40, influenceWidthPx: 20, reverse: false }
  const authored = renderToStaticMarkup(<DestructionSplineGuideOverlay scene={scene} guide={guide} timeMs={0} zoom={1} />)
  expect(authored).toContain('data-guide-state="authored"')
  expect(authored).toContain('d="M35 50 L55 60 L75 50"')
  expect(authored).toContain('stroke-width="40"')
  expect(authored).toContain('pointer-events-none')

  const prepared = renderToStaticMarkup(<DestructionSplineGuideOverlay scene={scene} guide={{ ...guide, reverse: true }}
    timeMs={0} zoom={1} preview={{ mode: 'density', points: [{ x: 35, y: 50 }, { x: 54, y: 58 }, { x: 75, y: 50 }] }} />)
  expect(prepared).toContain('data-guide-state="prepared"')
  expect(prepared).toContain('d="M35 50 L54 58 L75 50"')
  expect(prepared).toContain('data-destruction-spline-guide-endpoint="start" cx="75" cy="50"')
  expect(prepared).toContain('data-destruction-spline-guide-endpoint="end" cx="35" cy="50"')
  const cut = renderToStaticMarkup(<DestructionSplineGuideOverlay scene={scene} guide={{ ...guide, mode: 'cut', reverse: true }} timeMs={0} zoom={1} />)
  expect(cut).toContain('data-destruction-spline-guide-endpoint="start" cx="35" cy="50"')
  expect(cut).not.toContain('stroke-width="40"')
})
