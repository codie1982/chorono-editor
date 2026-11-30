import type { DockNode } from './types'
import { addPanelToLayout, defaultLayout, dropPanelToRoot, findLeafOfPanel, insertTabAfter, removePanel, renamePanel, setActiveTab, setLeafCollapsed } from './layoutOps'

/** Rename Spline Modeling to Edit and retire Snap/Shortcuts without resetting a valid custom
 * layout. Existing removal collapses only emptied leaves; other panel IDs,
 * placement/ratios and closed panels are retained. UI preference only: no scene,
 * selection or history migration. Reapplying is identity-preserving. */
export function migrateDockLayout(tree: DockNode): DockNode {
  let result = renamePanel(tree, 'splineModeling', 'geometryEdit')
  result = renamePanel(result, 'splineTools', 'geometryEdit')
  for (const id of ['snap', 'shortcuts', 'splineModeling', 'splineTools']) {
    const leaf = findLeafOfPanel(result, id)
    if (!leaf) continue
    const selected = leaf.panels[leaf.activeIndex]
    result = removePanel(result, id)
    const retained = selected !== id ? findLeafOfPanel(result, selected) : undefined
    if (retained) result = setActiveTab(result, retained.id, selected)
  }
  if (result !== tree && result.kind === 'leaf' && !result.panels.length) return defaultLayout()
  return result
}

/** Retire the desktop Layers panel without discarding a saved dock tree.
 * The former Layers slot becomes Scene Explorer and Project is kept beside
 * it when missing. The first migration adds the Timeline to legacy Graphics.
 * Add the dedicated Modifiers tab next to the retained Edit tab when available. */
export function migrateDesktopLayerDock(tree: DockNode): DockNode {
  tree = insertTabAfter(tree, 'geometryEdit', 'geometryModifiers')
  const old = findLeafOfPanel(tree, 'layers')
  if (!old) return tree
  const wasActive = old.panels[old.activeIndex] === 'layers'
  const explorer = findLeafOfPanel(tree, 'sceneExplorer')
  let result = explorer ? removePanel(tree, 'layers') : renamePanel(tree, 'layers', 'sceneExplorer')
  const home = findLeafOfPanel(result, 'sceneExplorer')
  const active = wasActive ? 'sceneExplorer' : home?.panels[home.activeIndex]
  if (!findLeafOfPanel(result, 'projectTree')) result = addPanelToLayout(result, 'projectTree', 'sceneExplorer')
  if (home && active) result = setActiveTab(result, home.id, active)
  if (home?.collapsed) result = setLeafCollapsed(result, home.id, true)
  return findLeafOfPanel(result, 'timeline') ? result : dropPanelToRoot(result, 'timeline', 'bottom')
}
