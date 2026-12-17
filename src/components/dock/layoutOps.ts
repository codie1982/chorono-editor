// ── Dock Layout Tree Mutations ───────────────────────────────────────────────
// All pure functions — take a tree, return a new tree. Used by useDockLayout
// to react to drag-drop and tab actions.

import type { DockNode, DockLeaf, DockSplit, DockEdge, DockDirection } from './types'

let idCounter = 0
const nextId = (prefix: string) => `${prefix}_${++idCounter}_${Date.now().toString(36)}`

// ── Lookup helpers ───────────────────────────────────────────────────────────

export function findLeaf(node: DockNode, leafId: string): DockLeaf | null {
  if (node.kind === 'leaf') return node.id === leafId ? node : null
  return findLeaf(node.children[0], leafId) ?? findLeaf(node.children[1], leafId)
}

/** Find which leaf contains the given panel id. Useful for "where does panel live". */
export function findLeafOfPanel(node: DockNode, panelId: string): DockLeaf | null {
  if (node.kind === 'leaf') return node.panels.includes(panelId) ? node : null
  return findLeafOfPanel(node.children[0], panelId) ?? findLeafOfPanel(node.children[1], panelId)
}

// ── Internal: walk + replace by id ───────────────────────────────────────────

function mapNode(node: DockNode, fn: (n: DockNode) => DockNode): DockNode {
  const mapped = fn(node)
  if (mapped.kind === 'split') {
    const a = mapNode(mapped.children[0], fn)
    const b = mapNode(mapped.children[1], fn)
    if (a === mapped.children[0] && b === mapped.children[1]) return mapped
    return { ...mapped, children: [a, b] }
  }
  return mapped
}

function replaceNode(tree: DockNode, targetId: string, replacement: DockNode): DockNode {
  if (tree.id === targetId) return replacement
  if (tree.kind === 'split') {
    const a = replaceNode(tree.children[0], targetId, replacement)
    const b = replaceNode(tree.children[1], targetId, replacement)
    if (a === tree.children[0] && b === tree.children[1]) return tree
    return { ...tree, children: [a, b] }
  }
  return tree
}

// ── Tab ops within a single leaf ─────────────────────────────────────────────

export function setActiveTab(tree: DockNode, leafId: string, panelId: string): DockNode {
  return mapNode(tree, (n) => {
    if (n.kind !== 'leaf' || n.id !== leafId) return n
    const idx = n.panels.indexOf(panelId)
    if (idx < 0) return n
    // Identity-preserve when no actual change — keeps consumers' useEffect /
    // useMemo deps stable and prevents redundant re-renders when callers
    // dispatch a no-op tab switch.
    if (idx === n.activeIndex) return n
    return { ...n, activeIndex: idx }
  })
}

/** Renames an existing panel in place. The replacement ID must be absent. */
export function renamePanel(tree: DockNode, previousId: string, nextId: string): DockNode {
  if (findLeafOfPanel(tree, nextId)) return tree
  return mapNode(tree, node => node.kind === 'leaf' && node.panels.includes(previousId)
    ? { ...node, panels: node.panels.map(id => id === previousId ? nextId : id) }
    : node)
}

/** Insert a new tab after its anchor while retaining the current tab and
 * collapsed state. A missing anchor or an existing tab leaves the tree intact. */
export function insertTabAfter(tree: DockNode, anchorId: string, panelId: string): DockNode {
  const leaf = findLeafOfPanel(tree, anchorId)
  if (!leaf || findLeafOfPanel(tree, panelId)) return tree
  const index = leaf.panels.indexOf(anchorId) + 1
  const panels = [...leaf.panels.slice(0, index), panelId, ...leaf.panels.slice(index)]
  return replaceNode(tree, leaf.id, {
    ...leaf, panels, activeIndex: panels.indexOf(leaf.panels[leaf.activeIndex]),
  })
}

/** Set the collapsed flag of one leaf. */
export function setLeafCollapsed(tree: DockNode, leafId: string, collapsed: boolean): DockNode {
  return mapNode(tree, (n) =>
    n.kind === 'leaf' && n.id === leafId ? { ...n, collapsed } : n
  )
}

// ── Insert / remove panels ───────────────────────────────────────────────────

/**
 * Remove a panel from its current leaf. If the leaf becomes empty, the leaf
 * is removed and its sibling promoted into the parent's slot — keeping the
 * tree compact. Closing the active particle graph returns to the canvas
 * when they share a leaf. Removing a background tab preserves selection.
 */
export function removePanel(tree: DockNode, panelId: string): DockNode {
  // Step 1: drop the panel from its leaf. When the last panel is removed the
  // leaf is left with an empty `panels` array so collapseEmptyLeaves can
  // detect and remove it in step 2.
  const stepOne = mapNode(tree, (n) => {
    if (n.kind !== 'leaf' || !n.panels.includes(panelId)) return n
    const nextPanels = n.panels.filter((p) => p !== panelId)
    const activePanel = n.panels[n.activeIndex]
    const retainedIndex = nextPanels.indexOf(activePanel === 'particleGraph' && activePanel === panelId ? 'canvas' : activePanel)
    return {
      ...n,
      panels: nextPanels,
      activeIndex: retainedIndex < 0 ? Math.max(0, Math.min(n.activeIndex, nextPanels.length - 1)) : retainedIndex,
    }
  })
  // Step 2: collapse empty leaves
  return collapseEmptyLeaves(stepOne)
}

function collapseEmptyLeaves(node: DockNode): DockNode {
  if (node.kind === 'leaf') return node

  const a = collapseEmptyLeaves(node.children[0])
  const b = collapseEmptyLeaves(node.children[1])
  const aEmpty = a.kind === 'leaf' && a.panels.length === 0
  const bEmpty = b.kind === 'leaf' && b.panels.length === 0
  if (aEmpty && bEmpty) {
    // Both empty — return an empty leaf placeholder (parent split will collapse)
    return { kind: 'leaf', id: node.id, panels: [], activeIndex: 0 }
  }
  if (aEmpty) return b
  if (bEmpty) return a
  if (a === node.children[0] && b === node.children[1]) return node
  return { ...node, children: [a, b] }
}

// ── Drop a panel onto an edge of a target leaf ───────────────────────────────

/**
 * Drop a panel onto a target leaf at the given edge.
 *  - 'center' → add as tab to target leaf
 *  - 'left/right' → split horizontally, panel on that side
 *  - 'top/bottom' → split vertically, panel on that side
 */
export function dropPanel(
  tree: DockNode,
  panelId: string,
  targetLeafId: string,
  edge: DockEdge,
): DockNode {
  // First, remove from current location
  const cleaned = removePanel(tree, panelId)

  // Then locate the (possibly relocated/renumbered) target leaf
  const target = findLeaf(cleaned, targetLeafId)
  if (!target) {
    // Target leaf vanished due to collapse — fall back to root-level append
    return appendPanelToFirstLeaf(cleaned, panelId)
  }

  if (edge === 'center') {
    // Add as tab to existing leaf
    return mapNode(cleaned, (n) => {
      if (n.kind !== 'leaf' || n.id !== targetLeafId) return n
      return {
        ...n,
        panels: [...n.panels, panelId],
        activeIndex: n.panels.length,
      }
    })
  }

  // Edge split — wrap target in a split with a new leaf for the dropped panel
  const newLeaf: DockLeaf = {
    kind: 'leaf', id: nextId('leaf'),
    panels: [panelId], activeIndex: 0,
  }
  const direction: DockDirection = (edge === 'left' || edge === 'right') ? 'h' : 'v'
  const newFirst  = (edge === 'left' || edge === 'top')
  const children: [DockNode, DockNode] = newFirst
    ? [newLeaf, target]
    : [target, newLeaf]

  // 50/50 split matches the half-pane the user just saw in the drop overlay
  // (WYSIWYG). They can drag the splitter afterwards for finer control.
  const split: DockSplit = {
    kind: 'split', id: nextId('split'),
    direction, ratio: 0.5,
    children,
  }
  return replaceNode(cleaned, targetLeafId, split)
}

/**
 * Drop a panel onto an OUTER edge of the entire dock — wrapping the existing
 * tree with a new split so the panel spans the full edge (e.g. timeline at
 * the bottom across all top panels, sidebar at full height on the left).
 * New panel takes 30% of the perpendicular axis by default.
 */
export function dropPanelToRoot(
  tree: DockNode,
  panelId: string,
  edge: 'left' | 'right' | 'top' | 'bottom',
): DockNode {
  const cleaned = removePanel(tree, panelId)

  const newLeaf: DockLeaf = {
    kind: 'leaf', id: nextId('leaf'),
    panels: [panelId], activeIndex: 0,
  }

  // Edge case: removing the only panel left the tree as an empty leaf
  if (cleaned.kind === 'leaf' && cleaned.panels.length === 0) {
    return newLeaf
  }

  const direction: DockDirection = (edge === 'left' || edge === 'right') ? 'h' : 'v'
  const newFirst  = (edge === 'left' || edge === 'top')
  const children: [DockNode, DockNode] = newFirst
    ? [newLeaf, cleaned]
    : [cleaned, newLeaf]

  return {
    kind: 'split', id: nextId('split'),
    direction,
    // ratio = first-child size as fraction. New panel always lands ~30%.
    ratio: newFirst ? 0.3 : 0.7,
    children,
  }
}

function appendPanelToFirstLeaf(tree: DockNode, panelId: string): DockNode {
  let inserted = false
  return mapNode(tree, (n) => {
    if (inserted) return n
    if (n.kind !== 'leaf') return n
    inserted = true
    return { ...n, panels: [...n.panels, panelId], activeIndex: n.panels.length }
  })
}

// ── Resize a split's ratio ───────────────────────────────────────────────────

export function setSplitRatio(tree: DockNode, splitId: string, ratio: number): DockNode {
  const clamped = Math.max(0.1, Math.min(0.9, ratio))
  return mapNode(tree, (n) =>
    n.kind === 'split' && n.id === splitId ? { ...n, ratio: clamped } : n
  )
}

// ── Validation ───────────────────────────────────────────────────────────────

/**
 * Validates persisted dock structure against the registered panel ids.
 * Registered panels may be absent: users can close panels, and new panels must
 * not discard an existing arrangement. Rejects duplicate/unknown panels, invalid
 * node ids, tab indices and split geometry. Does not mutate the saved tree.
 */
export function isValidLayout(node: DockNode, expectedPanels: Set<string>): boolean {
  const seen = new Set<string>()
  const nodeIds = new Set<string>()
  let invalid = false

  function walk(n: DockNode) {
    if (invalid) return
    if (!n || typeof n !== 'object' || !('kind' in n)) { invalid = true; return }
    if (typeof n.id !== 'string' || !n.id || nodeIds.has(n.id)) { invalid = true; return }
    nodeIds.add(n.id)
    if (n.kind === 'leaf') {
      if (!Array.isArray(n.panels)) { invalid = true; return }
      if (!Number.isInteger(n.activeIndex) || n.activeIndex < 0
        || n.activeIndex >= Math.max(1, n.panels.length)
        || (n.collapsed !== undefined && typeof n.collapsed !== 'boolean')) { invalid = true; return }
      for (const p of n.panels) {
        if (typeof p !== 'string') { invalid = true; return }
        if (seen.has(p))            { invalid = true; return }
        if (!expectedPanels.has(p)) { invalid = true; return }
        seen.add(p)
      }
      return
    }
    if (n.kind === 'split') {
      if (!Array.isArray(n.children) || n.children.length !== 2) { invalid = true; return }
      if (!['h', 'v'].includes(n.direction) || !Number.isFinite(n.ratio)
        || n.ratio < 0 || n.ratio > 1) { invalid = true; return }
      walk(n.children[0]); walk(n.children[1])
      return
    }
    invalid = true
  }
  walk(node)
  return !invalid
}

// ── Default layout ───────────────────────────────────────────────────────────

/**
 * Opens a panel without duplicating it. An existing tab is selected and its
 * leaf expanded. A missing panel joins nearPanelId's leaf when available,
 * otherwise the first leaf; that leaf is expanded.
 * if no leaf exists a minimal single-leaf tree is returned. Input is immutable.
 */
export function addPanelToLayout(tree: DockNode, panelId: string, nearPanelId?: string): DockNode {
  const existing = findLeafOfPanel(tree, panelId)
  if (existing) {
    const selected = setActiveTab(tree, existing.id, panelId)
    return existing.collapsed ? setLeafCollapsed(selected, existing.id, false) : selected
  }
  const preferred = nearPanelId ? findLeafOfPanel(tree, nearPanelId) : null
  let inserted = false
  const result = mapNode(tree, (n) => {
    if (inserted) return n
    if (n.kind !== 'leaf') return n
    if (preferred && n.id !== preferred.id) return n
    inserted = true
    return { ...n, panels: [...n.panels, panelId], activeIndex: n.panels.length, collapsed: false }
  })
  if (inserted) return result
  // Tree had no leaves — return single leaf with the panel
  return { kind: 'leaf', id: nextId('leaf'), panels: [panelId], activeIndex: 0 }
}

/** Desktop Graphics gives more height to the canvas while retaining Layer
 * Timeline. The web layout keeps its pre-existing Layers placement. */
export function defaultLayout({ assetsOnLeft = false, graphics = false, preset = 'default' }: {
  assetsOnLeft?: boolean; graphics?: boolean; preset?: 'default' | 'animation'
} = {}): DockNode {
  const animation: DockSplit = {
    kind: 'split', id: 'root',
    direction: 'v', ratio: preset === 'animation' ? 0.52 : assetsOnLeft && !graphics ? 0.53 : 0.65,
    children: [
      // Top row: layers | canvas | properties
      {
        kind: 'split', id: 'top',
        direction: 'h', ratio: 0.18,
        children: [
          { kind: 'leaf', id: 'layers-leaf', panels: assetsOnLeft ? ['sceneExplorer', 'projectTree'] : ['layers', 'sceneExplorer'], activeIndex: 0 },
          {
            kind: 'split', id: 'mid',
            direction: 'h', ratio: 0.72,
            children: [
              { kind: 'leaf', id: 'canvas-leaf',     panels: ['canvas', 'stateMachine'], activeIndex: 0 },
              {
                kind: 'leaf', id: 'properties-leaf',
                panels: assetsOnLeft
                  ? [...(preset === 'animation' ? ['motionKeys', 'curveModifiers'] : []), 'properties', 'geometryEdit', 'destruction']
                  : ['properties', 'geometryEdit', 'physicsSimulations', 'destruction', 'jobsBake', 'resourceMonitor', 'particles', 'assets', 'parameters', 'events', 'motionBinding', 'wiring', 'selection', 'runtimePreview'],
                activeIndex: 0,
              },
            ],
          },
        ],
      },
      // Bottom: timeline
      { kind: 'leaf', id: 'timeline-leaf', panels: ['timeline', 'curveEditor', 'dopeSheet'], activeIndex: 0 },
    ],
  }
  return graphics && !assetsOnLeft ? animation.children[0] : animation
}
