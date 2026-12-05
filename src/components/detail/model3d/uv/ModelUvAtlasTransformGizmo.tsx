import type { KeyboardEvent, PointerEvent } from 'react'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvDragAxis } from '@/lib/model3d/uv/transform/uvAffine'
import { atlasX, atlasY, uvAtlasRect, type UvAtlasBounds } from './uvAtlasCoordinates'
import type { UvAtlasTool } from './ModelUvAtlasToolbar'
import styles from './ModelUvAtlasToolbar.module.css'

const framePadding = 10
const directions: Readonly<Record<string, UvPoint>> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1],
}

/** Draw a selected component's bounds and U/V axes in the atlas viewBox.
 * Point and collinear selections get minimum display bounds independently of
 * their unchanged source pivot. Pointer and key edits share the same owner. */
export function ModelUvAtlasTransformGizmo({ points, origin: [originU, originV], bounds, tool, enabled, onBegin, onNudge }: {
  points: readonly UvPoint[]
  origin: UvPoint
  bounds: UvAtlasBounds
  tool: UvAtlasTool
  enabled: boolean
  onBegin(event: PointerEvent<SVGGElement>, axis: UvDragAxis): void
  onNudge(axis: UvDragAxis, dx: number, dy: number, large: boolean): void
}) {
  if (!points.length) return null
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity
  for (const [u, v] of points) {
    minU = Math.min(minU, u)
    maxU = Math.max(maxU, u)
    minV = Math.min(minV, v)
    maxV = Math.max(maxV, v)
  }
  const [startU, startV, endU, endV] = bounds
  if (maxU < originU + startU || minU > originU + endU || maxV < originV + startV || minV > originV + endV) return null
  const rect = uvAtlasRect(bounds, 12)
  const clampX = (value: number) => Math.max(rect.x, Math.min(rect.x + rect.width, value))
  const clampY = (value: number) => Math.max(rect.y, Math.min(rect.y + rect.height, value))
  const rightEdge = rect.x + rect.width, topEdge = rect.y
  const x = atlasX((minU + maxU) / 2 - originU), y = atlasY((minV + maxV) / 2 - originV)
  const left = clampX(Math.min(atlasX(minU - originU), x - framePadding))
  const right = clampX(Math.max(atlasX(maxU - originU), x + framePadding))
  const top = clampY(Math.min(atlasY(maxV - originV), y - framePadding))
  const bottom = clampY(Math.max(atlasY(minV - originV), y + framePadding))
  const axisX = clampX(x + (x > rightEdge - 33 ? -25 : 25)), axisY = clampY(y + (y < topEdge + 33 ? 25 : -25))
  const rotateX = clampX(x + (x > rightEdge - 33 ? -23 : 23))
  const scaleX = x > rightEdge - 24 ? left : right, scaleY = y < topEdge + 24 ? bottom : top
  const label = tool[0].toUpperCase() + tool.slice(1)
  const handle = (axis: UvDragAxis, cx: number, cy: number, square = false) => {
    const suffix = axis === 'both' ? 'UV selection' : `UV selection along ${axis.toUpperCase()}`
    const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
      const direction = directions[event.key]
      if (!enabled || !direction) return
      event.preventDefault()
      event.stopPropagation()
      onNudge(axis, ...direction, event.shiftKey)
    }
    return <g data-uv-transform-handle={`${tool}-${axis}`} data-axis={axis} className={styles.transformHandle}
      role="button" aria-label={`${label} ${suffix}`} aria-disabled={!enabled} tabIndex={enabled ? 0 : -1}
      onPointerDown={enabled ? event => onBegin(event, axis) : undefined} onKeyDown={onKeyDown}>
      <title>{`${label} ${suffix}. Use the arrow keys or drag.`}</title>
      <circle cx={cx} cy={cy} r={11} fill="transparent" pointerEvents={enabled ? 'all' : 'none'} />
      {square ? <rect x={cx - 3.5} y={cy - 3.5} width={7} height={7} vectorEffect="non-scaling-stroke" />
        : <circle cx={cx} cy={cy} r={4} vectorEffect="non-scaling-stroke" />}
    </g>
  }
  return <g data-uv-transform-gizmo={tool} className={styles.transformGizmo}>
    <rect x={left} y={top} width={right - left} height={bottom - top}
      fill="none" className={styles.transformFrame} vectorEffect="non-scaling-stroke" />
    <g aria-hidden="true" fontSize={9} fontWeight={600}>
      <line x1={x} y1={y} x2={axisX} y2={y} className={styles.transformU} vectorEffect="non-scaling-stroke" />
      <line x1={x} y1={y} x2={x} y2={axisY} className={styles.transformV} vectorEffect="non-scaling-stroke" />
      <text x={clampX(axisX + (axisX < x ? -9 : 7))} y={y + 3} textAnchor={axisX < x ? 'end' : 'start'} className={styles.transformULabel}>U</text>
      <text x={x} y={clampY(axisY + (axisY < y ? -7 : 13))} textAnchor="middle" className={styles.transformVLabel}>V</text>
      <circle cx={x} cy={y} r={2.5} className={styles.transformPivot} />
    </g>
    {tool === 'move' && <>{handle('both', x, y)}{handle('u', axisX, y)}{handle('v', x, axisY)}</>}
    {tool === 'rotate' && <>
      <circle cx={x} cy={y} r={23} fill="none" className={styles.transformFrame} vectorEffect="non-scaling-stroke" />
      {handle('both', rotateX, y)}
    </>}
    {tool === 'scale' && <>{handle('u', scaleX, y, true)}{handle('v', x, scaleY, true)}{handle('both', scaleX, scaleY, true)}</>}
  </g>
}
