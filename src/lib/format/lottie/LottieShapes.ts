import type { Layer, ShapeStyle } from '../../types'
import type { BezierPath } from '../../types/path'
import { animatableColorToCss, parseAnimatableColor } from '../../color/ColorValue'
import { lottieNumber, lottieRecord, lottieStatic, staticLottieValue, type LottieRecord } from './LottieProperties'

const caps=['butt','round','square'] as const
const joins=['miter','round','bevel'] as const

/** Read an editable static Bézier path. Lottie tangents are offsets, while
 * Chorono handles are absolute layer-local points in the same pixel axes. */
export function readLottiePath(property:unknown):BezierPath {
  const shape=lottieRecord(staticLottieValue(property))
  if(!Array.isArray(shape.v)||shape.v.length<2||shape.v.length>4096||!Array.isArray(shape.i)||!Array.isArray(shape.o)
    ||shape.v.length!==shape.i.length||shape.v.length!==shape.o.length)throw new Error('Invalid or oversized Lottie path.')
  const incoming=shape.i,outgoing=shape.o
  return {closed:shape.c===true,anchors:shape.v.map((vertex,index)=>{
    const [x,y]=pair(vertex),[ix,iy]=pair(incoming[index]),[ox,oy]=pair(outgoing[index])
    return {x,y,inX:x+ix,inY:y+iy,outX:x+ox,outY:y+oy,pointType:'corner'}
  })}
}

/** Read a 2D position/extent. The optional third dimension must be handled by a
 * caller that advertises the appropriate 3D capability. */
function pair(value:unknown):[number,number] {
  if(!Array.isArray(value)||value.length<2)throw new Error('Expected a Lottie two-dimensional value.')
  return [lottieNumber(value[0]),lottieNumber(value[1])]
}

/** Convert a static editable path or primitive. Lottie rectangle and ellipse
 * coordinates are centered; the native primitive box uses a top-left origin. */
export function readLottieGeometry(item:LottieRecord):Pick<Layer,'type'|'shape'|'shapeKind'|'size'|'path'>&{x:number;y:number;radius?:number} {
  if(item.ty==='sh')return {type:'path',size:{width:0,height:0},path:readLottiePath(item.ks),x:0,y:0}
  if(item.ty!=='rc'&&item.ty!=='el')throw new Error(`Unsupported Lottie geometry ${String(item.ty)}.`)
  const [width,height]=pair(staticLottieValue(item.s)),[x,y]=pair(staticLottieValue(item.p))
  if(width<0||height<0)throw new Error('Lottie shape size cannot be negative.')
  const radius=item.ty==='rc'&&item.r!==undefined?Math.max(0,lottieNumber(staticLottieValue(item.r))):undefined
  if(item.d===3)throw new Error('Reverse-winding Lottie primitives require path conversion.')
  return {type:'shape',shape:'rect',shapeKind:item.ty==='rc'?'rect':'ellipse',size:{width,height},x:x-width/2,y:y-height/2,radius}
}

/** Static solid paint. The caller reports stack operators that require a more
 * capable shape adapter. Defaults are relative to the Lottie spec paint units. */
export function readLottiePaint(fill:LottieRecord|undefined,stroke:LottieRecord|undefined):ShapeStyle {
  const color=(property:unknown)=>{
    const value=staticLottieValue(property)
    if(!Array.isArray(value)||value.length<3)throw new Error('Invalid Lottie color.')
    const channels=value.slice(0,3).map(channel=>lottieNumber(channel)*255)
    return animatableColorToCss({r:channels[0],g:channels[1],b:channels[2],a:255})
  }
  const opacity=(property:unknown)=>property===undefined?100:lottieNumber(staticLottieValue(property))
  if(stroke?.d!==undefined)throw new Error('Dashed Lottie strokes require conversion before import.')
  return {
    fill:fill?{type:'solid',color:color(fill.c),opacity:opacity(fill.o)}:{type:'none'},
    ...(stroke?{stroke:{color:color(stroke.c),opacity:opacity(stroke.o),width:lottieNumber(staticLottieValue(stroke.w)),
      alignment:'center',lineCap:caps[Number(stroke.lc??1)-1],lineJoin:joins[Number(stroke.lj??1)-1]}}:{}),
  }
}

/** Write editable static basic geometry in logical layer pixels. Compound
 * geometry and modifier stacks need a separate converter; callers diagnose
 * them before producing a misleading file. */
export function writeLottieShape(layer:Layer):LottieRecord[] {
  const shape=layer.shapeKind??layer.shape
  const base={nm:layer.name,d:1}
  let geometry:LottieRecord
  if(layer.type==='path'&&layer.path){
    const a=layer.path.anchors
    geometry={...base,ty:'sh',ks:lottieStatic({c:layer.path.closed,v:a.map(p=>[p.x,p.y]),
      i:a.map(p=>[(p.inX??p.x)-p.x,(p.inY??p.y)-p.y]),o:a.map(p=>[(p.outX??p.x)-p.x,(p.outY??p.y)-p.y])})}
  }else if(layer.type==='shape'&&['rect','ellipse','circle'].includes(shape??'')){
    if(!layer.size)throw new Error('Missing basic shape dimensions.')
    const {width,height}=layer.size
    geometry={...base,ty:shape==='rect'?'rc':'el',p:lottieStatic([width/2,height/2]),s:lottieStatic([width,height]),
      ...(shape==='rect'?{r:lottieStatic(layer.style?.cornerRadius??0)}:{})}
  }else throw new Error(`Unsupported Lottie layer geometry (${layer.type}${shape?`/${shape}`:''}).`)
  const shapes=[geometry], {fill,stroke}=layer.style??{}
  const paint=(value:string,opacity:number)=>{
    const color=parseAnimatableColor(value)
    if(!color)throw new Error('Unsupported Lottie color.')
    return {c:lottieStatic([color.r/255,color.g/255,color.b/255,1]),o:lottieStatic(opacity*color.a/255)}
  }
  if(fill&&fill.type!=='none'){
    if(fill.type!=='solid')throw new Error('Lottie export currently supports solid fill.')
    shapes.push({ty:'fl',r:1,...paint(fill.color??'#000000',fill.opacity??100)})
  }
  if(stroke&&stroke.type!=='none'&&stroke.width>0){
    if(stroke.gradient||stroke.image||stroke.trim||(stroke.dashEnabled!==false&&stroke.dashArray?.length)
      ||stroke.alignment&&stroke.alignment!=='center')throw new Error('Stroke paint, trim, dash or alignment needs conversion before Lottie export.')
    shapes.push({ty:'st',...paint(stroke.color,stroke.opacity??100),w:lottieStatic(stroke.width),
      lc:caps.indexOf(stroke.lineCap??'butt')+1,lj:joins.indexOf(stroke.lineJoin??'miter')+1,ml:10})
  }
  return shapes
}
