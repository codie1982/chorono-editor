import type { Layer } from '../../types'
import { DYNAMIC_MESH_MODIFIER, readDynamicMeshSettings, type DynamicMeshBinding } from './dynamicMask'

/** Remap editable target references when cloning a selection. Existing
 * baked data is an immutable UV artifact shared by clones until a new bake. */
export function remapDynamicMeshReferences(layer: Layer, remap: (id: string) => string): Layer {
  const remapTargets = (targets: DynamicMeshBinding['recipe']['targets']) => targets.map(target => ({ ...target, layerId: remap(target.layerId) }))
  const remapMasks = (bindings: readonly DynamicMeshBinding[]) => bindings.map(binding => ({
    ...binding, recipe: { ...binding.recipe, targets: remapTargets(binding.recipe.targets) },
  }))
  const stack = layer.modifierStack
  const source = stack?.source.kind === 'mesh2d' && stack.source.mesh.dynamicMasks?.length
    ? { ...stack.source, mesh: { ...stack.source.mesh, dynamicMasks: remapMasks(stack.source.mesh.dynamicMasks) } } : stack?.source
  const modifiers = stack?.modifiers.some(row => row.type === DYNAMIC_MESH_MODIFIER) ? stack.modifiers.map(row => row.type !== DYNAMIC_MESH_MODIFIER ? row : ({
    ...row, settings: { ...row.settings, targets: remapTargets(readDynamicMeshSettings(row).recipe.targets) },
  })) : stack?.modifiers
  const result = layer.mesh2d?.dynamicMasks?.length ? {
    ...layer, mesh2d: { ...layer.mesh2d, dynamicMasks: remapMasks(layer.mesh2d.dynamicMasks) },
  } : layer
  return stack && source && modifiers && (source !== stack.source || modifiers !== stack.modifiers)
    ? { ...result, modifierStack: { ...stack, source, modifiers } }
    : result
}
