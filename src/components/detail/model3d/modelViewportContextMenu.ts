import type { ModelArrayTool } from './ModelObjectArrayTool'
import type { MenuSubmenuItem } from '@/components/ui/ContextMenu'
import { MODEL_VIEW_LABELS, type ModelViewPreset } from '@/lib/model3d/inspection/viewPresets'
import { MODEL_VIEW_KEY_ACTIONS } from '@/lib/model3d/inspection/viewShortcuts'

/** View operations borrow the originating pane and its captured object target. */
export interface ModelViewportContextActions {
  view: MenuSubmenuItem
  openArray?(tool: ModelArrayTool): void
}

/** Offer existing camera operations in the viewport context menu. */
export function modelViewportViewMenu(onPreset: (view: ModelViewPreset) => void, onFrame: () => void): MenuSubmenuItem {
  const shortcuts = Object.fromEntries(Object.entries(MODEL_VIEW_KEY_ACTIONS).map(([key, action]) => [action, key.toUpperCase()]))
  return {
    kind: 'submenu', label: 'View',
    items: [
      { kind: 'action', label: 'Frame selection', shortcut: shortcuts.frame, onSelect: onFrame },
      { kind: 'separator' },
      ...(Object.entries(MODEL_VIEW_LABELS) as [ModelViewPreset, string][]).map(([preset, label]) => ({
        kind: 'action' as const, label: `${label} View`, shortcut: shortcuts[preset], onSelect: () => onPreset(preset),
      })),
    ],
  }
}
