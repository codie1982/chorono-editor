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
  const label = MODEL_VIEW_LABELS[view]
  return <div className="absolute inset-x-1 top-1 z-30 [&_button]:flex [&_button]:w-full [&_button]:items-center [&_button]:gap-2 [&_button]:bg-gray-950/85">
    <DropdownButton label={label} ariaLabel={`Rig preview ${index} view, ${label}`}
      triggerContent={<><span className="text-slate-300">{index}</span><span className="min-w-0 flex-1 truncate text-left">{label}</span>
        <WelcomeIcon name="chevron" size={12} style={{ transform: 'rotate(90deg)' }} /></>}
      appearance="desktop-tool" toolDockEdge="top"
      sections={[{ label: 'View orientation', items: rigViewChoices.map(preset => ({
        kind: 'action' as const, label: MODEL_VIEW_LABELS[preset], current: view === preset, onSelect: () => onView(preset),
      })) }]} />
  </div>
}
