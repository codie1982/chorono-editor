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

/** Decode the final file independently. A high or low picture coincides
 * with the tone or silence for every 10 s block, including both sides of
 * the former 600 s cutoff. AAC padding is excluded via presentation time. */
function verifyMarkers(file,fps) {
  const decode = args=>execFileSync('ffmpeg',['-v','error','-i',file,...args,'-'],{maxBuffer:16*1024**2})
  const gray=decode(['-an','-vf','scale=1:1,format=gray','-f','rawvideo'])
  const pcm=decode(['-vn','-ar','8000','-ac','1','-f','s16le'])
  assert.equal(gray.length,720*fps)
  for(let second=10;second<720;second+=10) {
    for(const side of [-1,1]) {
      const frame=second*fps+(side<0?-1:0)
      const active=Math.floor(frame/(fps*10))%2===0
      assert.equal(gray[frame]>128,active,'image at '+frame)
      let power=0
      const center=Math.round((frame+.5)*8000/fps)
      for(let i=center-80;i<center+80;i++)power+=pcm.readInt16LE(2*i)**2
      assert.equal(Math.sqrt(power/160)>1000,active,'audio at '+frame)
    }
  }
}

for(const [fps,sampleRate] of [[24,44100],[24,48000],[30,48000]])test('verify twelve minutes at '+fps+' fps and '+sampleRate+' Hz with actual stereo audio',
  {skip:!process.env.CHORONO_TEST_LONG_MOVIE,timeout:600000},async t=>{
    const profile=await mkdtemp(join(tmpdir(),'chorono-duration-'))
    t.after(()=>rm(profile,{recursive:true,force:true}))
    const runtime=resolve(process.env.CHORONO_TEST_VIDEO||'build/integrated-render')
    const frameCount=720*fps,width=64,height=64
    const signal=new AbortController().signal
    const movie=await beginMovieFile({runtime,profile},{version:2,method:'direct',destination:'exports',
      format:'mp4',width,height,frameCount,startTimeMs:1000,durationMs:720000,fps,sampleRate},signal)
    t.after(()=>movie.dispose())
    const silence=tone(sampleRate),sound=tone(sampleRate)
    for(let i=0;i<sampleRate*10;i++){
      const sample=Math.round(8000*Math.sin(i*2*Math.PI*440/sampleRate))
      sound.writeInt16LE(sample,44+4*i)
      sound.writeInt16LE(sample,46+4*i)
    }
    await assert.rejects(movie.audio(1,sound),/window/)
    for(let i=0;i<72;i++)await movie.audio(i*sampleRate*10,i%2===0?sound:silence)
    const frame=Buffer.alloc(width*height*4,255)
    for(let i=0;i<frameCount;i++){
      if(i%(fps*10)===0)frame.fill(i%(fps*20)===0?255:0)
      frame.fill(i%256,0,3)
      await movie.put(i,frame,1000+i*1000/fps)
    }
    const result=await movie.finish()
    assert.equal(result.stagedBytes,0)
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',result.path]))
    const [video,audio]=streams
    assert.equal(+video.nb_read_frames,frameCount)
    assert.equal(+video.duration,720)
    assert.equal(result.audioFrames,720*sampleRate)
    assert.equal(+audio.sample_rate,sampleRate)
    assert.equal(audio.channels,2)
    assert.ok(Math.abs(+audio.duration-720)<0.024)
    verifyMarkers(result.path,fps)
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
