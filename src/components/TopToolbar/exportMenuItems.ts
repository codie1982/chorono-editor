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

/** One action catalog for File and toolbar Export menus. Only available
 * callbacks are exposed; all serialization/download work stays with the
 * existing caller. Building the catalog never invokes an export. */
export function exportMenuItems(actions: ExportActions): MenuActionItem[] {
  const choices: Array<[string, (() => void) | undefined]> = [
    ['Image (PNG / WEBP / JPEG)…', actions.onExportImage],
    ['SVG (vector)…', actions.onExportSvg],
    ['Lottie JSON…', actions.onExportLottie],
    ['dotLottie (.lottie)…', actions.onExportDotLottie],
    ['After Effects Project…', actions.onExportAfterEffects],
    ['Image Sequence (ZIP)…', actions.onExportSequence],
    ['Render…', actions.onRender],
    ['Standalone HTML (self-playing)', actions.onExportHtml],
    ['Web Player Scene (JSON)', actions.onExportWebPlayer],
    ['Runtime JSON (lean)', actions.onExportRuntime],
  ]
  return choices.flatMap(([label, onSelect]) => onSelect ? [{ kind: 'action' as const, label, onSelect }] : [])
}
