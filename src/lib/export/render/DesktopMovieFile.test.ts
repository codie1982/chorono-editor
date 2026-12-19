import { describe,expect,it,vi } from 'vitest'
import { emptyScene } from '../../defaults'
import { OutputResources } from '../resources'
import { movieFileInScope,movieSourceKey,sampleMovie,type MovieOptions,type DesktopMovieFile } from './DesktopMovieFile'

const targets=vi.hoisted(()=>vi.fn())
const render=vi.hoisted(()=>vi.fn())
vi.mock('../raster/renderRasterFrame',()=>({
  renderRasterFrame:async (_scene:unknown,opts:MovieOptions&{timeMs:number})=>{
    render(opts.timeMs)
    return {blob:new Blob(['test']),warnings:[]}
  },
  withRasterSurface:async (_scene:unknown,opts:{timeMs:number},_scope:unknown,_signal:unknown,_media:unknown,
    _source:unknown,accept:(canvas:unknown,warnings:string[])=>unknown)=>{
    render(opts.timeMs)
    targets(_source)
    return accept({width:32,height:32,getContext:()=>({getImageData:()=>({data:new Uint8ClampedArray(4096)})})},[])
  }
}))

/** Exercise the managed frame loop and metadata contract without a DOM or encoder. */
function setup(method:MovieOptions['method'],resume=0) {
  render.mockClear()
  const scene=emptyScene()
  scene.layers=[]
  Object.assign(scene.composition,{width:32,height:32,durationMs:2000})
  const options:MovieOptions={method,fps:4,startTimeMs:500,endTimeMs:1500,delivery:{format:'mp4'}}
  const owner=new OutputResources()
  const host={beginMovieFile:vi.fn(async()=>({token:'file',resume})),cancelExport:vi.fn(async()=>{}),
    putMovieAudio:vi.fn(),movieRecovery:vi.fn(),putComposite:vi.fn(async(_token:string,_index:number,_bytes:Uint8Array,_time?:number)=>{}),
    finishMovieFile:vi.fn(async()=>({frameCount:4,format:'mp4' as const,codec:'h264',name:'test.mp4',path:'test.mp4',
      movieBytes:70,audioBytes:0,stagedBytes:0,encodeMs:1,verifyMs:3}))
  } satisfies DesktopMovieFile
  return {host,scene,owner,options,run:()=>owner.run((scope,signal)=>movieFileInScope(host,scene,options,'exports',scope,signal))}
}

describe('desktop movie output',()=>{
  it('forwards sub-native delivery sizes to the raster surface',async()=>{
    const {options,owner,run,scene}=setup('direct')
    scene.composition.width=scene.composition.height=64
    options.scale=.5
    const output=await run()
    expect(targets).toHaveBeenLastCalledWith(expect.objectContaining({target:{width:32,height:32}}))
    output.release()
    owner.dispose()
  })
  it('transmits exact full RGBA frames, awaiting a slow sink and cancelling on failure',async()=>{
    const {host,run,owner}=setup('direct')
    let resolve!:()=>void
    const gate=new Promise<void>(done=>{resolve=done})
    host.putComposite.mockImplementationOnce(()=>gate).mockRejectedValueOnce(Error('encoder failed'))
    const pending=run()
    await vi.waitFor(()=>expect(host.putComposite).toHaveBeenCalledTimes(1))
    expect(render.mock.calls).toEqual([[500]])
    expect(host.putComposite.mock.calls[0][2].byteLength).toBe(4096)
    resolve()
    await expect(pending).rejects.toThrow(/Frame 2 at 750.00 ms/)
    expect(host.cancelExport).toHaveBeenCalledExactlyOnceWith('file')
    expect(host.finishMovieFile).not.toHaveBeenCalled()
    owner.dispose()
  })
  it('reuses only the verified prefix of the same visual source',async()=>{
    const {host,scene,options,run,owner}=setup('saved',2)
    const output=await run()
    expect(output.value.reusedFrames).toBe(2)
    expect(host.putComposite.mock.calls.map(([,i,,time])=>[i,time])).toEqual([[2,1000],[3,1250]])
    const key=await movieSourceKey(scene,options)
    expect(await movieSourceKey(scene,{...options,scale:2})).not.toBe(key)
    scene.composition.width=64
    expect(await movieSourceKey(scene,options)).not.toBe(key)
    output.release()
    owner.dispose()
  })
  it('measures disposable windows without production recovery or publishing',async()=>{
    const {host,scene,options,owner}=setup('direct')
    const result=await owner.run((scope,signal)=>sampleMovie(host,scene,options,scope,signal))
    expect(host.beginMovieFile).toHaveBeenCalledWith(expect.objectContaining({destination:'sample'}))
    expect(result.value.movieBytes).toBe(70)
    result.release()
    owner.dispose()
  })
})
