import { expect, it, vi } from 'vitest'
import { OutputResources } from '../resources'
import { SequenceFrameBuffer } from './SequenceFrameBuffer'

it('pins one 4K frame until acknowledged, reuses pixels and never reports failed or cancelled frames',async()=>{
  const createElement=vi.fn(()=>({width:0,height:0,getContext:()=>({})}))
  vi.stubGlobal('document',{createElement})
  const owner=new OutputResources({maxBytes:3840*2160*4+100})
  const receipt=vi.fn()
  try {
    const result=await owner.run(async scope=>{
      const slot=new SequenceFrameBuffer(scope,receipt)
      const gate=Promise.withResolvers<void>()
      const pending=slot.deliver(0,500,async()=>{slot.acquire(3840,2160);await gate.promise})
      await expect(slot.deliver(1,550,async()=>{})).rejects.toThrow(/pending/)
      expect(receipt).not.toHaveBeenCalled()
      gate.resolve()
      await pending
      expect(receipt).toHaveBeenCalledWith(1,500,expect.anything())
      await expect(slot.deliver(1,550,async()=>{slot.acquire(3840,2160);throw Error('disk')}))
        .rejects.toThrow(/Frame 2 at 550.00 ms · disk/)
      const cancel=new AbortController()
      await expect(slot.deliver(1,550,async()=>{slot.acquire(3840,2160);cancel.abort()},cancel.signal)).rejects.toThrow()
      expect(receipt).toHaveBeenCalledTimes(1)
      expect(createElement).toHaveBeenCalledTimes(1)
      slot.dispose()
      expect(createElement.mock.results[0].value.width).toBeLessThan(2)
    })
    result.release()
  } finally { owner.dispose();vi.unstubAllGlobals() }
})
