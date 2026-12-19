const test=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {resolve}=require('node:path')
const {beginFrameStream,validateStream}=require('./frameStream.cjs')
const {nativeTool}=require('./toolPaths.cjs')

const request={version:1,width:64,height:64,frameCount:24,fps:24,format:'mp4',codec:'h264',durationMs:1000,maxBytes:1024**2}
const vendor={frameName:i=>'frame_'+String(i).padStart(6,'0')+'.png',checkPNG(png,w,h) {
  assert.equal(png.readUInt32BE(16),w)
  assert.equal(png.readUInt32BE(20),h)
}}

test('reject invalid movie parameters and PCM before creating any files',()=>{
  assert.equal(validateStream(request).codec,'h264')
  for(const change of [{version:2},{width:63},{fps:0},{durationMs:850},{frameCount:1},{maxBytes:2**31},
    {format:'raw'},{sampleRate:48000},{audio:new Uint8Array(10)},{audio:new Uint8Array(192044),sampleRate:48000},
    {width:4096,height:4096,frameCount:120,durationMs:5000}])
    assert.throws(()=>validateStream({...request,...change}))
})

test('reject incomplete, out-of-order and aborted sessions',async t=>{
  const stop=new AbortController()
  const movie=await beginFrameStream(vendor,'',request,stop.signal)
  t.after(()=>movie.dispose())
  await assert.rejects(movie.put(1,new Uint8Array()),/next PNG/)
  await assert.rejects(movie.finish(),/missing frames/)
  stop.abort()
  await assert.rejects(movie.put(0,new Uint8Array()),/abort/i)
  await assert.rejects(movie.finish(),/abort/i)
  await movie.dispose()
})

test('send distinct first and last frames with stereo sound through the packaged encoder',
  {skip:!process.env.CHORONO_TEST_VIDEO,timeout:60000},async t=>{
    const runtime=resolve(process.env.CHORONO_TEST_VIDEO)
    const ffmpeg=(...args)=>execFileSync(nativeTool(runtime,'ffmpeg'),['-v','error',...args])
    const png=c=>ffmpeg('-f','lavfi','-i','color='+c+':size=64x64','-frames:v','1','-c:v','png','-f','image2pipe','-')
    const black=png('black'),white=png('white')
    const audio=Buffer.alloc(192044)
    audio.write('RIFF');audio.write('WAVEfmt ',8);audio.write('data',36)
    for(const [i,x] of [[4,192036],[16,16],[20,0x20001],[24,48000],[28,192000],[32,0x100004],[40,192000]])
      audio.writeUInt32LE(x,i)
    for(let i=0;i<48000;i++)audio.writeInt16LE(Math.round(Math.sin(i*Math.PI/24)*8000),44+i*4)
    const signal=new AbortController().signal
    const stream=await beginFrameStream(vendor,runtime,{...request,audio,sampleRate:48000},signal)
    t.after(()=>stream.dispose())
    for(let i=0;i<24;i++)await stream.put(i,i===23?white:black)
    const result=await stream.finish()
    const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json','-'],{input:result.bytes}))
    assert.equal(streams[0].nb_frames,'24')
    assert.equal(streams[1].codec_name,'aac')
    assert.equal(streams[1].sample_rate,'48000')
    assert.equal(streams[1].channels,2)
    const raw=execFileSync(nativeTool(runtime,'ffmpeg'),['-v','error','-i','pipe:0','-vf','scale=1:1,format=gray','-f','rawvideo','-'],{input:result.bytes})
    assert.equal(raw.length,24)
    assert.ok(raw[0]<10&&raw[22]<10&&raw[23]>240)
  })
