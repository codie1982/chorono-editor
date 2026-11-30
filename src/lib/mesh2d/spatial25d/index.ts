export type { MeshVertexDepth25D,MeshSpatialOperation,MeshSpatialPoint } from './types'
export { SpatialMesh } from './SpatialMesh'
export { hasSpatialMesh,assertMeshVertexDepth,assertSpatialOperation,assertSpatialMeshData,assertSpatialMeshLayer,assertSceneSpatialMeshes,MAX_VERTEX_DEPTH_PX,MAX_SPATIAL_MESH_VERTICES } from './validation'
export { makeMeshDepthCommand,makeMeshDepthKeyCommand,type MeshDepthEdit,type MeshDepthValueEdit } from './commands'
