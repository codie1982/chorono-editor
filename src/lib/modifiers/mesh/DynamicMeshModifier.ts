import { Modifier } from '../Modifier'
import type { GeometryModifierDescriptor, ModifierContext, ModifierGeometry } from '../geometryTypes'
import { DYNAMIC_MESH_MODIFIER, readDynamicMeshSettings } from '../../mesh2d/surfaceMask/dynamicMask'

/** Projects the authored binding through the geometry stack. The document's
 * SurfaceMaskController owns bake work and renders its published asset. */
export class DynamicMeshModifier extends Modifier<ModifierGeometry, ModifierContext, GeometryModifierDescriptor> {
  static readonly descriptor: GeometryModifierDescriptor = {
    type: DYNAMIC_MESH_MODIFIER, label: 'Dynamic Mesh', category: 'mesh', addable: true,
    inputs: ['mesh2d'], output: 'mesh2d', preservesSourceEditing: true, fields: [],
  }
  static defaults() { return { targets: [], startMs: 0, endMs: 0, resolution: 256 } }
  readonly descriptor = DynamicMeshModifier.descriptor
  validate(): void { readDynamicMeshSettings({ id: this.id, settings: this.settings }) }
  protected evaluate(input: ModifierGeometry): ModifierGeometry {
    if (input.kind !== 'mesh2d') throw new Error('Dynamic Mesh requires Mesh2D.')
    const binding = readDynamicMeshSettings({ id: this.id, settings: this.settings })
    return { kind: 'mesh2d', mesh: { ...input.mesh, dynamicMasks: [...(input.mesh.dynamicMasks ?? []), binding] } }
  }
}
