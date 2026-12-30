import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
const [, , fixture, out]=process.argv
const bundle=await build({entryPoints:['scripts/qa/v064-ada/stone-study.mjs'],platform:'browser',
  bundle:true,write:false,format:'iife',logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'}})
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage()
  await page.route('http://localhost/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html></html>'}))
  await page.goto('http://localhost/')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const report=await page.evaluate(raw=>window.checkStone(raw),await readFile(fixture,'utf8'))
  console.log(report)
  if(Math.max(report.current.ankle,report.current.slip,report.current.depth,report.current.gap)>.001)
    throw Error('Contact exceeds 1 mm')
  await mkdir(out,{recursive:false})
  for(const name of ['before','after']){
    await page.evaluate(key=>window.loadStudy(key==='before'?window.beforeStone:window.stoneScene,{}).then(()=>true),name)
    try {
      // Keep just 48 small compressed PNGs per clip. No raw video spool.
      const images=[]
      for(let i=0;i<48;i++){
        const frame=Buffer.from(await page.evaluate(f=>window.studyFrame(f),i),'base64')
        images.push(frame)
        if([0,12,36].includes(i))await writeFile(join(out,name+'-'+i+'.png'),frame)
      }
      execFileSync('ffmpeg',['-loglevel','error','-n','-f','image2pipe','-framerate','24','-i','-',
        '-c:v','libx264','-threads','2','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',
        join(out,name+'.mp4')],{input:Buffer.concat(images)})
    }finally{await page.evaluate(()=>window.stopStudy())}
  }
  execFileSync('ffmpeg',['-loglevel','error','-n','-i',join(out,'before.mp4'),'-i',join(out,'after.mp4'),
    '-filter_complex','hstack=inputs=2','-c:v','libx264','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',
    join(out,'comparison.mp4')])
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await writeFile(join(out,'Ada-Stone.chorono.json'),await page.evaluate(()=>window.stoneScene))
}finally{await browser.close()}
