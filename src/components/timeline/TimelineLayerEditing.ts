import type { Layer } from '@/lib/types'
import type { MenuItem } from '@/components/ui/ContextMenu'

export type TimelineRowDrop = 'before' | 'after' | 'into'

/** Desktop row controls call the same scene commands as Scene Explorer. */
export interface TimelineLayerEditing {
  add(kind: string): void
  applyStagger(preset: string, stepMs: number): void
  rename(id: string, name: string): void
  menu(layer: Layer, requestRename: () => void): MenuItem[]
  dropLayer(sourceId: string, targetId: string, zone: TimelineRowDrop): void
}

/** Pick an insertion edge, or the grouping zone in the middle of the row. */
export function timelineRowDropZone(rect: DOMRect, clientY: number): TimelineRowDrop {
  const position = (clientY - rect.top) / rect.height
  return position < .28 ? 'before' : position > .72 ? 'after' : 'into'
}
