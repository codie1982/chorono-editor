import { meshModeShortcuts } from './editModeShortcuts'
import type { ShortcutDefinition } from '../../../shortcuts/ShortcutDefinition'

export type MeshDragKind = 'extrude-face' | 'bevel-face' | 'chamfer-edges' | 'fillet-edges'
interface MeshModifiers { metaKey: boolean; shiftKey: boolean; ctrlKey: boolean; altKey: boolean }

/** Contextual mesh inputs override camera navigation only on eligible selected
 * components in Select mode. Numeric previews consume the arrow shortcuts. */
export const modelMeshShortcutDefinitions: ShortcutDefinition[] = [
  ...meshModeShortcuts.map(({ mode, label, key }): ShortcutDefinition => ({
    id: `model3d.mesh.mode.${mode}`, label: `Select ${label} mode`, contexts: ['model3d'], binding: { type: 'keyboard', key },
  })),
  { id: 'model3d.mesh.ringLoop', label: 'Select Edge Ring or Loop', description: 'Click the second edge after selecting a starting edge.',
    contexts: ['model3d'], binding: { type: 'gesture', gesture: 'click', button: 'left', modifiers: ['shift'] } },
  { id: 'model3d.mesh.connect', label: 'Connect selected edges', description: 'Edge mode, opposite quad edges or an edge ring.', contexts: ['model3dEdge'], binding: { type: 'keyboard', key: 'c', shift: true } },
  { id: 'model3d.mesh.increase', label: 'Increase edge tool value', description: 'With an active edge preview, adjust Connect count, Chamfer width or Fillet segments.', contexts: ['model3d'], binding: { type: 'keyboard', key: 'arrowup' } },
  { id: 'model3d.mesh.decrease', label: 'Decrease edge tool value', description: 'With an active edge preview, adjust Connect count, Chamfer width or Fillet segments.', contexts: ['model3d'], binding: { type: 'keyboard', key: 'arrowdown' } },
  { id: 'model3d.mesh.chamfer', label: 'Chamfer selected edges', description: 'Begin over a selected edge in Edge mode. Elsewhere Command drag orbits.', contexts: ['model3d'], binding: { type: 'gesture', gesture: 'drag', button: 'left', modifiers: ['meta'] } },
  { id: 'model3d.mesh.fillet', label: 'Fillet selected edges', description: 'Begin over a selected edge in Edge mode. A short Shift click still selects.', contexts: ['model3d'], binding: { type: 'gesture', gesture: 'drag', button: 'left', modifiers: ['shift'] } },
  { id: 'model3d.mesh.extrude', label: 'Extrude selected face', description: 'Begin over the selected face in Face mode. Elsewhere Shift drag pans.', contexts: ['model3d'], binding: { type: 'gesture', gesture: 'drag', button: 'left', modifiers: ['shift'] } },
  { id: 'model3d.mesh.bevel', label: 'Bevel selected face', description: 'Begin over the selected face. Drag for height, then move for cap scale. Click to apply.', contexts: ['model3d'], binding: { type: 'gesture', gesture: 'drag', button: 'left', modifiers: ['meta'] } },
  { id: 'model3d.mesh.edgeWheel', label: 'Adjust active edge preview value', description: 'During the edge preview, adjust Connect count, Chamfer width or Fillet segments.', contexts: ['model3d'], binding: { type: 'gesture', gesture: 'scroll' } },
]

const gestures: readonly { mode: string; tool: MeshDragKind; id: string }[] = [
  { mode: 'edge', tool: 'chamfer-edges', id: 'model3d.mesh.chamfer' },
  { mode: 'edge', tool: 'fillet-edges', id: 'model3d.mesh.fillet' },
  { mode: 'polygon', tool: 'extrude-face', id: 'model3d.mesh.extrude' },
  { mode: 'polygon', tool: 'bevel-face', id: 'model3d.mesh.bevel' },
]

/** Match the logical platform accelerator and preserve unrelated camera chords. */
export function matchesMeshGesture(definition: ShortcutDefinition | undefined, gesture: 'drag' | 'scroll',
  event: MeshModifiers & { button?: number }): boolean {
  const binding = definition?.binding
  if (binding?.type !== 'gesture' || binding.gesture !== gesture) return false
  if (gesture === 'drag' && binding.button && ['left', 'middle', 'right'][event.button ?? -1] !== binding.button) return false
  const expected = binding.modifiers ?? []
  const meta = expected.includes('meta'), ctrl = expected.includes('ctrl')
  const primary = meta && !ctrl ? event.metaKey || event.ctrlKey : event.metaKey === meta && event.ctrlKey === ctrl
  return primary && event.shiftKey === expected.includes('shift') && event.altKey === expected.includes('alt')
}

/** Determine the candidate tool using the registered chord and current mode.
 * The viewport decides if an editable selected component exists at the hit. */
export function resolveMeshDrag(mode: string, event: MeshModifiers & { button: number }, lookup: (id: string) => ShortcutDefinition | undefined) {
  return gestures.find(entry => entry.mode === mode && matchesMeshGesture(lookup(entry.id), 'drag', event))?.tool
}

/** Match the Edge Ring/Loop chord independently of the ordinary selection toggle. */
export function isModelRingLoopModifier(event: Pick<MouseEvent, 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'>): boolean {
  const binding = modelMeshShortcutDefinitions.find(item => item.id === 'model3d.mesh.ringLoop')?.binding
  return binding?.type === 'gesture' && !!binding.modifiers?.includes('shift') === event.shiftKey &&
    !!binding.modifiers?.includes('meta') === event.metaKey && !!binding.modifiers?.includes('ctrl') === event.ctrlKey &&
    !!binding.modifiers?.includes('alt') === event.altKey
}
