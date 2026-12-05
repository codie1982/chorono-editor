import type { MenuItem } from '@/components/ui/ContextMenu'
import type { MaterialGraph, MaterialGraphPoint } from '@/lib/model3d/material/materialGraph'
import type { MaterialImageNode } from './MaterialGraphCanvas'
import { compatibleMaterialNodePorts, MATERIAL_NODE_CATALOG, type AddMaterialNode, type MaterialEndpoint } from './materialNodeCreation'

export type MaterialMenuTarget = { kind: 'canvas' } | { kind: 'node'; id: string } | { kind: 'wire'; key: string }
  | { kind: 'socket' | 'compatible'; endpoint: MaterialEndpoint }
export interface MaterialMenuAnchor {
  x: number; y: number; position: MaterialGraphPoint; returnFocus: HTMLElement | SVGElement; target: MaterialMenuTarget
}

/** Build choices from the graph's authoritative port definitions. When a node
 * has several compatible ports, surface their labels before committing a link. */
export function materialNodeMenu(position: MaterialGraphPoint, version: MaterialGraph['version'], maxed: boolean,
  hasBitmaps: boolean, imageOptions: readonly MaterialImageNode[], add: AddMaterialNode, endpoint?: MaterialEndpoint): MenuItem[] {
  const items = MATERIAL_NODE_CATALOG.flatMap<MenuItem>(([kind, title]) => {
    const disabled = maxed || kind === 'bitmap' && !hasBitmaps
    if (!endpoint) return [{ kind: 'action', label: `Add ${title}`, disabled, onSelect: () => add({ kind }, position) }]
    if (disabled) return []
    const ports = compatibleMaterialNodePorts(kind, version, endpoint)
    if (!ports.length) return []
    const options: MenuItem[] = ports.map(port => ({ kind: 'action', label: port.label,
      onSelect: () => add({ kind }, position, { origin: endpoint, newPort: port.id }) }))
    if (options.length === 1) return [{ ...options[0], label: `Add ${title}` }]
    return [{ kind: 'submenu', label: `Add ${title}`, items: options }]
  })
  if (!endpoint && imageOptions.length) items.push({ kind: 'submenu', label: 'Add Image Texture',
    items: imageOptions.map(({ input: [slot, label], name, index }) => ({ kind: 'action', label: `${label} · ${name}`,
      onSelect: () => add({ kind: 'image', slot, image: index }, position) })) })
  return items
}
