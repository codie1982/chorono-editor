import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import type { PrimitiveMaterialAsset } from '@/lib/model3d/modeling/poly/primitiveMaterialSlots'
import type { ModelingContextControls } from './ModelingViewportControls'

export type FaceMaterialAction = { kind: 'surface' | 'new' } | { kind: 'assign'; id: string }

/** Expose commands owned by the Modeling draft. Component modes require an
 * active edit session and material commands require selected polygon faces.
 * Callbacks retain the editor's eligibility, history and validation rules. */
export function modelingToolSections(context: ModelingContextControls, selection: PolyEditSelection | null,
  materials: Readonly<Record<string, PrimitiveMaterialAsset>> | undefined, onFaceMaterial: (action: FaceMaterialAction) => void): ToolbarMenuSection[] {
  return [
    { label: 'Modeling Mode', items: [
      { ...editorMenuAction('Object Mode', () => context.onEdit(false), context.editingLocked), current: !selection },
      { ...editorMenuAction('Edit Mesh', () => { if (!selection) context.onEdit(true) }, context.editingLocked || !!context.unavailable), current: !!selection, disabledReason: context.unavailable },
    ] },
    ...(selection ? [{ label: 'Mesh Components', items: [
      ...meshModeShortcuts.map(({ mode, label, key }) => ({
        ...editorMenuAction(label, () => context.onSelectComponent(mode), context.editingLocked),
        current: selection.mode === mode, shortcut: key,
      })),
      { ...editorMenuAction('Object within Edit Mesh', () => context.onSelectComponent('object'), context.editingLocked),
        current: selection.mode === 'object' },
    ] }] : []),
    ...(selection?.mode === 'polygon' && selection.ids.length ? [{ label: 'Face Material', items: [
      editorMenuAction('Use Object Surface', () => onFaceMaterial({ kind: 'surface' })),
      editorMenuAction('New Face Material', () => onFaceMaterial({ kind: 'new' })),
      ...Object.entries(materials ?? {}).map(([id, material]) => ({
        ...editorMenuAction(`Assign ${material.name}`, () => onFaceMaterial({ kind: 'assign', id })), id,
      })),
    ] }] : []),
  ]
}
