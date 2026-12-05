'use client'

import DropdownButton from '@/components/TopToolbar/DropdownButton'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { MODEL_VIEW_LABELS, type ModelViewPreset } from '@/lib/model3d/inspection/viewPresets'
import { AXIS_VIEW_PRESETS, type ModelViewportPanePreferences } from '../modelViewportPreferences'

const rigViewChoices: readonly ModelViewPreset[] = [...AXIS_VIEW_PRESETS, 'perspective', 'isometric']

/** Choose a view for one thumbnail. The portal menu remains usable in compact
 * panes. The canvas separately copies its current view to the main viewport. */
export function ModelRigViewportMenu({ pane, index, onView }: {
  pane: ModelViewportPanePreferences; index: number; onView(preset: ModelViewPreset): void
}) {
  const view = pane.preset ?? pane.camera.projection
  return <div className="absolute right-1 top-1 z-30">
    <DropdownButton label="View" ariaLabel={`Rig preview ${index} orientation`} triggerContent={<WelcomeIcon name="viewport" size={16} />}
      appearance="desktop-tool" toolDockEdge="right"
      sections={[{ label: MODEL_VIEW_LABELS[view], items: rigViewChoices.map(preset => ({
        kind: 'action' as const, label: MODEL_VIEW_LABELS[preset], current: view === preset, onSelect: () => onView(preset),
      })) }]} />
  </div>
}
