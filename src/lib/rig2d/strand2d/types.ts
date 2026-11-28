import type { Vec2 } from '../../geometry/CoordinateSystem'
/** Versioned sibling-bone controller. The owner is nodes[0]; final node is a
 * tip locator. Rest vectors/angles are common-parent px/degrees relative to the
 * owner's bind rotation. Source TRS/links remain stored and return on removal.
 * Wind is composition px/s², time is global composition ms, Y points down. */
export interface Strand2D {
  version:1;enabled:boolean;nodes:readonly string[]
  rest:readonly {vector:Vec2;artOffsetDeg:number}[]
  tipArtOffsetDeg:number
  frequencyHz:number;dampingRatio:number;tipFlexibility:number;maxAngleDeg:number;inertia:number
  wind:{x:number;y:number;gust:number;frequencyHz:number;seed:number;startMs:number;endMs:number}
  radiusPx:number
  colliders:readonly {layerId:string;center:Vec2;radiusPx:number}[]
}
/** One frame's diagnostics, never persisted or accumulated by the renderer. */
export interface StrandIssue {ownerId:string;message:string}
export interface StrandPose {ownerId:string;points:readonly Vec2[]}
