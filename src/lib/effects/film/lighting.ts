import { gaussianBlur } from '../../asset/imageDocument/f1/sampling'
import { transition } from './contours'

/** Top-left tile origin, tile extent and full composition extent in backing pixels. */
export interface FilmTile { x:number; y:number; w:number; h:number; width:number; height:number }
export type FilmNumbers=Record<string,number>

/** Ellipse sampled at pixel centers, including when the input is tiled. */
function distance(tile:FilmTile,x:number,y:number,p:FilmNumbers,ground=false){
  const dx=((tile.x+x+.5-p.offsetX)/tile.width-p.centerX)/p.spanX
  const dy=((tile.y+y+.5-p.offsetY)/tile.height-(ground?p.groundY:p.centerY))/p.spanY
  return dx*dx+dy*dy
}

/** K03 mixes straight tint and straight surface at normalized ellipse
 * radius, then restores the original coverage. Emission is untouched. */
export function vignette(data:Float32Array,tile:FilmTile,p:FilmNumbers,tint:number[],opacity:number){
  for(let y=0;y<tile.h;y++)for(let x=0;x<tile.w;x++){
    const i=4*(y*tile.w+x), a=data[i+3]
    if(!a)continue
    const d=Math.sqrt(distance(tile,x,y,p))
    const t=opacity*transition(Math.min(p.innerStop,.999),1,d)
    for(let c=0;c<3;c++)data[i+c]+=t*(a*tint[c]-data[i+c])
  }
}

/** L11 single-scale alpha profile. A localized source mask is applied
 * before normalized Gaussian convolution. A separate receiver mask gates
 * output energy, without creating surface alpha. Returns owned emission. */
export function emit(data:Float32Array,prior:Float32Array|undefined,tile:FilmTile,p:FilmNumbers,
  tint:number[],gain:number,receiver?:Float32Array){
  const mask=new Float32Array(tile.w*tile.h)
  for(let y=0;y<tile.h;y++)for(let x=0;x<tile.w;x++){
    const i=y*tile.w+x
    mask[i]=data[4*i+3]*Math.exp(-p.falloff*distance(tile,x,y,p))
  }
  const spread=gaussianBlur(mask,tile.w,tile.h,1,p.sigma,'transparent')
  const out=prior??new Float32Array(data.length)
  for(let i=0;i<spread.length;i++){
    const amount=spread[i]*gain*(receiver?.[i]??1)
    for(let c=0;c<3;c++)out[4*i+c]+=tint[c]*amount
  }
  return out
}

/** Ground-locked projected contact. Distance above the ground in units
 * of the ellipse height attenuates its opacity. Never expands coverage. */
export function contact(data:Float32Array,tile:FilmTile,p:FilmNumbers,tint:number[],gain:number){
  const lift=Math.max(0,p.groundY-p.centerY)/p.spanY
  for(let y=0;y<tile.h;y++)for(let x=0;x<tile.w;x++){
    const i=4*(y*tile.w+x),a=data[i+3]
    if(!a)continue
    const t=Math.min(1,gain*Math.exp(-p.falloff*(distance(tile,x,y,p,true)+lift*lift)))
    for(let c=0;c<3;c++)data[i+c]+=t*(a*tint[c]-data[i+c])
  }
}

/** Grade straight linear RGB, preserving headroom until final display.
 * Exposure and a warm/cool gain precede per-channel gain, lift and power.
 * Rotate the R-Y,B-Y chroma pair and solve G for Rec.709 luminance. */
export function grade(data:Float32Array,p:FilmNumbers){
  const e=2**p.ev, angle=p.hue*Math.PI/180
  const cs=Math.cos(angle)*p.saturation,sn=Math.sin(angle)*p.saturation
  const gain=[e*p.gainR*2**p.warmth,e*p.gainG,e*p.gainB*2**(-p.warmth)]
  const lift=[p.liftR,p.liftG,p.liftB]
  const channel=(v:number,c:number)=>{
    const n=v*gain[c]+lift[c]
    return p.gamma===1?n:Math.sign(n)*Math.abs(n)**(1/p.gamma)
  }
  for(let i=0;i<data.length;i+=4){
    const a=data[i+3]
    if(a<=1e-6)continue
    const r=channel(data[i]/a,0),g=channel(data[i+1]/a,1),b=channel(data[i+2]/a,2)
    const y=.2126*r+.7152*g+.0722*b
    const red=y+(r-y)*cs-(b-y)*sn,blue=y+(b-y)*cs+(r-y)*sn
    const green=(y-.2126*red-.0722*blue)/.7152
    data[i]+=p.strength*(a*red-data[i])
    data[i+1]+=p.strength*(a*green-data[i+1])
    data[i+2]+=p.strength*(a*blue-data[i+2])
  }
}
