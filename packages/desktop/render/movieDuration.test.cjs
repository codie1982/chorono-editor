const test=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {join,resolve}=require('node:path')
const {tmpdir}=require('node:os')
const {mkdtemp,rm}=require('node:fs/promises')
const {beginMovieFile}=require('./movieFile.cjs')

/** Stereo 10-second PCM window. Alternating silent and active windows catch
 * offset mistakes, missing silence and accidental rejection of silent clips. */
function tone(rate) {
  const data=Buffer.alloc(44+rate*40)
  data.write('RIFF');data.write('WAVEfmt ',8);data.write('data',36)
  for(const [offset,value] of [[4,data.length-8],[16,16],[20,0x20001],[24,rate],[28,rate*4],[32,0x100004],[40,data.length-44]])
    data.writeUInt32LE(value,offset)
  return data
}

for(const fps of [24,30])test('verify ten minutes at '+fps+' fps with actual stereo audio',
  {skip:!process.env.CHORONO_TEST_LONG_MOVIE,timeout:600000},async t=>{
    const profile=await mkdtemp(join(tmpdir(),'chorono-duration-'))
    t.after(()=>rm(profile,{recursive:true,force:true}))
    const runtime=resolve(process.env.CHORONO_TEST_VIDEO||'build/integrated-render')
    const sampleRate=fps===24?44100:48000
    const frameCount=600*fps,width=64,height=64
    const signal=new AbortController().signal
    const movie=await beginMovieFile({runtime,profile},{version:2,method:'direct',destination:'exports',
      format:'mp4',width,height,frameCount,startTimeMs:1000,durationMs:600000,fps,sampleRate},signal)
    t.after(()=>movie.dispose())
    const silence=tone(sampleRate),sound=tone(sampleRate)
    for(let i=0;i<sampleRate*10;i++){
      const sample=Math.round(8000*Math.sin(i*2*Math.PI*440/sampleRate))
      sound.writeInt16LE(sample,44+4*i)
      sound.writeInt16LE(sample,46+4*i)
    }
    await assert.rejects(movie.audio(1,sound),/window/)
    for(let i=0;i<60;i++)await movie.audio(i*sampleRate*10,i%2===0?sound:silence)
    const frame=Buffer.alloc(width*height*4,255)
    for(let i=0;i<frameCount;i++){
      frame.fill(i%256,0,3)
      await movie.put(i,frame,1000+i*1000/fps)
    }
    const result=await movie.finish()
    assert.equal(result.stagedBytes,0)
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',result.path]))
    const [video,audio]=streams
    assert.equal(+video.nb_read_frames,frameCount)
    assert.equal(+video.duration,600)
    assert.equal(+audio.sample_rate,sampleRate)
    assert.equal(audio.channels,2)
    assert.ok(Math.abs(+audio.duration-600)<0.024)
    console.log({fps,width,height,frames:+video.nb_read_frames,videoSec:video.duration,audioSec:audio.duration,
      sampleRate,audioFrames:result.audioFrames,movieBytes:result.movieBytes})
  })

/** One second of UHD at 24 fps tests the real RGBA pipe independently of
 * long-duration audio. Each write completes before reusing the source buffer. */
test('encode and probe a 3840 × 2160 stream', {
  skip: !process.env.CHORONO_TEST_LONG_MOVIE, timeout: 180000,
}, async t => {
  const profile = await mkdtemp(join(tmpdir(), 'chorono-uhd-'))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const runtime = resolve(process.env.CHORONO_TEST_VIDEO || 'build/integrated-render')
  const width = 3840, height = 2160, fps = 24
  const movie = await beginMovieFile({runtime, profile}, {
    version: 2, method: 'direct', destination: 'exports', format: 'mp4',
    width, height, frameCount: fps, startTimeMs: 0, durationMs: 1000, fps,
  }, new AbortController().signal)
  t.after(() => movie.dispose())
  const frame = Buffer.alloc(width * height * 4)
  for (let i = 0; i < fps; i++) {
    frame.fill(Buffer.from([i * 10, 10, 255 - i * 10, 255]))
    await movie.put(i, frame, i * 1000 / fps)
  }
  const output = await movie.finish()
  const [video] = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames',
    '-show_streams', '-of', 'json', output.path])).streams
  assert.deepEqual([video.width, video.height, +video.nb_read_frames, +video.duration], [width, height, fps, 1])
})
