import type { DynamicMeshBakeRequest } from '@/lib/mesh2d/surfaceMask/dynamicBake'
import type { SimulationFamilyBakeRequest } from '@/lib/editor/physics/SimulationFamilyActions'
import type { FracturePlanInput } from '../fracture/prepareEditorFractureReply'
import type { AppliedFractureBakeInput } from '@/lib/physics/AppliedFractureBakeCompiler'

/** A bounded host job requested by QuickJS, with no solver or file functions in
 * the sandbox. The broker forwards it only after source/plan authorization.
 */
export type ScriptBakeRequest =
  | { readonly name: 'prepare_particle_bake'; readonly input: { readonly layerId: string; readonly firstTick?: number;
    readonly lastTick?: number; readonly maxBytes?: number } }
  | { readonly name: 'prepare_physics_world_bake'; readonly input: Record<string, never> }
  | { readonly name: 'prepare_dynamic_mesh_bake'; readonly input: DynamicMeshBakeRequest }
  | { readonly name: 'prepare_physics_simulation_bake'; readonly input: SimulationFamilyBakeRequest }
  | { readonly name: 'prepare_fracture_geometry'; readonly input: FracturePlanInput }
  | { readonly name: 'prepare_applied_fracture_bake'; readonly input: AppliedFractureBakeInput }
