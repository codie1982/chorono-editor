const test=require('node:test')
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs/promises')
const {join,resolve}=require('node:path')
const {tmpdir}=require('node:os')
const {videoProfile}=require('./videoProfiles.cjs')
const {encodeVideo,videoCapabilities}=require('./videoEncoder.cjs')
const {nativeTool}=require('./toolPaths.cjs')

test('validate compatible video settings and bounded bitrate',()=>{
  assert.equal(videoProfile('mov',{codec:'hevc'}).encoder,'libx265')
  for(const options of [{codec:'vp9'},{codec:'-i'},{quality:'max'},{bitrateKbps:0},{bitrateKbps:999999}])
    assert.throws(()=>videoProfile('mp4',options))
  assert.throws(()=>videoProfile('unknown'))
})

test('encode and independently probe the packaged video profiles',{skip:!process.env.CHORONO_TEST_VIDEO,timeout:90000},async t=>{
  const runtime=resolve(process.env.CHORONO_TEST_VIDEO)
  const directory=await fs.mkdtemp(join(tmpdir(),'chorono-encode-'))
  t.after(()=>fs.rm(directory,{recursive:true,force:true}))
  const profiles=await videoCapabilities(runtime)
  assert.equal(profiles.length,5)
  const signal=new AbortController().signal
  const source={directory,width:64,height:64,frameCount:6,from:2,rate:'24'}
  const binary=nativeTool(runtime,'ffmpeg')
  execFileSync(binary,['-v','error','-f','lavfi','-i','testsrc=size=64x64:rate=24','-frames:v','9','-start_number','0',join(directory,'frame_%06d.png')])
  for(const {format,codec} of profiles) {
    const target=join(directory,codec+'.'+format)
    await encodeVideo(runtime,source,target,format,{codec,quality:'high'},signal)
    const report=JSON.parse(execFileSync('ffprobe',['-v','error','-count_frames','-show_streams','-show_format','-of','json',target]))
    const [video]=report.streams
    assert.equal(video.codec_name,codec)
    assert.equal(video.nb_read_frames,'6')
    assert.equal(video.width,64)
    assert.equal(video.r_frame_rate,'24/1')
    if(format==='mov')assert.equal(report.format.tags.major_brand,'qt  ')
    if(format==='mp4')assert.notEqual(report.format.tags.major_brand,'qt  ')
    if(codec==='hevc')assert.equal(video.codec_tag_string,'hvc1')
    console.log(format,codec,video.nb_read_frames,video.r_frame_rate)
  }
  await assert.rejects(encodeVideo(runtime,{...source,width:33},join(directory,'odd.mp4'),'mp4',{},signal),/even/)
  const abort=new AbortController()
  abort.abort()
  await assert.rejects(encodeVideo(runtime,source,join(directory,'cancel.mp4'),'mp4',{},abort.signal),/abort/i)
})
