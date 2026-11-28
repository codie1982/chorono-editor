import type { Vec2 } from '../../geometry/CoordinateSystem'

/** Authored walking support, in receiver-local pixels (Y down). A mesh edge
 * uses stable vertex IDs/rest topology; positions may deform without rebinding.
 * This is an explicit support guide, not a solid-body collision solver. */
export type ContactSurface2D = { version:1 } & (
  | { kind:'segment';a:Vec2;b:Vec2 }
  | { kind:'meshEdge';topologyHash:string;vertices:readonly [string,string] }
)
/** One named stance in composition milliseconds. Full lock is [plant,release);
 * approach/depart use smoothstep outside that range. surfaceT is the normalized
 * coordinate along the receiver's guide, independent of frame/render history. */
export interface FootPlant2D {
  id:string;surfaceId:string;surfaceT:number;plantMs:number;releaseMs:number
  approachMs:number;departMs:number;rotationOffsetDeg:number
}
/** Stored on the independent IK target/foot locator. soleOffset is measured
 * from its pivot, in artwork-local px. Optional pelvis must be a free sibling
 * pivot driving the IK upper by an existing PivotLink; compensation is bounded
 * shared-parent Y, never a full-body optimizer. Sprite locators need no IK. */
export interface FootContact2D {
  version:1;soleOffset:Vec2;align:boolean;plants:readonly FootPlant2D[]
  pelvis?:{layerId:string;maxOffsetPx:number}
}
export interface FootContactState {
  footId:string;stepId:string;surfaceId:string;surfaceT:number;weight:number
  phase:'approach'|'hold'|'depart';point:Vec2;tangent:Vec2;rotationDeg:number
}
export interface FootContactIssue { footId:string;message:string }
