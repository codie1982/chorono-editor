import { placeContextMenu } from '@/components/ui/ContextMenuPlacement'

export type ViewportMenuPoint = Readonly<{ x: number; y: number }>

/** Fit a six-action radial menu in pane-local CSS pixels. The center follows a
 * pointer inside the visible pane, with keyboard opening centered. Narrow
 * panes use the same actions in a scrollable grid. */
export function viewportQuickMenuLayout(size: { width: number; height: number }, pointer?: ViewportMenuPoint) {
  const { width, height } = size
  const diameter = Math.max(0, Math.min(264, width - 8, height - 8))
  const radial = diameter >= 194
  const menuWidth = radial ? diameter : Math.max(0, Math.min(218, width - 8))
  const menuHeight = radial ? diameter : Math.max(0, Math.min(176, height - 8))
  const point = pointer && pointer.x >= 0 && pointer.y >= 0 && pointer.x < width && pointer.y < height
    ? pointer : { x: width / 2, y: height / 2 }
  return {
    ...placeContextMenu({ x: point.x - menuWidth / 2, y: point.y - menuHeight / 2,
      width: menuWidth, height: menuHeight, viewportWidth: width, viewportHeight: height }),
    width: menuWidth, height: menuHeight, radial,
  }
}

/** Compute an annular sector with a physical gap between targets. Bounds and
 * the clipped hit region share the same pane-relative angular geometry. */
export function viewportQuickMenuSector(index: number, count: number) {
  const angle = index * Math.PI * 2 / count - Math.PI / 2
  const half = Math.PI / count - .035
  const polar = (radius: number, a: number) => ({ x: 50 + radius * Math.cos(a), y: 50 + radius * Math.sin(a) })
  const points = [49, 24].flatMap((radius, edge) => Array.from({ length: 11 }, (_, step) =>
    polar(radius, angle + (edge ? 1 : -1) * half * (1 - step / 5))))
  const left = Math.min(...points.map(point => point.x)), top = Math.min(...points.map(point => point.y))
  const width = Math.max(...points.map(point => point.x)) - left
  const height = Math.max(...points.map(point => point.y)) - top
  const label = polar(36, angle)
  return {
    button: {
      left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`,
      clipPath: `polygon(${points.map(point => `${(point.x - left) * 100 / width}% ${(point.y - top) * 100 / height}%`).join(',')})`,
    },
    label: { left: `${(label.x - left) * 100 / width}%`, top: `${(label.y - top) * 100 / height}%` },
  }
}
