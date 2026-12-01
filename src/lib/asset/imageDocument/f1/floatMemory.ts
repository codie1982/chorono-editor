import type { ResourceAllocator, ResourceReservation } from '../../../resources/budget/types'
import type { ImageKernelOptions } from './sampling'

/** Owns typed scratch arrays for one CPU job. The worker uses a bounded
 * allowance reserved by its host; synchronous callers charge the live ledger.
 * Release drops ownership. The job must never publish or retain scratch. */
export class FloatImageMemory implements ImageKernelOptions {
  private readonly active=new Map<Float32Array,ResourceReservation|undefined>()
  private bytes=0

  constructor(private readonly maxBytes:number,private readonly budget?:ResourceAllocator,readonly check?:()=>void){}

  /** Allocate zero-filled interleaved or scalar pixels within the job budget. */
  readonly allocate=(length:number):Float32Array=>{
    this.check?.()
    const bytes=length*Float32Array.BYTES_PER_ELEMENT
    if(this.bytes+bytes>this.maxBytes)throw new RangeError('Texture evaluation exceeds its float scratch budget.')
    const ticket=this.budget?.reserve('scratch',bytes)
    if(this.budget&&!ticket)throw new RangeError('Texture evaluation exceeds the editor scratch budget.')
    try{
      const value=new Float32Array(length)
      this.active.set(value,ticket??undefined);this.bytes+=bytes;ticket?.commit()
      return value
    }catch(error){ticket?.release();throw error}
  }

  /** Give up a scratch buffer after its final read. Duplicate release is safe. */
  readonly release=(buffer:Float32Array):void=>{
    if(!this.active.has(buffer))return
    this.active.get(buffer)?.release()
    this.active.delete(buffer);this.bytes-=buffer.byteLength
  }

  /** Close every outstanding lease after success, cancellation or exception. */
  dispose():void{this.active.forEach((_,buffer)=>this.release(buffer))}
}
