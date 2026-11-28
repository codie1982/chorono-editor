import { Rulers } from '../canvas/overlays/Rulers'
import { useCanvasViewportMetrics } from '../canvas/guides/useCanvasViewportMetrics'

const NO_TRANSFORM_PAN = { x: 0, y: 0 }

/** Paint the common rulers over the scrollport. Keeping them outside the
 * scrolled subtree pins the bars while the shared metrics move the ticks.
 * Texture pan uses native scroll offsets already reflected in the canvas rect. */
export function ImageCanvasRulers({ viewport, canvas, composition, zoom }: {
  viewport: HTMLDivElement
  canvas: HTMLCanvasElement
  composition: { width: number; height: number }
  zoom: number
}) {
  const metrics = useCanvasViewportMetrics(viewport, canvas, composition, zoom, NO_TRANSFORM_PAN, { trackScroll: true })
  return <Rulers composition={composition} zoom={zoom} pan={NO_TRANSFORM_PAN}
    containerEl={viewport} canvasEl={canvas} metrics={metrics} />
}
