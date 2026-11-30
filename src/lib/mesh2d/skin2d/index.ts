/** Public contracts for fixed-topology planar skin authoring and frame adapters. */
export type { MeshSkin2D, MeshSkinBone2D, MeshSkinVertex2D, SkinAffine2D } from './types'
export { bindMeshSkin } from './SkinBinding'
export { assertMeshSkin2D } from './SkinWeights'
export { assertSceneSkinData } from './SkinSceneValidation'
export { autoWeightSkin, paintSkinWeights, replaceSkinVertices, requireCurrentSkin, withMeshSkin } from './SkinAuthoring'
export type { SkinPaintOptions } from './SkinAuthoring'
export { inspectMeshSkin, projectMeshSkins } from './SkinFrame'
export type { MeshSkinDiagnostic } from './SkinFrame'
