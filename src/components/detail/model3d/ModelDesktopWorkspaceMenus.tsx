'use client'

import { DesktopMenuSlot, editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import { polyModifierRegistry } from '@/lib/model3d/modeling/stack/polyModifiers'
import type { ModelAnimationView } from '../ModelContentTimeline'
import type { ModelWorkspace } from './modelWorkspaces'
import type { ModelingToolboxEdge } from './modelPanelLayout'
import { MODEL_OBJECT_ARRAY_LABEL, type ModelObjectArrayEntry } from './ModelObjectArrayTool'

export interface ModelPanelRequest {
  panel: string
  dockEdge?: ModelingToolboxEdge
  /** Prefer a native window for a tool without a dock placement. */
  native?: boolean
  float?: boolean
  animationView?: ModelAnimationView
}

const modifierChoices = polyModifierRegistry.list()
const categories = Array.from(new Set(modifierChoices.map(item => item.category)))

/** Routes 3D application menus to the same workspaces and stack operations
 * as the scene tabs. The dock owns visibility, including detached windows. */
export function ModelDesktopWorkspaceMenus({ open, editMesh, inspectModifiers, addModifier, blocked, meshDisabled, addDisabled, objectArray, openWires, openLookAt }: {
  open(workspace: ModelWorkspace, panel: string, animationView?: ModelAnimationView): void
  openWires(): void
  openLookAt(): void
  editMesh(): void
  inspectModifiers(): void
  addModifier(type: string): void
  blocked: boolean
  meshDisabled: boolean
  addDisabled: boolean
  objectArray?: ModelObjectArrayEntry
}) {
  const route = (label: string, workspace: ModelWorkspace, panel: string, animationView?: ModelAnimationView) =>
    editorMenuAction(label, () => open(workspace, panel, animationView), blocked)
  return <>
    <DesktopMenuSlot name="Modifiers" sections={[{ label: 'Mesh Editing', items: [
      editorMenuAction('Modifier Stack', inspectModifiers, meshDisabled),
      editorMenuAction('Edit Mesh', editMesh, meshDisabled),
      route('UV Editor', 'uv', 'atlas'),
    ] }, ...categories.map(label => ({ label, items: modifierChoices.filter(item => item.category === label)
      .map(item => item.type === 'array' && objectArray
        ? editorMenuAction(MODEL_OBJECT_ARRAY_LABEL, objectArray.open, objectArray.disabled)
        : editorMenuAction(item.type === 'array' ? 'Mesh Array' : item.label, () => addModifier(item.type), addDisabled)) }))]} />
    <DesktopMenuSlot name="Animation" sections={[
      { label: 'Clips & Keyframes', items: [route('3D Timeline', 'animation', 'timeline', 'timeline')] },
      { label: 'Rigging', items: [route('Rig Setup', 'rig', 'properties'), route('Skeleton', 'rig', 'skeleton')] },
    ]} />
    <DesktopMenuSlot name="Graph Editors" sections={[{ label: 'Animation Tracks', items: [
      route('Curve Editor', 'animation', 'timeline', 'curve'),
      route('Dope Sheet', 'animation', 'timeline', 'dope'),
    ] }, { label: 'Scene Drivers', items: [
      editorMenuAction('Look At', openLookAt, blocked),
      editorMenuAction('Wire Parameters', openWires, blocked),
    ] }]} />
    <DesktopMenuSlot name="Rendering" sections={[
      { label: 'Scene Output', items: [route('Render Settings', 'render', 'properties'), route('Render View', 'render', 'viewport'),
        route('3D Export', 'export', 'properties')] },
      { label: 'Materials & Textures', items: [route('Material Editor', 'material', 'material-graph'),
        route('Material Library', 'material', 'materials'), route('Texture Preview', 'uv', 'texture-image')] },
    ]} />
  </>
}
