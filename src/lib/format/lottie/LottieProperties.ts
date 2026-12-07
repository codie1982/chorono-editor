import type { EasingDefinition, Keyframe } from '../../types'

export type LottieRecord = Record<string, unknown>
export type LottieProperty = { a: 0; k: number | number[] | LottieRecord } | { a: 1; k: LottieRecord[] }

/** Narrow untrusted Lottie JSON before accessing fields. Arrays are handled by their owning properties. */
export function lottieRecord(value:unknown):LottieRecord {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Expected a Lottie object.')
  return value as LottieRecord
}

/** Lottie scalar coordinate/time in the source's units. Reject non-finite input before conversion. */
export function lottieNumber(value:unknown):number {
  if(typeof value!=='number'||!Number.isFinite(value))throw new Error('Expected a finite Lottie number.')
  return value
}

/** Read a static scalar, vector or shape payload. Animated geometry and expression
 * semantics are exposed to the caller as a conversion gap. */
export function staticLottieValue(value:unknown):unknown {
  const property=lottieRecord(value)
  if(property.a===1||property.x!==undefined)throw new Error('Animated geometry or expressions require conversion before import.')
  if(property.k===undefined)throw new Error('Missing Lottie property value.')
  return property.k
}

/** Read one dimension of a Lottie property. Spatial tangents change the travel
 * path, so callers must specify that gap separately from temporal easing. Lottie
 * frame zero maps to the animation's in-point in the Chorono clip. */
export function readLottieChannel(value:unknown,axis:number,fallback:number,convert:(value:number)=>number,
  time:(frame:number)=>number,id:()=>string):{value:number;keys:Keyframe[]} {
  if(value===undefined)return {value:fallback,keys:[]}
  const property=lottieRecord(value)
  if(property.x!==undefined)throw new Error('Lottie expressions are unsupported.')
  const component=(input:unknown)=>convert(lottieNumber(Array.isArray(input)?input[axis]:input))
  if(property.a!==1)return {value:component(property.k),keys:[]}
  if(!Array.isArray(property.k)||!property.k.length||property.k.length>4096)throw new Error('Invalid Lottie keyframe count.')
  let previous=-Infinity
  const keys=property.k.map((item,index):Keyframe=>{
    const source=lottieRecord(item), frame=lottieNumber(source.t)
    if(frame<=previous)throw new Error('Lottie keyframe times must be strictly increasing.')
    previous=frame
    const prior=index>0?lottieRecord((property.k as unknown[])[index-1]):undefined
    if(Array.isArray(source.to)&&source.to.some(v=>v!==0)||Array.isArray(source.ti)&&source.ti.some(v=>v!==0))
      throw new Error('Spatial motion tangents require conversion before import.')
    const raw=source.s??prior?.e
    const end=index+1<(property.k as unknown[]).length?lottieRecord((property.k as unknown[])[index+1]):undefined
    if(!source.h&&source.e!==undefined&&end?.s!==undefined&&component(source.e)!==component(end.s))
      throw new Error('Discontinuous interpolating Lottie segment.')
    const easing=source.h?{type:'hold' as const}:end?readEasing(source,axis):{type:'linear' as const}
    return {id:id(),timeMs:time(frame),value:component(raw),easing}
  })
  return {value:Number(keys[0].value),keys}
}

/** Outgoing temporal handles are normalized horizontally. Lottie vector
 * properties may store a different easing for each component. */
function readEasing(key:LottieRecord,axis:number):EasingDefinition {
  if(!key.o&&!key.i)return {type:'linear'}
  const out=lottieRecord(key.o),incoming=lottieRecord(key.i)
  const selected=(value:unknown)=>lottieNumber(Array.isArray(value)?value[axis]??value[0]:value)
  const bezier={cx1:selected(out.x),cy1:selected(out.y),cx2:selected(incoming.x),cy2:selected(incoming.y)}
  if(bezier.cx1<0||bezier.cx1>1||bezier.cx2<0||bezier.cx2>1)throw new Error('Invalid Lottie easing handles.')
  return {type:'customBezier',bezier}
}

/** Compact static Lottie representation for JSON writers. */
export function lottieStatic<T extends number|number[]|LottieRecord>(k:T):{a:0;k:T} { return {a:0,k} }

/** Encode a scalar or aligned vector key track. Incoming and outgoing handles
 * live on the segment's leading key. A terminal value is always explicit. */
export function writeLottieKeys(keys:readonly Keyframe[][],frame:(ms:number)=>number,
  convert:(value:number,axis:number)=>number):LottieProperty {
  const first=keys[0]
  if(!first.length||keys.some(channel=>channel.length!==first.length||channel.some((key,index)=>key.timeMs!==first[index].timeMs)))
    throw new Error('Vector channels require matching keyframe times.')
  return {a:1,k:first.map((key,index)=>{
    const values=keys.map((channel,axis)=>convert(lottieNumber(channel[index].value),axis))
    const ending=index===first.length-1
    if(ending)return {t:frame(key.timeMs),s:values}
    const channels=keys.map(channel=>channel[index])
    if(channels.some(item=>item.easing.type==='hold'&&item.easing.holdSide==='right'&&item.tangentMode!=='linear'))
      throw new Error('A right-sided hold requires baking before Lottie export.')
    const hold=channels.map(item=>item.easing.type==='hold'&&item.tangentMode!=='linear')
    if(hold.every(Boolean))return {t:frame(key.timeMs),s:values,h:1}
    if(hold.some(Boolean))throw new Error('A Lottie vector cannot mix hold and interpolation in one segment.')
    const bezier=channels.map(item=>easingTuple(item))
    return {t:frame(key.timeMs),s:values,o:{x:bezier.map(b=>b[0]),y:bezier.map(b=>b[1])},
      i:{x:bezier.map(b=>b[2]),y:bezier.map(b=>b[3])}}
  })}
}

/** Native cubic tuples are exact. Linear uses collinear handles. Built-in
 * sampled eases need an explicit bake since a time→value cubic is not generally
 * identical to a parametric Bézier with conventional CSS handles. */
function easingTuple(key:Keyframe):readonly [number,number,number,number] {
  if(key.easing.type==='linear'||key.tangentMode==='linear')return [1/3,1/3,2/3,2/3]
  if(key.easing.type==='customBezier'&&key.easing.bezier){
    const {cx1,cy1,cx2,cy2}=key.easing.bezier
    if(cx1>=0&&cx1<=1&&cx2>=0&&cx2<=1&&[cy1,cy2].every(Number.isFinite))return [cx1,cy1,cx2,cy2]
  }
  // With x(t)=t these Bézier ordinates reproduce Chorono's quadratic/cubic easing.
  if(key.easing.type==='easeIn')return [1/3,0,2/3,1/3]
  if(key.easing.type==='easeOut')return [1/3,1,2/3,1]
  throw new Error(`Easing "${key.easing.type}" requires baking before Lottie export.`)
}
