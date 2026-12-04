import { regenerateStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import type { Layer, Vec2 } from '../../types'
import type { StructuredGridMesh2DSource } from '../../types/mesh2d'
import { assertPlacementCoordinates, closedPlacementBox, positiveDimension } from './placementBox'
import { canPlaceShape, placeShapeInGesture, type ShapePlacementOptions } from './shapePlacement'

/** Drag placement is for native primitive and root structured-grid templates.
 * Derived meshes keep their conversion workflows and authored bindings.
 */
export function canPlaceLayer(layer: Layer): boolean {
  return canPlaceShape(layer) || gridRecipe(layer) !== undefined
}

/**
 * Places one fresh registry layer in composition pixels using the closed
 * placement box or the shape's existing segment policy. Grids regenerate at
 * dragged dimensions with their original connectivity and UV recipe, keeping
 * unit scale and a centered pivot. Click retains the native default geometry.
 * The input is never mutated. Invalid coordinates or templates throw before
 * the caller can append a layer or commit history.
 */
export function placeLayerInGesture(template: Layer, start: Vec2, end: Vec2,
  options: ShapePlacementOptions = {}): Layer {
  if (canPlaceShape(template)) return placeShapeInGesture(template, start, end, options)

  const source = gridRecipe(template)
  if (!source) throw new Error('Placement requires a root structured-grid or primitive template')
  assertPlacementCoordinates(start, end)
  const { x, y, width, height } = closedPlacementBox(start, end, source, options.useDefaultSize, options.constrain)
  const grid = options.useDefaultSize
    ? template
    : regenerateStructuredGridMesh2DLayer(template, { ...source, width, height })
  return { ...grid, size: { width, height }, transform: { ...grid.transform, x, y, scaleX: 1, scaleY: 1, rotationDeg: 0,
    anchorX: width / 2, anchorY: height / 2 } }
}

/** Only unbound grids can be used as native pointer-placement templates. */
function gridRecipe(layer: Layer): StructuredGridMesh2DSource | undefined {
  const mesh = layer.mesh2d
  if (layer.type !== 'mesh2d' || layer.parentId || layer.modifierStack || mesh?.source.kind !== 'structuredGrid'
      || mesh.skin || mesh.deformation || mesh.pins?.vertexIds.length || mesh.spatial
      || !positiveDimension(mesh.source.width) || !positiveDimension(mesh.source.height)) return undefined
  return mesh.source
}
