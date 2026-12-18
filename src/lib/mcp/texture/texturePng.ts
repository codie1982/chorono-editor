/** Encode a bounded top-left RGBA8 preview. The transient canvas never enters history. */
export function texturePng(pixels:Uint8ClampedArray<ArrayBuffer>,width:number,height:number){
  const canvas=document.createElement('canvas')
  canvas.width=width
  canvas.height=height
  try{
    const context=canvas.getContext('2d')
    if(!context)throw Error('Texture preview requires a desktop canvas.')
    context.putImageData(new ImageData(pixels,width,height),0,0)
    return canvas.toDataURL('image/png').split(',')[1]
  }finally{canvas.width=canvas.height=0}
}
