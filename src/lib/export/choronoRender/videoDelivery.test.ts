import {it,expect} from 'vitest'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {zipSync} from 'fflate'
import {encodeWav} from '../../audio/wav'
import {deliveryHeader,validateMix} from './videoDelivery'
import {finishIntegratedVideo} from './IntegratedRenderServer'
import {nativeTool} from '../../../../packages/desktop/render/toolPaths.cjs'

it('rejects mismatched mix profiles, invented fields and silent PCM',()=>{
  const h={version:1,format:'mov',codec:'hevc',sampleRate:48000,durationMs:8000}
  expect(deliveryHeader(JSON.stringify(h),1600000).wavBytes).toBe(1536044)
  for(const bad of [{durationMs:-1},{format:'webm',codec:'vp9',sampleRate:44100},{codec:'vp9'},{path:'other'}])
    expect(()=>deliveryHeader(JSON.stringify({...h,...bad}),1600000)).toThrow()
  expect(()=>deliveryHeader(JSON.stringify(h),123)).toThrow(/Incomplete/)
  const wav=encodeWav({sampleRate:48000,length:1,numberOfChannels:2,getChannelData:()=>new Float32Array(1)})
  expect(()=>validateMix(wav,48000)).toThrow(/silent/)
})

/** Exercise the actual ZIP worker, binary body split, encoder and independent
 * decoder. Use a white video flash and 20 ms audio burst at the same source
 * instant, including the leading boundary of a trimmed [2,5) work area. */
it.runIf(process.env.CHORONO_TEST_VIDEO)('keeps audio and visual markers on the same clock',async()=>{
  const runtime=resolve(process.env.CHORONO_TEST_VIDEO!)
  const dir=await mkdtemp(join(tmpdir(),'av63-'))
  const run=(args:string[])=>execFileSync(nativeTool(runtime,'ffmpeg'),['-v','error',...args],{maxBuffer:8*1024**2})
  try {
    for(const [format,codec,fps,sampleRate,start,end] of [
      ['mp4','h264',24,48000,0,8],['mov','hevc',24,48000,2,5],
      ['mp4','hevc',30000/1001,44100,0,3],['mov','h264',24,44100,0,3],['webm','vp9',24,48000,2,5],
    ] as const) {
      const w=end===8?1280:128,h=end===8?720:72
      const png=(color:string)=>run(['-f','lavfi','-i','color='+color+':s='+w+'x'+h,'-frames:v','1','-c:v','png','-f','image2pipe','-'])
      const black=png('black'),white=png('white')
      const n=Math.ceil((end-start)*fps),length=(end-start)*sampleRate
      const pcm=new Float32Array(length)
      const marks=[.25,2,Number(end)-.25].filter(t=>t>=start).map(t=>t-start)
      for(const t of marks)for(let i=0;i<sampleRate/50;i++)pcm[Math.round(t*sampleRate)+i]=Math.sin(i*2*Math.PI*1000/sampleRate)*.65
      const mix=encodeWav({sampleRate,length,numberOfChannels:2,getChannelData:()=>pcm})
      const flashes=marks.map(t=>Math.round(t*fps))
      const archive=zipSync(Object.fromEntries(Array.from({length:n},(_,i)=>['frame_'+(i+1)+'.png',flashes.includes(i)?white:black])),{level:0})
      const body=new Blob([new Uint8Array(archive),mix])
      const header=JSON.stringify({version:1,format,codec,sampleRate,durationMs:(end-start)*1000})
      const result=await finishIntegratedVideo(runtime,body.stream(),body.size,'AV63',fps,new AbortController().signal,header)
      const path=join(dir,'test.'+format)
      await writeFile(path,new Uint8Array(await result.arrayBuffer()))
      const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path],{encoding:'utf8'}))
      expect(streams).toHaveLength(2)
      expect(streams[0].codec_name).toBe(codec)
      expect(streams[1].codec_name).toBe(format==='webm'?'opus':'aac')
      expect(streams[1].channels).toBe(2)
      expect(Number(streams[1].sample_rate)).toBe(sampleRate)
      const pixels=run(['-i',path,'-vf','scale=1:1,format=gray','-fps_mode','passthrough','-f','rawvideo','-'])
      expect(pixels.length).toBe(n)
      const sound=run(['-i',path,'-ac','1','-f','f32le','-'])
      const decoded=new Float32Array(sound.buffer,sound.byteOffset,sound.length/4)
      expect(Math.abs(decoded.length-length)).toBeLessThanOrEqual(1024)
      const offsets=flashes.map((frame,i)=>{
        expect(pixels[frame]).toBeGreaterThan(200)
        const at=decoded.findIndex((v,j)=>j>=Math.max(0,marks[i]*sampleRate-sampleRate/fps)&&Math.abs(v)>.2)
        expect(at).toBeGreaterThanOrEqual(0)
        expect(Math.abs(at/sampleRate-frame/fps)).toBeLessThanOrEqual(1/fps)
        return Math.round(1000*(at/sampleRate-frame/fps)*100)/100
      })
      console.log(format,codec,n,length,'marker offsets ms',offsets)
    }
  } finally {await rm(dir,{recursive:true,force:true})}
},120000)
