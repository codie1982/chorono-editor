/** Receiver-owned dynamic coverage recipe. Stamps are derived once per named
 * foot stance at plantMs, not appended by rendering. Coordinates/dimensions
 * are receiver-local px; this first profile is planar coverage/color, not UV
 * displacement, material roughness or inferred pressure. */
export interface SurfaceInk2D {
  version:1;enabled:boolean;color:string;strength:number;widthPx:number;heightPx:number
  normalOffsetPx:number;angleDeg:number;shape:'ellipse'|'sole';fadeMs:number
  resetTimesMs:readonly number[]
  erasures:readonly {timeMs:number;footId:string;stepId:string}[]
}
export interface SurfaceInkStamp {
  footId:string;stepId:string;timeMs:number;x:number;y:number;rotationDeg:number;alpha:number
}
