import { describe, expect, it } from 'vitest'
import { findLeafOfPanel, removePanel } from '@/components/dock/layoutOps'
import type { DockNode } from '@/components/dock/types'
import { createModelPanelLayout, findMaterialPair, MATERIAL_PREVIEW_RATIO, migrateMaterialDock, migrateSimulationDock, modelPanelOrder, readModelAnimationLayout } from './modelPanelLayout'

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

describe('3D Animation layout presets', () => {
  it('docks Timeline or Dope Sheet below the viewport and curves beside it', () => {
    const timeline = createModelPanelLayout('animation')
    const dope = createModelPanelLayout('animation', 'dope')
    expect(timeline).toMatchObject({ direction: 'v', children: [{}, { panels: ['timeline'] }] })
    expect(dope).toEqual(timeline)
    const curve = createModelPanelLayout('animation', 'curve')
    const combined = createModelPanelLayout('animation', 'combined')
    expect(curve).toMatchObject({ direction: 'h', children: [{}, { children: [
      { direction: 'h', children: [{ panels: ['viewport'] }, { panels: ['timeline'] }] }, {},
    ] }] })
    expect(combined).toMatchObject({ direction: 'v', children: [{}, { panels: ['timeline'] }] })
    expect(findLeafOfPanel(combined, 'curve-editor')).toMatchObject({ panels: ['curve-editor'] })
  })

  it('keeps Rig setup separate and falls back safely for older view preferences', () => {
    const rig = createModelPanelLayout('rig')
    expect(findLeafOfPanel(rig, 'skeleton')).toMatchObject({ panels: ['skeleton', 'explorer'] })
    expect(findLeafOfPanel(rig, 'timeline')).toBeNull()
    expect(readModelAnimationLayout('combined')).toBe('combined')
    expect(readModelAnimationLayout('toString')).toBe('timeline')
    expect(readModelAnimationLayout(null)).toBe('timeline')
  })
})

describe('3D Simulation workspace docks', () => {
  it('keeps the particle graph in its own workspace and shares Jobs & Bake', () => {
    const particles = createModelPanelLayout('simulation')
    expect(findLeafOfPanel(particles, 'simulation-graph')?.panels).toEqual(['simulation-graph', 'simulation-bake'])
    expect(modelPanelOrder('simulation')).not.toContain('simulation-systems')
    for (const task of ['cloth', 'rigid'] as const) {
      const layout = createModelPanelLayout('simulation', 'timeline', task)
      expect(findLeafOfPanel(layout, 'simulation-graph')).toBeNull()
      expect(findLeafOfPanel(layout, 'simulation-bake')?.panels).toEqual(['properties', 'simulation-bake'])
      expect(modelPanelOrder('simulation', 'timeline', task)).not.toContain('simulation-graph')
    }
  })

  it('removes the saved Systems shelf without changing adjacent dock ratios', () => {
    const layout = createModelPanelLayout('simulation')
    expect(layout.kind).toBe('split')
    if (layout.kind !== 'split') throw new Error('Expected the simulation dock to have a sidebar.')
    const [explorer, stage] = layout.children
    const saved: DockNode = { ...layout, ratio: .24, children: [
      { kind: 'split', id: 'simulation-shelves', direction: 'v', ratio: .52, children: [
        explorer, { kind: 'leaf', id: 'model-systems', panels: ['simulation-systems'], activeIndex: 0 },
      ] },
      stage,
    ] }
    expect(migrateSimulationDock(saved)).toEqual({ ...layout, ratio: .24 })
  })
})
