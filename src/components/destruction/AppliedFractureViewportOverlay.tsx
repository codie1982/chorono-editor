import { useMemo } from 'react'
import type { resolveAppliedFractureOverlay } from '@/lib/fracture/AppliedFractureOverlay'
import { fractureRingsPath } from './fractureRingsPath'

interface Props {
  readonly width: number
  readonly height: number
  readonly fragments: ReturnType<typeof resolveAppliedFractureOverlay>
  readonly showColors: boolean
  readonly showTopology: boolean
  readonly selectedIds?: ReadonlySet<string>
  readonly selectedLayerId: string | null
}

/** Draw current applied fracture geometry above the editing viewport. The
 * Canvas body hit test owns picking. This noninteractive SVG owns no scene,
 * Timeline, history or renderer state and is absent from export. */
export function AppliedFractureViewportOverlay({
  width, height, fragments, showColors, showTopology, selectedIds, selectedLayerId,
}: Props) {
  const paths = useMemo(() => fragments.map(({ id, generationId, color, rings, triangles }) => ({
    id, generationId, color, boundary: fractureRingsPath(rings),
    topology: showTopology ? fractureRingsPath(triangles) : '',
  })), [fragments, showTopology])
  if ((!showColors && !showTopology) || !fragments.length) return null
  const isSelected = (id: string) => selectedIds?.has(id) || selectedLayerId === id
  return <svg aria-hidden="true" data-applied-fracture-overlay=""
    viewBox={`0 0 ${width} ${height}`}
    className="pointer-events-none absolute inset-0 z-[21] h-full w-full overflow-visible">
    {paths.map(({ id, generationId, color, boundary }) => <path key={id}
      data-applied-fracture-fragment={id} data-fracture-generation={generationId} data-selected={isSelected(id)}
      d={boundary} fill={showColors ? color : 'none'} fillRule="evenodd" fillOpacity={0.26}
      stroke={showColors ? color : '#facc15'} strokeWidth={1.35} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    {showTopology && <g data-overlay="fragment-topology" fill="none" stroke="#facc15" strokeOpacity={0.8}>
      {paths.map(({ id, topology }) => <path key={id} d={topology}
        strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
    </g>}
    {paths.filter(path => isSelected(path.id)).map(({ id, boundary }) => <g key={id}
      data-fracture-selection-outline={id} fill="none" strokeLinejoin="round">
      <path d={boundary} stroke="#0f172a" strokeWidth={5} vectorEffect="non-scaling-stroke" />
      <path d={boundary} stroke="#f8fafc" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
    </g>)}
  </svg>
}
