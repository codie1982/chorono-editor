'use client'
import type { SplineEditController } from './useSplineEditSelection'
import { SPLINE_EDIT_MODES } from './buildSplineEditModeMenu'
import { EditIconButton } from '../editorGeometry/EditIconButton'
import { SplineToolIcon } from './tools/SplineToolIcon'

/** Shared Point/Edge/Object toggles. Clicking the pressed mode exits to layer
 * tools; another mode switches the existing edit session without touching source
 * or history. Pressed state, mode name and exit hint do not rely on color alone. */
export function SplineModeControls({ controller, disabled = false, editActive = controller.active, onExit }: {
  controller: SplineEditController; disabled?: boolean; editActive?: boolean; onExit?(): void
}) {
  const exit = onExit ?? controller.exit
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <span role="status" aria-live="polite" className={controller.active ? 'font-semibold text-orange-200' : 'text-gray-400'}>
        {controller.active ? `Editing · ${SPLINE_EDIT_MODES.find(item => item.mode === controller.mode)?.label}` : 'Layer mode'}
      </span>
      {editActive && <EditIconButton label={onExit ? 'Exit Edit Mode' : 'Done'} icon={<SplineToolIcon glyph="exit" />} onClick={exit} />}
    </div>
    <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Spline selection mode">
    {SPLINE_EDIT_MODES.map(({ mode, label }, index) => <EditIconButton key={mode} disabled={disabled}
      label={`Spline ${mode} mode`}
      hint={controller.active && controller.mode === mode ? 'Click the active mode again to return to layer tools.' : `${label} selection · ${index + 1}`}
      icon={<SplineToolIcon glyph={mode} />}
      aria-keyshortcuts={String(index + 1)} aria-pressed={controller.active && controller.mode === mode} className="w-full"
      onClick={() => controller.active && controller.mode === mode ? exit() : controller.enter(mode)} />)}
    </div>
  </div>
}
