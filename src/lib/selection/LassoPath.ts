import type { Vec2 } from '../geometry/CoordinateSystem'

/** Bounded freehand samples for the composition and texture viewports.
 * Pointer spacing is measured in CSS pixels so point density follows the
 * displayed gesture. Stored points stay in the caller's geometry space. */
export class LassoPath {
  private readonly samples:Vec2[]
  private lastClient:Vec2

  constructor(point:Vec2,client:Vec2) {
    this.samples=[point]
    this.lastClient=client
  }

  /** Preserve the release endpoint even at the point limit. A zero-length
   * release is ignored, so closing the ring adds no duplicate last vertex. */
  append(point:Vec2,client:Vec2,final=false):void {
    if(!final&&Math.hypot(client.x-this.lastClient.x,client.y-this.lastClient.y)<3)return
    const last=this.samples.at(-1)!
    if(point.x===last.x&&point.y===last.y)return
    if(this.samples.length<4096)this.samples.push(point)
    else this.samples[this.samples.length-1]=point
    this.lastClient=client
  }

  /** Snapshot the ordered points; later pointer samples cannot change it. */
  points():Vec2[] {return this.samples.slice()}
}
