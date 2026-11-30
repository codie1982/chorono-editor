import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import type { SkinScreenVertex } from '@/lib/model3d/modeling/organic/nativeWeightBrush'

/** Show the active bone's visible logical vertex weights. Overlay markers and
 * brush radius use CSS pixels and are omitted from scene and raster output. */
export function ModelWeightPaintOverlay({ source, boneId, vertices, cursor, radius, width, height }: {
  source: NativeSkinSource; boneId: string; vertices: readonly SkinScreenVertex[]
  cursor?: { x: number; y: number }; radius: number; width: number; height: number
}) {
  return <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 z-[4] h-full w-full">
    {vertices.map(({ id, x, y }) => {
      const weight = source.weights[id]?.find(entry => entry.boneId === boneId)?.weight ?? 0
      return <circle key={id} data-weight-vertex={id} data-weight={weight} cx={x} cy={y} r={3 + weight}
        fill={`hsl(${216 - weight * 176} 92% 66%)`} stroke="#101925" strokeWidth="1.25" />
    })}
    {cursor && <circle cx={cursor.x} cy={cursor.y} r={radius} fill="none" stroke="#dbeafe" strokeWidth="1.5" />}
  </svg>
}

/** Keep the scale in the same viewport status column as the grid readout. */
export function ModelWeightPaintLegend() {
  return <span className="rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-100"
    aria-label="Active bone weight scale from zero to one hundred percent">
    0% <span aria-hidden="true" className="mx-1 inline-block h-2 w-12 rounded bg-gradient-to-r from-blue-400 to-amber-300" /> 100%
  </span>
}
