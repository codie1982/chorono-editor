import type { ModelAxisSnap } from '@/lib/model3d/modeling/object-tools/modelAxisSnap'

type Props = { point: { x: number; y: number }; kind: 'grid' | NonNullable<ModelAxisSnap['target']>['type']; width: number; height: number }

/** Draw the acquired target as a screen-space mark. Points have distinct
 * silhouettes and a high-contrast edge. */
export function ModelSnapMark({ point, kind, width, height }: Props) {
  const path = kind === 'vertex' ? 'M-5 0H5M0-5V5' : kind === 'midpoint' ? 'M0-6L6 5H-6Z'
    : kind === 'origin' ? 'M-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0'
    : kind === 'scene-origin' ? 'M0-7L7 0 0 7-7 0Z' : 'M-6-6l4 4m4 4 4 4m0-12-4 4m-4 4-4 4M-2-2h4v4h-4z'
  return <svg aria-hidden="true" data-grid-snap-cursor={kind === 'grid' ? '' : undefined} data-snap-mark={kind}
    className="pointer-events-none absolute inset-0 z-[6] h-full w-full" viewBox={`0 0 ${width} ${height}`}>
    <g transform={`translate(${point.x} ${point.y})`} fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={path} stroke="#0b1220" strokeWidth="4" /><path d={path} stroke="#fbbf24" strokeWidth="1.5" />
    </g>
  </svg>
}
