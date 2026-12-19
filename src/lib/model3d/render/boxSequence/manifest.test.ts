import { expect,it } from 'vitest'
import { assertMatchingClock,sequenceAssets,sequenceIndex,sequenceSource } from './manifest'
import { sequencePng } from './reader'
import { checkSequence,packSequence,type SequenceJob } from './archive'
import { planModelRenderSequence } from '../modelRenderSequence'
import { selectModelBoxPicture } from '../../source/modelBoxSizing'
import { modelBoxScene } from '../../__tests__/modelBoxScene'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'

const cameras = new Map([['a','Left'],['b','Right']])
const shots = planModelRenderSequence([{cameraId:'a',firstFrame:0,lastFrame:44},
  {cameraId:'b',firstFrame:44,lastFrame:160},{cameraId:'a',firstFrame:160,lastFrame:191}],cameras,191).items
const job: SequenceJob = {id:'film',frameCount:192,completed:192,modelSourceHash:'key',state:'completed',fps:24,startMs:0,
  shots,settings:{width:1,height:1,format:'png',device:'cpu'},passes:['beauty','mask'],target:{mode:'only'}}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ8kAAAAASUVORK5CYII=','base64')

it('selects precise source frames across cuts, independent seeks and layer start, holding the last result',()=>{
  const layer={startMs:1500}
  for(const i of [191,0,159,160,43,44,0,...Array.from({length:192},(_,i)=>i)]) {
    const at=1500+i*1000/24
    expect(sequenceIndex(job,layer,at)).toBe(i)
    expect(sequenceIndex(job,layer,at-.001)).toBe(Math.max(0,i-1))
    expect(sequenceSource(job,i)).toEqual({cameraId:i>=44 && i<160?'b':'a',timeMs:i*1000/24})
  }
  expect(sequenceIndex(job,layer,20000)).toBe(191)
  const trimmed={...job,startMs:2000,cameraId:'a',shots:undefined}
  expect(sequenceSource(trimmed,sequenceIndex(trimmed,layer,1500))).toEqual({cameraId:'a',timeMs:2000})
})

it('refuses incomplete or stale jobs, absent coverage, shifted cuts and mismatched cameras',()=>{
  const ids=new Set(cameras.keys())
  const check=(patch:Partial<SequenceJob>)=>checkSequence(job,'key',ids,{job:{...job,...patch},pass:'mask'})
  check({})
  for(const change of [{completed:191},{modelSourceHash:'stale'},{passes:['beauty'] as const},{fps:25},
    {shots:shots.slice(1)},{shots:[...shots].reverse()},{shots:undefined,cameraId:'gone'}])
    expect(()=>check(change)).toThrow()
  expect(()=>checkSequence({...job,completed:1,frameCount:1},'key',ids)).toThrow(/sequence/)
  expect(()=>assertMatchingClock(job,{...job,cameraId:'a',shots:undefined})).toThrow(/camera/)
})

it('reopens indexed frames with unchanged alpha, identifies corrupted bytes, and preserves the free box dimensions',async()=>{
  const scene=modelBoxScene(0),layer=scene.layers[0]
  const packed=await packSequence(layer.id,job,async()=>png,()=>{})
  try {
    const body=Buffer.concat(Array(192).fill(png))
    const embedded={...packed.asset,url:'data:application/octet-stream;base64,'+body.toString('base64')}
    const view={kind:'sequence' as const,assetId:embedded.id,mask:{assetId:embedded.id,pass:'mask' as const}}
    const next=selectModelBoxPicture(layer,view,[embedded])
    expect(next.size).toEqual({width:1,height:1})
    expect(selectModelBoxPicture(next,{kind:'box-camera'},[]).size).toEqual(layer.size)
    const reopened=parseSceneJson(JSON.stringify({...scene,assets:[...scene.assets,embedded],layers:[next]}))
    const {color,mask}=sequenceAssets(view,reopened.assets)
    expect(mask).toBe(color)
    const signal=new AbortController().signal
    for (const i of [0,43,44,159,160,191]) expect(Buffer.from(await (await sequencePng(color,i,signal)).arrayBuffer())).toEqual(png)
    body[44*png.length+39]^=1
    await expect(sequencePng({...color,url:'data:application/octet-stream;base64,'+body.toString('base64')},44,signal)).rejects.toThrow(/Damaged/)
    expect(()=>sequenceAssets({...view,mask:{assetId:'lost',pass:'alpha'}},reopened.assets)).toThrow(/unavailable/)
  } finally {packed.release()}
})

it('holds one decoded sample per distinct channel through 192 final frames and releases after seeking', async()=>{
  const { VisualAssetService }=await import('../../../asset/visual')
  const { VisualMediaSession }=await import('../../../render/media/VisualMediaSession')
  const { withMediaFrame }=await import('../../../render/media/withMediaFrame')
  const { sequenceElementId }=await import('./manifest')
  await import('../../../registry/bootstrap')
  const scene=modelBoxScene(0),layer=scene.layers[0]
  const source=await packSequence(layer.id,job,async()=>png,()=>{})
  const asset={...source.asset,url:'data:application/octet-stream;base64,'+Buffer.concat(Array(192).fill(png)).toString('base64')}
  const mask={...asset,id:'separate',metadata:{...asset.metadata,modelSequence:{...asset.metadata!.modelSequence!,jobId:'second'}}}
  scene.assets.push(asset,mask)
  const select=(id:string)=>selectModelBoxPicture(layer,{kind:'sequence',assetId:asset.id,mask:{assetId:id,pass:'mask'}},scene.assets)
  let live=0, peak=0
  const service=new VisualAssetService({decoder:()=>{
    peak=Math.max(peak,++live)
    return {element:{} as HTMLImageElement,width:1,height:1,ready:Promise.resolve(),dispose(){live--}}
  }})
  const session=new VisualMediaSession(service)
  session.start()
  try {
    const ctx={canvas:{width:1920,height:1080}} as CanvasRenderingContext2D
    for (const id of [asset.id,mask.id]) {
      scene.layers=[select(id)]
      const expected=id===asset.id?1:2
      for (const i of [...Array.from({length:192},(_,i)=>i),44,159,0]) {
        await withMediaFrame(scene,i*1000/24,ctx,{rootIds:[layer.id]},assets=>{
          expect(assets.get(sequenceElementId(asset.id,i))).toBeDefined()
          expect(assets.get(sequenceElementId(id,i))).toBeDefined()
          expect(assets.get(sequenceElementId(id,(i+1)%192))).toBeUndefined()
          expect(live).toBe(expected)
          expect(service.getSnapshot().residency.retiredEntries).toBe(expected)
        },session)
      }
      expect(peak).toBe(expected)
    }
    scene.assets=scene.assets.filter(a=>a.id!==mask.id)
    await expect(withMediaFrame(scene,0,ctx,{rootIds:[layer.id]},()=>{},session)).rejects.toThrow(/Missing media/)
  } finally {
    session.stop()
    service.dispose()
    source.release()
  }
  expect(live).toBe(0)
})

it('cancels a pending read before publishing a partial source',async()=>{
  const abort=new AbortController()
  await expect(packSequence('layer',job,async i=>{
    if (i===2) abort.abort()
    return png
  },()=>abort.signal.throwIfAborted())).rejects.toThrow(/abort/i)
  await expect(packSequence('layer',job,async i=>i===44?new Uint8Array():png,()=>{})).rejects.toThrow(/frame 45/)
})

it('archives only actual PNG channels from a full-scene CPU data job', async () => {
  const native = { ...job, frameCount: 2, completed: 2, shots: undefined, cameraId: 'a',
    target: {mode: 'visible'}, passVersion: 2, passes: ['beauty','alpha','visibleMask','depth','normal'] as const }
  const packed = await packSequence('owner', native, async () => png, () => {})
  try {
    expect(packed.asset.metadata?.modelSequence?.passes).toEqual(['beauty','alpha'])
  } finally { packed.release() }
})

it('stores each unique project PNG once and validates it again on seek',async()=>{
  const {folderSequences}=await import('./folder')
  const packed=await packSequence('ada',job,async()=>png,()=>{})
  const signal=new AbortController().signal
  const stored=new Map<string,Uint8Array>()
  let writes=0
  try {
    // Node Blob URLs ignore byte ranges. Use the portable source path for
    // this transfer test. Desktop uses ranged reads on Chromium Blob URLs.
    const source={...packed.asset,url:'data:application/octet-stream;base64,'+
      Buffer.concat(Array.from({length:job.frameCount},()=>png)).toString('base64')}
    const urls=await folderSequences([source],async(k,v)=>{writes++;stored.set(k,v)},signal)
    expect(writes).toBe(1)
    const asset={...packed.asset,url:urls.get(source.url)!}
    const reused: string[] = []
    await folderSequences([asset,asset], async()=>{throw Error('Unexpected PNG upload')}, signal,
      async(kind, hashes)=>{expect(kind).toBe('frame'); reused.push(...hashes)})
    expect(reused).toEqual(Array.from(stored.keys()))
    expect(asset.url).toMatch(/^chorono-sequence:[0-9a-f]{64}$/)
    const {vi}=await import('vitest')
    try {
      vi.stubGlobal('choronoProjects',{readSequenceFrame:(digest:string)=>stored.get(digest)})
      expect((await sequencePng(asset,191,signal)).size).toBe(png.length)
      const bytes=Array.from(stored.values())[0]
      bytes[bytes.length-1]^=1
      await expect(sequencePng(asset,3,signal)).rejects.toThrow('Damaged')
    }finally{vi.unstubAllGlobals()}
  }finally{packed.release()}
})
