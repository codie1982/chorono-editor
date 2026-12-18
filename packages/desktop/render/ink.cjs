const {setImmediate: yieldToHost}=require('node:timers/promises')
const {rgb,linear}=require('./linearColor.cjs')
const {inkSettings}=require('./passes.cjs')

/** Mix the retained per-sample ink contribution before DOF. All input
 * buffers are immutable little-endian premultiplied linear RGBA32F.
 * Preserve the Beauty coverage even on partially visible hair. No
 * unpremultiply or source-over operation can recover the removed shading.
 * Identity endpoints borrow the supplied immutable buffer. */
async function reink(beauty,clean,outline,settings,signal) {
  const {opacity,color}=inkSettings(settings)
  if (beauty.length!==clean.length || beauty.length!==outline.length ||
      !beauty.length || beauty.length%16 || beauty.length>2048**2*16) throw Error('Ink plane dimensions must match.')
  signal?.throwIfAborted()
  if (!opacity) return clean
  if (opacity===1 && !color) return beauty
  const tint=color && rgb(color).map(linear)
  const result=Buffer.allocUnsafe(beauty.length)
  for(let offset=0;offset<result.length;offset+=16){
    if (offset%262144===0) { await yieldToHost(); signal?.throwIfAborted() }
    const a=beauty.readFloatLE(offset+12),strength=outline.readFloatLE(offset+12)
    if (!(a>=0 && a<=1 && strength>=0 && strength<=a && clean.readFloatLE(offset+12)===a))
      throw Error('Inconsistent render coverage.')
    for(let j=0;j<3;j++){
      const k=offset+4*j,base=clean.readFloatLE(k)
      const delta=tint ? tint[j]*strength-outline.readFloatLE(k) : 0
      const value=base+opacity*(beauty.readFloatLE(k)-base+delta)
      if (!Number.isFinite(value)) throw Error('Invalid linear ink sample.')
      result.writeFloatLE(value,k)
    }
    result.writeFloatLE(a,offset+12)
  }
  return result
}
module.exports={reink}
