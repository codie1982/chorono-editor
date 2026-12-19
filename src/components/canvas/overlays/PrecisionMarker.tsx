import type { SnapCandidate } from '@/lib/snap/SnapCandidate'

/** Fixed screen-space construction symbols. Labels sit opposite the ordinary
 * lower-right coordinate readout and remain inside the nearest viewport edge. */
export function PrecisionMarker({ candidate, x, y, width, height }: {
  candidate: SnapCandidate; x: number; y: number; width: number; height: number
}) {
  const key = candidate.partId?.split(':')[0] ?? candidate.type
  const symbol = key === 'tangent' ? 'M1 5H21 M11 5a7 7 0 1 1-.01 0' :
    key === 'intersection' || key === 'apparent' ? 'M3 3L19 19M3 19L19 3' :
    key === 'normal' || key === 'perpendicular' ? 'M3 18H19M11 18V2M11 12H17V18' :
    key === 'parallel' ? 'M2 12L12 2M10 20L20 10' :
    key === 'midpoint' ? 'M11 2L20 18H2Z' :
    key === 'center' || key === 'concentric' ? 'M11 2a9 9 0 1 1-.01 0M11 7a4 4 0 1 1-.01 0' :
    key === 'anchor' || key === 'endpoint' || key === 'handle' ? 'M4 4H18V18H4Z' : 'M11 2L20 11L11 20L2 11Z'
  return <>
    <svg className="absolute pointer-events-none" style={{ left: x - 11, top: y - 11 }} aria-hidden="true" width={22} height={22}>
      <path d={symbol} stroke="#111827" strokeWidth={4} fill="none" />
      <path d={symbol} stroke="#ffcc55" strokeWidth={2} fill="none" />
    </svg>
    <span className="absolute truncate rounded bg-slate-950/95 px-2 py-1 text-[10px] text-amber-200"
      style={{ left: Math.max(0, Math.min(width - 175, x + 16)), top: Math.max(0, Math.min(height - 26, y > 34 ? y - 32 : y + 12)),
        maxWidth: Math.min(175, width) }}>
      {candidate.label}{(candidate.options ?? 0) > 1 ? ' · [ ] ' + candidate.options : ''}
    </span>
  </>
}
