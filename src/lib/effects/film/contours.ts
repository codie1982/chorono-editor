import { clampUnit } from '../../asset/imageDocument/f1/color'

/** Smoothstep with a defined hard cut when softness is zero. */
export function transition(a:number,b:number,value:number) {
  if(b<=a)return value>=a?1:0
  const t=clampUnit((value-a)/(b-a))
  return t*t*(3-2*t)
}

/** C01 exact disk on scalar coverage with transparent extension. A monotone
 * scanline deque evaluates each disk chord in O(width), independent of chord
 * length. Scratch is a single row. The source is never overwritten. */
function disk(source:Float32Array,w:number,h:number,r:number,outer:boolean) {
  if(!r)return source
  const out=source.slice(), queue=new Int32Array(w+2*r)
  for(let dy=-r;dy<=r;dy++){
    const half=Math.floor(Math.sqrt(r*r-dy*dy))
    for(let y=0;y<h;y++){
      const row=(y+dy)*w
      if(row<0 || row>=source.length){
        if(!outer)out.fill(0,y*w,(y+1)*w)
        continue
      }
      let head=0,tail=0
      for(let x=-half;x<w;x++){
        const next=x+half
        while(tail>head && queue[head]<x-half)head++
        if(next<w){
          const v=source[row+next]
          while(tail>head && (outer?source[row+queue[tail-1]]<=v:source[row+queue[tail-1]]>=v))tail--
          queue[tail++]=next
        }
        if(x<0)continue
        const i=y*w+x, v=source[row+queue[head]]
        out[i]=outer?Math.max(out[i],v):x<half||next>=w?0:Math.min(out[i],v)
      }
    }
  }
  return out
}

/** Interpolate integer disk extrema, never input radii or stored alpha. */
function extent(a:Float32Array,w:number,h:number,r:number,outer:boolean) {
  const lo=Math.floor(r),t=r-lo
  const left=disk(a,w,h,lo,outer)
  if(!t)return left
  const right=disk(a,w,h,lo+1,outer)
  for(let i=0;i<a.length;i++)right[i]=left[i]+t*(right[i]-left[i])
  return right
}

/** C01 partitions fractional coverage. Center uses half the radius on
 * each side. Existing emission is independent of the new surface ink. */
export function outline(p:Float32Array,w:number,h:number,r:number,mode:string,color:number[],opacity:number) {
  const a=new Float32Array(w*h)
  for(let i=0;i<a.length;i++)a[i]=p[i*4+3]
  if(mode==='center')r/=2
  const max=mode==='inner'?a:extent(a,w,h,r,true)
  const min=mode==='outer'?a:extent(a,w,h,r,false)
  for(let i=0;i<a.length;i++){
    const add=opacity*(max[i]-a[i]), replace=opacity*(a[i]-min[i])
    const keep=a[i]>0?1-replace/a[i]:0
    for(let c=0;c<3;c++)p[i*4+c]=keep*p[i*4+c]+(replace+add)*color[c]
    p[i*4+3]=a[i]+add
  }
}

/** C09 zero-extended 3×3 Sobel derivative magnitude, Y positive down.
 * Divide by eight so a vertical step from 0 to 1 has response 0.5. */
export function sobel(a:Float32Array,w:number,h:number,x:number,y:number){
  const v=(i:number,j:number)=>i<0||j<0||i>=w||j>=h?0:a[j*w+i]
  const tl=v(x-1,y-1),tr=v(x+1,y-1),bl=v(x-1,y+1),br=v(x+1,y+1)
  return Math.hypot(tr+br-tl-bl+2*(v(x+1,y)-v(x-1,y)),bl+br-tl-tr+2*(v(x,y+1)-v(x,y-1)))/8
}

/** C09 builds one union mask from premultiplied luminance and alpha.
 * Lines mode replaces the base and clears emission. Overlay uses source-over. */
export function detailLines(p:Float32Array,emission:Float32Array|undefined,w:number,h:number,
  radius:number,channel:string,linesOnly:boolean,threshold:number,softness:number,color:number[],opacity:number){
  const a=channel==='luma'?null:new Float32Array(w*h)
  const l=channel==='alpha'?null:new Float32Array(w*h)
  const edges=new Float32Array(w*h)
  for(let i=0;i<edges.length;i++){
    if(a)a[i]=p[i*4+3]
    if(l)l[i]=.2126*p[i*4]+.7152*p[i*4+1]+.0722*p[i*4+2]
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const g=Math.max(a?sobel(a,w,h,x,y):0,l?sobel(l,w,h,x,y):0)
    edges[y*w+x]=g===0?0:transition(threshold-softness,threshold+softness,g)
  }
  const ink=extent(edges,w,h,Math.max(0,radius-1),true)
  for(let i=0;i<ink.length;i++){
    const e=opacity*ink[i], keep=linesOnly?0:1-e
    for(let c=0;c<3;c++){
      const k=4*i+c
      p[k]=keep*p[k]+e*color[c]
      if(emission)emission[k]*=keep
    }
    p[i*4+3]=keep*p[i*4+3]+e
  }
}
