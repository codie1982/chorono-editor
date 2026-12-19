import { describe, expect, it, vi } from 'vitest'
import { binaryModelBytes, triangleDocument } from '../../__tests__/fixtures'
import { readModelDocument } from '../../source/readModelDocument'
import { captureScene, maxFrames } from './capture'
import { events, watch } from './events'
import { digest, RenderClient, type Settings } from './client'

const settings: Settings = { project:'Motion', width:96,height:96,shader:'toon',antiAliasing:'standard',samples:4,frames:3,fps:12,format:'sequence' }
const signal = new AbortController().signal
const frame = new Uint8Array([137,80,78,71,13,10,26,10])

/** A moving, self-contained mesh and a real output camera for the CPU smoke. */
function sample(x:number, power?:number) {
  const doc = triangleDocument()
  const bytes = new Float32Array([-1,-1,0,1,-1,0,0,1,0])
  doc.buffers = [{byteLength:bytes.byteLength}]
  doc.nodes[0].translation = [x,0,0]
  doc.nodes.push({camera:0,translation:[0,0,5],name:'Chorono Output'})
  doc.cameras = [{type:'perspective',perspective:{yfov:0.8,znear:0.01,zfar:100}}]
  doc.scenes[0].nodes.push(1)
  if (power !== undefined) {
    doc.nodes.push({ translation:[power,0,2], extras:{choronoLight:{version:1}},
      extensions:{KHR_lights_punctual:{light:0}} })
    doc.scenes[0].nodes.push(2)
    doc.extensions = {KHR_lights_punctual:{lights:[{type:'point',intensity:power}]}}
    doc.extensionsUsed = ['KHR_lights_punctual']
  }
  return new Uint8Array(binaryModelBytes(doc,new Uint8Array(bytes.buffer)))
}

describe('server CPU render',() => {
  it('uses the selected time basis and one immutable GLB clip',async () => {
    const release = vi.fn(), capture = vi.fn(async (time:number) => sample((time-100)/100-0.8))
    const glb = await captureScene(async () => ({capture,release}), settings,100,signal,vi.fn())
    const doc = readModelDocument(glb.buffer)
    expect(doc.json.animations[0].channels[0].target).toEqual({node:0,path:'translation'})
    expect(doc.json.animations[0].samplers[0].interpolation).toBe('STEP')
    expect(capture.mock.calls.map(([t])=>t)).toEqual([100,100+1000/12,100+2000/12])
    expect(release).toHaveBeenCalledOnce()
    expect(maxFrames(1920,1080)).toBe(86)
    expect(maxFrames(32,32)).toBe(1800)
  })

  it('captures point-only animation at frame centres after worker negotiation', async () => {
    const release = vi.fn()
    const prepare = async () => ({release, capture:async (t:number) => sample(0,Math.round(t*12/1000))})
    await expect(captureScene(prepare,settings,0,signal,vi.fn())).rejects.toThrow('pointTracks')
    const caps = vi.fn(async () => true)
    const glb = await captureScene(prepare,settings,0,signal,vi.fn(),caps)
    const {json} = readModelDocument(glb.buffer)
    expect(json.extras.choronoPointTracks).toEqual({version:1,fps:12,
      tracks:[{index:0,rows:[[0,0,2,0],[1,0,2,1],[2,0,2,2]]}]})
    expect(json.nodes[2].translation).toEqual([0,0,2])
    expect(json.animations).toBeUndefined()
    expect(caps).toHaveBeenCalledOnce()
    expect(release).toHaveBeenCalledTimes(2)
  })

  it('releases assets and rejects unsupported changing geometry',async () => {
    const release = vi.fn()
    const capture = async (time:number) => { const bytes = sample(time); if (time) bytes[bytes.length-1] = 1; return bytes }
    await expect(captureScene(async () => ({capture,release}),settings,0,signal,vi.fn())).rejects.toThrow('fixed geometry')
    expect(release).toHaveBeenCalledOnce()
  })

  it('stops before creating a server draft when disk is exhausted', async () => {
    const send = vi.fn(async () => Response.json({resourceBudget:{version:1, uploadBytes:0}}))
    await expect(new RenderClient(send).submit(settings,sample(0),signal,vi.fn())).rejects.toThrow('insufficient storage')
    expect(send).toHaveBeenCalledOnce()
  })

  it('sends only CPU settings and hashes the uploaded bytes before queueing',async () => {
    const scene = sample(0)
    const send = vi.fn(async (_path:string,_options:unknown) => Response.json({jobId:'abc'}))
    const client = new RenderClient(send)
    const toonGI = { quality:'high' as const, strength:2.5 }
    await client.submit({ ...settings, toonGI },scene,signal,vi.fn())
    expect(send.mock.calls.map(([path])=>path)).toEqual(['/capabilities','/jobs','/jobs/abc/inputs/0','/jobs/abc/submit'])
    const request = send.mock.calls[1][1] as {key:string;body:string}
    expect(request.key).toHaveLength(36)
    expect(JSON.parse(request.body)).toMatchObject({engine:'cpu-embree',frames:3,toonGI,input:{sha256:await digest(scene),bytes:scene.length,type:'glb'}})
    expect(send.mock.calls[2][1]).toEqual({method:'PUT',body:scene})
  })

  it('reads split UTF-8 with CRLF, ignores comments and clears invalid cursors', async () => {
    const raw = new TextEncoder().encode(': heartbeat\r\n\r\nid:\r\nevent: render.sync\r\ndata: {"jobId":"İş"}\r\n\r\n')
    const response = new Response(new ReadableStream({start(c){ for (const n of Array.from(raw)) c.enqueue(Uint8Array.of(n)); c.close() }}))
    const list = []
    for await (const value of events(response)) list.push(value)
    expect(list).toEqual([{id:'',event:'render.sync',data:{jobId:'İş'}}])
  })

  it('reconnects, ignores other owners’ jobs, backfills and never duplicates PNG frames',async () => {
    let connections=0, completed=false
    const cursors:string[] = [], downloads:string[] = []
    const client = new RenderClient(async (path,options) => {
      if (path === '/events') {
        connections++
        cursors.push(options.cursor ?? '')
        const ready = 'event: render.ready\ndata: {}\n\n'
        if (connections === 1) return new Response(ready +
          'id: one\nevent: render.started\ndata: {"jobId":"a"}\n\n' +
          'event: render.frame.completed\ndata: {"jobId":"a","progress":{"frames":1,"fraction":0.3}}\n\n' +
          'event: render.frame.completed\ndata: {"jobId":"b","progress":{"frames":3}}\n\n')
        completed=true
        return new Response(ready)
      }
      if (path.includes('/frames/')) { downloads.push(path); return new Response(frame) }
      return Response.json({jobId:'a',settings,startedAt:'same',progress:{frames:completed?3:connections?1:0,fraction:0},
        state:completed?'completed':'rendering',artifact:{name:'frames.zip'}})
    })
    const onFrame = vi.fn()
    const artifact = await watch(client,'a',signal,{status:vi.fn(),progress:vi.fn(),frame:onFrame},0)
    expect(artifact.name).toBe('frames.zip')
    expect(cursors).toEqual(['','one'])
    expect(downloads).toEqual([0,1,2].map(i=>'/jobs/a/frames/'+i))
    expect(onFrame).toHaveBeenCalledTimes(3)
  })

  it('downloads MP4 only when complete and rejects corrupt files',async () => {
    const artifact = {name:'video.mp4',bytes:frame.length,sha256:await digest(frame)}
    const client = new RenderClient(async path => path.endsWith('mp4') ? new Response(frame)
      : Response.json({jobId:'a',artifact,state:'completed',settings:{...settings,format:'mp4'},progress:{frames:3,fraction:1}}))
    const onFrame = vi.fn()
    await watch(client,'a',signal,{status:vi.fn(),progress:vi.fn(),frame:onFrame})
    expect(onFrame).not.toHaveBeenCalled()
    expect((await client.download('a',artifact,signal))?.type).toBe('video/mp4')
    await expect(client.download('a',{...artifact,sha256:'bad'},signal)).rejects.toThrow('verification')
  })
})
