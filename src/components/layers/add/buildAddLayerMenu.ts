import { ADD_LAYER_GROUPS } from '@/lib/icons/iconMap'
import type { MenuItem } from '@/components/ui/ContextMenu'
import { menuCommandIcon } from '@/components/desktop/menus/DesktopMenuIcons'
import { helperPointCount, type HelperKind } from '@/lib/geometry/guides/ViewportMeasurement'

/** Keep editor guides out of the layer factory while sharing the Add catalog. */
export function helperKindForAddItem(item: string): HelperKind | undefined {
  const kind = item.startsWith('helper:') ? item.slice('helper:'.length) : ''
  return Object.hasOwn(helperPointCount, kind) ? kind as HelperKind : undefined
}

/** Only composition hosts provide an Add owner. Models here are boxed layers. */
export function compositionAddGroups() {
  return ADD_LAYER_GROUPS
}

/** Registry-backed Add submenu shared by object and empty-space context menus.
 * Borrows the same categories/availability as the Layers palette. Rendering
 * never activates a tool or writes source; native menu selection invokes the
 * owner synchronously so file pickers retain browser user activation.
 * An absent owner exposes no actions (e.g. a private content-detail host).
 */
export function buildAddLayerMenu(onAdd?: (kind: string) => void): MenuItem[] {
  if (!onAdd) return []
  const groups: MenuItem[] = compositionAddGroups().flatMap(group => {
    const items = group.items.filter(item => item.available)
    return items.length ? [{ kind: 'submenu' as const, label: group.title, icon: menuCommandIcon('Create', group.title),
      items: items.map(item => ({ kind: 'action' as const, label: item.label,
        icon: menuCommandIcon('Create', group.title, { id: item.type, label: item.label }), onSelect: () => onAdd(item.type) })) }] : []
  })
  return groups.length ? [{ kind: 'submenu', label: 'Add', icon: menuCommandIcon('Create', 'Add'), items: groups }] : []
}
