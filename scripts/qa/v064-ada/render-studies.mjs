import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { digest } from './rig.mjs'

const [, , root, dialogue, out] = process.argv
const source = await readFile(join(root,'Ada-Face64.chorono.json'),'utf8')
const report = JSON.parse(await readFile(join(root,'rig.json')))
const embedded = JSON.parse(source).assets.find(a=>a.id==='ada_face64_glb')
assert.equal(digest(Buffer.from(embedded.url.split(',')[1],'base64')),report.revision)
const bundle = await build({entryPoints:['scripts/qa/v064-ada/study.mjs'],platform:'browser',bundle:true,
  write:false,format:'iife',logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'}})
const sample = process.argv.includes('--sample')
await mkdir(out,{recursive:true})
const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
  for (const [name,count,start,inspect] of [
    ['P44',144,56,[0,44,56,72,143]],['P94',168,48,[7,48,72,143,167]],['P69-71',192,0,[0,37,43,44,159,160,191]],
  ]) {
    if (process.env.SHOT && process.env.SHOT!==name) continue
    const dir = join(out,name)
    await mkdir(dir,{recursive:false})
    const page = await browser.newPage()
    page.on('pageerror',e=>console.error(e.message.slice(0,240)))
    await page.route('http://localhost/study',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
    await page.goto('http://localhost/study')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    const wav = join(dir,name+'.wav')
    let marks, audio
    if (start) {
      marks = JSON.parse(await readFile(join(dialogue,name+'.json')))
      execFileSync('ffmpeg',['-loglevel','error','-n','-i',join(dialogue,name+'.mp3'),'-af',
        'aresample=48000,adelay='+start*2000+'S:all=1,apad,atrim=end_sample='+count*2000,'-ac','2','-c:a','pcm_s16le',wav])
      audio = (await readFile(wav)).toString('base64')
    } else {
      const original = JSON.parse(source).assets.find(a=>a.id==='melodi')
      await writeFile(wav,Buffer.from(original.url.split(',')[1],'base64'))
    }
    const {loaded,...evidence} = await page.evaluate(([source,params])=>window.loadStudy(source,params),[source,{name,count,start,marks,audio}])
    await writeFile(join(dir,name+'.chorono.json'),loaded)
    const request = async i=>Buffer.from(await page.evaluate(f=>window.studyFrame(f),i),'base64')
    const hashes = {}
    for (const i of inspect) {
      const bytes = await request(i)
      await writeFile(join(dir,i+'.png'),bytes)
      hashes[i] = digest(bytes)
      console.log(name,i,bytes.length)
    }
    for (const i of inspect.slice().reverse()) assert.equal(digest(await request(i)),hashes[i],name+' reverse '+i)
    if (!sample) {
      const mp4 = join(dir,name+'.mp4')
      const proc = spawn('ffmpeg',['-nostdin','-loglevel','error','-n','-f','image2pipe','-framerate','24','-i','-','-i',wav,
        '-c:v','libx264','-threads','2','-crf','15','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',mp4],
        {stdio:['pipe','inherit','inherit']})
      const finished = once(proc,'exit')
      try {
        for (let i=0;i<count;i++) {
          const frame = await request(i)
          if (hashes[i]) assert.equal(digest(frame),hashes[i])
          if (!proc.stdin.write(frame)) await once(proc.stdin,'drain')
        }
      } finally { proc.stdin.end() }
      assert.equal((await finished)[0],0)
      const info = JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',mp4]))
      const [v,a] = info.streams
      assert.deepEqual([v.width,v.height,Number(v.nb_frames),v.r_frame_rate],[1280,720,count,'24/1'])
      assert.deepEqual([a.channels,Number(a.sample_rate),Number(a.duration_ts)],[2,48000,count*2000])
      evidence.streams = info.streams
    }
    await writeFile(join(dir,'report.json'),JSON.stringify({...evidence,hashes,count,sourceRevision:report.revision},null,2))
    await page.evaluate(()=>window.stopStudy())
    await page.close()
  }
} finally { await browser.close() }
