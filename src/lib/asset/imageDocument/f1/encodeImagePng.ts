import { zlibSync } from 'fflate'
import { crc32 } from '../../../format/checksum'
import type { OutputScope } from '../../../export/resources'

/** PNG chunk using the repository's existing IEEE CRC32 implementation. */
function chunk(type:string,data:Uint8Array):Uint8Array<ArrayBuffer> {
  const bytes=new Uint8Array(12+data.length),view=new DataView(bytes.buffer)
  view.setUint32(0,data.length)
  for(let i=0;i<4;i++)bytes[4+i]=type.charCodeAt(i)
  bytes.set(data,8)
  view.setUint32(8+data.length,crc32(bytes.subarray(4,8+data.length)))
  return bytes
}

/** Encode owned straight sRGB RGBA8 without a Canvas2D premultiply round trip.
 * This preserves partially transparent colors all the way to PNG bytes. The
 * shared output scope admits scanlines, compression and blob copies. */
export function encodeImagePng(scope:OutputScope,rgba:Uint8ClampedArray,width:number,height:number,signal:AbortSignal):Blob {
  const rowBytes=width*4,scanlineBytes=(rowBytes+1)*height
  const scanlines=scope.own(scanlineBytes,()=>new Uint8Array(scanlineBytes))
  try{
    for(let row=0;row<height;row++){
      scope.check(signal)
      const from=row*rowBytes,to=row*(rowBytes+1)
      scanlines.value[to]=1
      for(let x=0;x<rowBytes;x++)scanlines.value[to+1+x]=rgba[from+x]-(x>=4?rgba[from+x-4]:0)
    }
    const compressed=scope.own(2*scanlineBytes+1024,()=>zlibSync(scanlines.value,{level:3}))
    try{
      scope.check(signal)
      const header=new Uint8Array(13),view=new DataView(header.buffer)
      view.setUint32(0,width);view.setUint32(4,height);header[8]=8;header[9]=6
      return scope.own(2*compressed.value.length+256,()=>new Blob([
        Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',header),chunk('sRGB',Uint8Array.of(0)),
        chunk('IDAT',compressed.value),chunk('IEND',new Uint8Array())
      ],{type:'image/png'})).value
    }finally{compressed.release()}
  }finally{scanlines.release()}
}
