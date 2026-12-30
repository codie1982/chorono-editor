import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { digest } from './rig.mjs'

/** Mux the original P44 audio and the verified, unretimed 24 fps PNGs.
 * Browser output is limited to the static captions and matte. Two detail
 * views sample the same 168×60 window in the full-resolution inputs. */
const [root, audio] = process.argv.slice(2)
const plate = join(root,'comparison-layout.png')
const browser = await chromium.launch()
try {
  const page = await browser.newPage({viewport:{width:1440,height:832}})
  await page.setContent(`<!doctype html><html lang="tr"><meta charset="utf-8">
    <style>
    body{margin:0;background:#101823;font:20px -apple-system,BlinkMacSystemFont,sans-serif;
      color:#b1c2d7;font-variant-numeric:tabular-nums}
    section{position:absolute;top:0;width:672px;height:832px}
    header,footer,aside{display:flex;align-items:center;justify-content:space-between}
    header{height:86px} b{font-size:30px;color:white;letter-spacing:-.6px}
    b:before{display:inline-block;content:"";background:#f8b46d;width:6px;height:24px;margin-right:14px;border-radius:3px}
    .after b:before{background:#63dbce} main,div{background:#28394e;height:378px}
    aside{height:68px;font-weight:500;color:#d9e6f6} div{height:240px}
    footer{position:absolute;bottom:0;height:60px;left:36px;right:36px;font-size:18px}
    </style>
    <section style="left:36px"><header><b>Önce</b>Tek kare denoising</header>
    <main></main><aside>Göz detayı<span>4×</span></aside><div></div></section>
    <section style="left:732px" class="after"><header><b>Sonra</b>Tek kare + temporal denoising</header>
    <main></main><aside>Göz detayı<span>4×</span></aside><div></div></section>
    <footer><span>CHORONO &nbsp; / &nbsp; Ada &nbsp; · &nbsp; P44</span><span>CPU PBR &nbsp; · &nbsp; 4 SPP &nbsp; · &nbsp; OIDN %80 &nbsp; · &nbsp; 24 fps</span></footer>`)
  await page.screenshot({path:plate})
} finally {
  await browser.close()
}
const input = dir=>['-framerate','24','-start_number','0','-i',join(root,dir,'%d.png')]
const run = args=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y',...args])
const report = []

/** Verify exact stream lengths after encoding and fully decode the result. */
async function encode(name, args, graph, track) {
  const output=join(root,name+'.mp4')
  run([...args,'-i',audio,'-filter_complex_threads','2','-filter_complex',graph,
    '-map','[v]','-map',track+':a:0','-t','6','-c:v','libx264','-pix_fmt','yuv420p','-preset','medium',
    '-crf','12','-threads','3','-c:a','aac','-b:a','192k','-movflags','+faststart',output])
  const {streams}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',output]))
  const [video,sound]=streams
  if(video.codec_name!=='h264' || video.avg_frame_rate!=='24/1' || Number(video.nb_frames)!==144 ||
      Number(video.duration)!==6 || sound.codec_name!=='aac' || Number(sound.duration)!==6 ||
      sound.channels!==2 || Number(sound.sample_rate)!==48000)throw Error(JSON.stringify(streams))
  run(['-xerror','-i',output,'-f','null','-'])
  report.push({name,sha256:digest(await readFile(output)),frames:144,fps:24,duration:6,
    width:video.width,height:video.height,audio:'AAC stereo 48 kHz'})
}

for(const dir of ['Before','After']){
  await encode('Ada-P44-'+dir,input(dir),
    'color=c=0x28394e:s=448x252:r=24:d=6,format=rgb24[bg];'+
    '[bg][0:v]overlay=shortest=1:format=rgb,scale=896:504:flags=lanczos,format=yuv420p[v]',1)
}
const filters = []
for(const [i,x] of [36,732].entries()){
  const previous=i?'b0':'2:v'
  filters.push('['+i+':v]split[f'+i+'][e'+i+']',
    '[f'+i+']scale=672:378:flags=lanczos[portrait'+i+']',
    '[e'+i+']crop=168:60:140:104,scale=672:240:flags=lanczos[eyes'+i+']',
    '['+previous+'][portrait'+i+']overlay='+x+':86:format=rgb:shortest=1[a'+i+']',
    '[a'+i+'][eyes'+i+']overlay='+x+':532:format=rgb:shortest=1[b'+i+']')
}
filters.push('[b1]format=yuv420p[v]')
await encode('Ada-P44-Comparison',[...input('Before'),...input('After'),'-loop','1','-framerate','24','-i',plate],
  filters.join(';'),3)
run(['-i',join(root,'Ada-P44-Comparison.mp4'),'-vf','select=eq(n\\,27)','-frames:v','1',join(root,'preview.png')])
await writeFile(join(root,'videos.json'),JSON.stringify(report,null,2))
console.log(report)
