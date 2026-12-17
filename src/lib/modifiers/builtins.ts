import { LatticeModifier } from './mesh/LatticeModifier'
import { MeshSpatialBendModifier,MeshSpatialTwistModifier } from './mesh/MeshSpatialModifier'
import { ModifierRegistry } from './ModifierRegistry'
import type { ModifierContext, ModifierGeometry, GeometryModifierDescriptor } from './geometryTypes'

export type GeometryModifierRegistry = ModifierRegistry<ModifierGeometry, ModifierContext, GeometryModifierDescriptor>
import { ConvertSplineModifier } from './conversion/ConvertSplineModifier'
import { ConvertMeshModifier } from './conversion/ConvertMeshModifier'
import { OffsetModifier } from './spline/OffsetModifier'
import { OutlineModifier } from './spline/OutlineModifier'
import { ChamferModifier } from './spline/ChamferModifier'
import { FilletModifier } from './spline/FilletModifier'
import { planarMeshModifiers } from './mesh/PlanarMeshModifier'
import { SmoothModifier } from './mesh/SmoothModifier'
import { SubdivisionModifier } from './mesh/SubdivisionModifier'
import { MeshTransformModifier } from './mesh/MeshTransformModifier'
import { DynamicMeshModifier } from './mesh/DynamicMeshModifier'
import { MeshDeformationModifier } from './mesh/MeshDeformationModifier'
import { MeshUVMapModifier } from './mesh/MeshUVMapModifier'
import { OffsetPathModifier } from './spline/OffsetPathModifier'
import { RoundCornersModifier } from './spline/RoundCornersModifier'
import { PathSimplifyModifier } from './spline/PathSimplifyModifier'
import { PathSmoothingModifier } from './spline/PathSmoothingModifier'
import { PathResampleModifier } from './spline/PathResampleModifier'
import { ZigZagModifier } from './spline/ZigZagModifier'
import { NoiseModifier } from './spline/NoiseModifier'
import { PuckerBloatModifier } from './spline/PuckerBloatModifier'
import { LiveOutlineModifier } from './spline/LiveOutlineModifier'
import { StrokeToPathModifier } from './spline/StrokeToPathModifier'
import { SplineRepeaterModifier } from './spline/SplineRepeaterModifier'

/** Composition root for the built-in strategies. Algorithms are not selected
 * by evaluator/UI switch statements; class registrations own defaults/schema. */
export function createGeometryModifierRegistry(): GeometryModifierRegistry {
  const registry = new ModifierRegistry<ModifierGeometry, ModifierContext, GeometryModifierDescriptor>()
  for (const implementation of [ConvertSplineModifier, ConvertMeshModifier, OffsetModifier, OutlineModifier,
    ChamferModifier, FilletModifier, LatticeModifier, SmoothModifier, SubdivisionModifier, MeshTransformModifier, MeshDeformationModifier, DynamicMeshModifier, MeshSpatialBendModifier, MeshSpatialTwistModifier, MeshUVMapModifier,
    OffsetPathModifier, RoundCornersModifier, PathSimplifyModifier, PathSmoothingModifier,
    PathResampleModifier, ZigZagModifier, NoiseModifier, PuckerBloatModifier, SplineRepeaterModifier, StrokeToPathModifier, LiveOutlineModifier]) {
    registry.register({ descriptor: implementation.descriptor, create: record => new implementation(record), defaults: implementation.defaults })
  }
  for (const strategy of planarMeshModifiers) registry.register(strategy)
  return registry
}
export const geometryModifierRegistry = createGeometryModifierRegistry()
