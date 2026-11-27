import { describe, expect, it } from 'vitest'
import { findLeafOfPanel, removePanel } from '@/components/dock/layoutOps'
import type { DockNode } from '@/components/dock/types'
import { createModelPanelLayout, findMaterialPair, MATERIAL_PREVIEW_RATIO, migrateMaterialDock } from './modelPanelLayout'

describe('Material viewport and editor layout', () => {
  it('opens the graph in a horizontal pair immediately to the right of the viewport', () => {
    const layout = createModelPanelLayout('material')
    const pair = findMaterialPair(layout)!
    expect(pair.direction).toBe('h')
    expect(pair.ratio).toBe(MATERIAL_PREVIEW_RATIO)
    expect(pair.children[0]).toBe(findLeafOfPanel(layout, 'viewport'))
    expect(pair.children[1]).toBe(findLeafOfPanel(layout, 'material-graph'))
  })

  it('moves a saved bottom graph beside the viewport and keeps the other panels', () => {
    const top = removePanel(createModelPanelLayout('material'), 'material-graph')
    const saved: DockNode = { kind: 'split', id: 'old-material', direction: 'v', ratio: .61,
      children: [top, { kind: 'leaf', id: 'bottom', panels: ['material-graph'], activeIndex: 0 }] }
    const migrated = migrateMaterialDock(saved)
    expect(findMaterialPair(migrated)?.children[1]).toBe(findLeafOfPanel(migrated, 'material-graph'))
    expect(findLeafOfPanel(migrated, 'explorer')).toBe(findLeafOfPanel(top, 'explorer'))
    expect(findLeafOfPanel(migrated, 'properties')).toBe(findLeafOfPanel(top, 'properties'))
    expect(migrateMaterialDock(migrated)).toBe(migrated)
  })
})
