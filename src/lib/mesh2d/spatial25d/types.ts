/** Versioned dimensional attribute, separate from legacy XY positions/UV and
 * connectivity. vertexIds match the exact topology/index order. z is static
 * source local px; runtime arrays and per-frame XYZ never enter scene JSON.
 * Global and kind envelopes are post-planar animation channels; modifier stack
 * settings retain their existing static source contract. */
export interface MeshVertexDepth25D {
  version:1;topologyHash:string;vertexIds:readonly string[];z:readonly number[]
  envelope:number;bendEnvelope:number;twistEnvelope:number
}
/** Deferred operation produced by the general geometry modifier registry.
 * Ordered after planar modifiers/skin, before object/camera transforms. Planar Bake
 * refuses this phase instead of flattening XYZ into XY; raster output evaluates it. */
export interface MeshSpatialOperation {
  version:1;id:string;kind:'bend'|'twist';axis:'x'|'y'
  originX:number;originY:number;lengthPx:number;angleDeg:number
}
export interface MeshSpatialPoint {x:number;y:number;z:number}

/** Stable registry IDs shared by source admission and view/phase guards. */
export const SPATIAL_BEND_TYPE='meshSpatialBend'
export const SPATIAL_TWIST_TYPE='meshSpatialTwist'
export function isSpatialMeshModifierType(type:string):boolean{return type===SPATIAL_BEND_TYPE||type===SPATIAL_TWIST_TYPE}
