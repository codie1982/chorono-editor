import { build } from 'esbuild'
import { chromium } from 'playwright'
import { mkdir,readFile,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const [, , fixture, out] = process.argv
const source = await readFile(fixture,'utf8')
const bundle = await build({entryPoints:['scripts/qa/v064-ada/board-study.mjs'],platform:'browser',
  bundle:true,write:false,format:'iife',logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'}})
const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
  const page=await browser.newPage()
  await page.route('http://localhost/**',r=>r.fulfill({contentType:'text/html',body:'<html></html>'}))
  await page.goto('http://localhost/')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const {project,report}=await page.evaluate(raw=>window.checkBoard(raw),source)
  await mkdir(out,{recursive:false})
  await writeFile(join(out,'Pip-Board.chorono.json'),project)
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  console.log(report)
  for(let i=0;i<48;i++){
    const png=await page.evaluate(n=>window.studyFrame(n),i)
    await writeFile(join(out,'frame-'+i+'.png'),Buffer.from(png,'base64'))
  }
  await page.evaluate(()=>window.stopStudy())
  execFileSync('ffmpeg',['-v','error','-framerate','24','-i',join(out,'frame-%d.png'),
    '-pix_fmt','yuv420p','-c:v','libx264','-crf','15','-movflags','+faststart',join(out,'Pip-Board.mp4')])
  if(await readFile(fixture,'utf8')!==source) throw Error('Pip source changed')
} finally {await browser.close()}
