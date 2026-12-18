import type { MenuActionItem } from '@/components/ui/ContextMenu'

export interface ExportActions {
  onExportRuntime: () => void
  onExportImage?: () => void
  onExportSvg?: () => void
  onExportSequence?: () => void
  onRender?: () => void
  onExportHtml?: () => void
  onExportWebPlayer?: () => void
  onExportLottie?: () => void
  onExportDotLottie?: () => void
  onExportAfterEffects?: () => void
}

/** Stable format choices shared by the desktop panel and web shortcuts. */
export const compositionExportFormats = [
  { id: 'image', label: 'Image (PNG / WEBP / JPEG)…', title: 'Image (PNG / WebP / JPEG)', group: 'Image', action: 'onExportImage' },
  { id: 'svg', label: 'SVG (vector)…', title: 'SVG', group: 'Image', action: 'onExportSvg' },
  { id: 'lottie', label: 'Lottie JSON…', title: 'Lottie JSON', group: 'Animation', action: 'onExportLottie' },
  { id: 'dotlottie', label: 'dotLottie (.lottie)…', title: 'dotLottie (.lottie)', group: 'Animation', action: 'onExportDotLottie' },
  { id: 'after-effects', label: 'After Effects Project…', title: 'After Effects Project', group: 'Animation', action: 'onExportAfterEffects' },
  { id: 'sequence', label: 'Image Sequence (ZIP)…', title: 'Image Sequence (ZIP)', group: 'Animation', action: 'onExportSequence' },
  { id: 'render', label: 'Render…', title: 'Render', group: 'Video & Render', action: 'onRender' },
  { id: 'html', label: 'Standalone HTML (self-playing)', title: 'Standalone HTML', group: 'Web / Runtime', action: 'onExportHtml' },
  { id: 'web-player-json', label: 'Web Player Scene (JSON)', title: 'Web Player Scene (JSON)', group: 'Web / Runtime', action: 'onExportWebPlayer' },
  { id: 'runtime-json', label: 'Runtime JSON (lean)', title: 'Runtime JSON', group: 'Web / Runtime', action: 'onExportRuntime' },
] as const satisfies readonly { id: string; label: string; title: string; group: string; action: keyof ExportActions }[]
export type CompositionExportFormat = typeof compositionExportFormats[number]['id']

/** One action catalog for File and toolbar Export menus. Only available
 * callbacks are exposed; all serialization/download work stays with the
 * existing caller. Building the catalog never invokes an export. */
export function exportMenuItems(actions: ExportActions): MenuActionItem[] {
  return compositionExportFormats.flatMap(({ label, action }) => {
    const onSelect = actions[action]
    return onSelect ? [{ kind: 'action' as const, label, onSelect }] : []
  })
}
