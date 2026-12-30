import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const out = process.argv[2]
const bundle = await build({entryPoints:['scripts/qa/v064-ada/character-study.mjs'],platform:'browser',
  bundle:true,write:false,format:'iife',logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'}})
const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
  for (const name of ['P44','P94','P69-71']) {
    const page = await browser.newPage()
    try {
      await page.route('http://localhost/study',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
      await page.goto('http://localhost/study')
      await page.addScriptTag({content:bundle.outputFiles[0].text})
      const source=await readFile(join(out,name,name+'.chorono.json'),'utf8')
      const report=await page.evaluate(raw=>window.checkCharacter(raw),source)
      console.log(name,report)
      if(name==='P69-71') await writeFile(join(out,name,'P69-71-linked.chorono.json'),await page.evaluate(()=>window.preservedFlight))
      await writeFile(join(out,name,'character.json'),JSON.stringify(report,null,2))
    } finally {await page.close()}
  }
} finally {await browser.close()}
