import type { Vec2 } from '../../geometry/CoordinateSystem'
import { IMAGE_CLIP_VERTEX_LIMIT } from './types'

const SELECTED=1,REJECTED=2
const cellX=[0,-1,-1,0],cellY=[0,0,-1,-1]
const stepX=[1,0,-1,0],stepY=[0,1,0,-1]

/** Find the four-neighbor component matching the seed in an RGBA8 raster.
 * The caller supplies integer in-bounds dimensions and an integer seed.
 * Each straight RGBA channel must differ by at most tolerance (0–255).
 * Optional RGBA coverage allows pixels whose alpha is at least 128. Integer
 * pixel edges are traced into even-odd rings, retaining holes and disconnected
 * same-color regions outside the component. Input arrays are borrowed read-only.
 * Work is linear in admitted pixels plus perimeter, with five scratch bytes
 * per raster pixel. A complex contour fails before publishing a partial path. */
export function connectedPixelRings(rgba:Uint8ClampedArray,width:number,height:number,seed:Vec2,tolerance:number,
  coverage?:Uint8ClampedArray):Vec2[][] {
  if(seed.x<0||seed.y<0||seed.x>=width||seed.y>=height)return []
  const count=width*height,index=seed.y*width+seed.x,origin=index*4
  if(coverage&&coverage[origin+3]<128)return []
  const state=new Uint8Array(count),queue=new Uint32Array(count)
  let size=0
  const visit=(pixel:number)=>{
    if(state[pixel])return
    const offset=pixel*4
    if((!coverage||coverage[offset+3]>=128)
      &&Math.abs(rgba[offset]-rgba[origin])<=tolerance
      &&Math.abs(rgba[offset+1]-rgba[origin+1])<=tolerance
      &&Math.abs(rgba[offset+2]-rgba[origin+2])<=tolerance
      &&Math.abs(rgba[offset+3]-rgba[origin+3])<=tolerance){
      state[pixel]=SELECTED
      queue[size++]=pixel
    }else state[pixel]=REJECTED
  }
  visit(index)
  for(let i=0;i<size;i++){
    const pixel=queue[i],x=pixel%width
    if(x>0)visit(pixel-1)
    if(x+1<width)visit(pixel+1)
    if(pixel>=width)visit(pixel-width)
    if(pixel+width<count)visit(pixel+width)
  }
  return tracePixelRings(state,queue.subarray(0,size),width,height)
}

/** Walk selected pixel boundary edges with selected content on the right.
 * At a corner shared by two diagonal pixels, the right turn keeps the paths
 * separated. A visit flag per side avoids retaining a second edge graph.
 * Only turns and the start vertex are stored. */
function tracePixelRings(state:Uint8Array,selected:Uint32Array,width:number,height:number):Vec2[][] {
  const rings:Vec2[][]=[]
  let vertices=0
  const pixelAt=(x:number,y:number)=>x>=0&&x<width&&y>=0&&y<height?y*width+x:-1
  const edge=(x:number,y:number,direction:number):number=>{
    const cx=x+cellX[direction],cy=y+cellY[direction]
    const owner=pixelAt(cx,cy),neighbor=pixelAt(cx+stepY[direction],cy-stepX[direction])
    return owner>=0&&(state[owner]&SELECTED)&&(neighbor<0||!(state[neighbor]&SELECTED))?owner:-1
  }
  const trace=(startX:number,startY:number,startDirection:number):Vec2[]=>{
    let x=startX,y=startY,direction=startDirection
    const ring:Vec2[]=[]
    const corner=()=>{
      if(++vertices>IMAGE_CLIP_VERTEX_LIMIT)throw new RangeError('This pixel region has too many boundary corners.')
      ring.push({x,y})
    }
    corner()
    do{
      state[edge(x,y,direction)]|=4<<direction
      x+=stepX[direction];y+=stepY[direction]
      let next=(direction+1)%4
      if(edge(x,y,next)<0)next=direction
      if(edge(x,y,next)<0)next=(direction+3)%4
      if(next!==direction&&(x!==startX||y!==startY||next!==startDirection)){
        corner()
      }
      direction=next
    }while(x!==startX||y!==startY||direction!==startDirection)
    return ring
  }
  for(let i=0;i<selected.length;i++){
    const pixel=selected[i],px=pixel%width,py=Math.floor(pixel/width)
    for(let direction=0;direction<4;direction++){
      const x=px-cellX[direction],y=py-cellY[direction]
      if(!(state[pixel]&(4<<direction))&&edge(x,y,direction)>=0)rings.push(trace(x,y,direction))
    }
  }
  return rings
}
