/** Optional worker-only reduction of embedded base color images. Preserve
 * aspect ratio and alpha, encode PNG. Never filter normal, ORM or emissive
 * data through this path. Shared color/data images fail closed. A worker
 * termination releases all owned buffers during cancellation. */
export async function reduceColorMaps(doc:Record<string,any>,binary:Uint8Array) {
  const affected=new Set<number>(),protectedImages=new Set<number>()
  for(const m of doc.materials??[]){
    const color=m.pbrMetallicRoughness?.baseColorTexture
    if(color)affected.add(doc.textures[color.index].source)
    for(const map of [m.pbrMetallicRoughness?.metallicRoughnessTexture,m.normalTexture,m.occlusionTexture,m.emissiveTexture])
      if(map)protectedImages.add(doc.textures[map.index].source)
  }
  const output=new Map<number,Uint8Array>()
  for(const id of Array.from(affected)){
    if(protectedImages.has(id)) throw Error('A base image is also used for another channel. Reduce it separately.')
    const image=doc.images[id],view=doc.bufferViews[image.bufferView],start=view.byteOffset??0
    const bytes=binary.slice(start,start+view.byteLength)
    const bitmap=await createImageBitmap(new Blob([bytes],{type:image.mimeType}),{imageOrientation:'none'})
    try {
      const ratio=1024/Math.max(bitmap.width,bitmap.height)
      if(ratio>=1)continue
      const canvas=new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*ratio)),Math.max(1,Math.round(bitmap.height*ratio)))
      const ctx=canvas.getContext('2d')
      if(!ctx)throw Error('Color resampling unavailable in this worker.')
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
      const png=await canvas.convertToBlob({type:'image/png'})
      image.mimeType=png.type
      output.set(id,new Uint8Array(await png.arrayBuffer()))
    } finally {bitmap.close()}
  }
  return output
}
