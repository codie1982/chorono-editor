import type { PathBounds } from '@/lib/geometry/computePathBounds'
import { defaultViewportCalibration, formatViewportLength, type ViewportCalibration } from '@/lib/geometry/guides/ViewportMeasurement'

/** Draw composition-pixel extents beside the same world bounds as the selection
 * frame. Zoom scales the anchors only, keeping ticks and text in screen pixels.
 * This viewport overlay does not take pointer input or write to the scene. */
export function SplineDimensionsOverlay({ bounds, zoom, calibration = defaultViewportCalibration }: {
  bounds: PathBounds; zoom: number; calibration?: ViewportCalibration
}) {
  const { x, y, width, height } = bounds
  const left = x * zoom, right = (x + width) * zoom
  const top = y * zoom, bottom = (y + height) * zoom
  const widthLine = bottom + 12, heightLine = right + 12
  const label = (value: number) => formatViewportLength(value, calibration)
  const dimensions = [width > 0 && 'Width ' + label(width), height > 0 && 'Height ' + label(height)].filter(Boolean)
  if (!dimensions.length) return null
  return <svg role="img" aria-label={'Spline dimensions. ' + dimensions.join(', ')}
    className="pointer-events-none absolute inset-0 z-40 h-full w-full overflow-visible text-amber-300">
    {width > 0 && <g>
      <path d={`M${left},${widthLine - 4}v8 M${right},${widthLine - 4}v8 M${left},${widthLine}H${right}`}
        stroke="currentColor" fill="none" />
      <text x={(left + right) / 2} y={widthLine + 13} textAnchor="middle" fill="currentColor"
        fontSize={11} stroke="#0f172a" strokeWidth={3} paintOrder="stroke">{label(width)}</text>
    </g>}
    {height > 0 && <g>
      <path d={`M${heightLine - 4},${top}h8 M${heightLine - 4},${bottom}h8 M${heightLine},${top}V${bottom}`}
        stroke="currentColor" fill="none" />
      <text x={heightLine + 7} y={(top + bottom) / 2} dominantBaseline="middle" fill="currentColor"
        fontSize={11} stroke="#0f172a" strokeWidth={3} paintOrder="stroke">{label(height)}</text>
    </g>}
  </svg>
}
