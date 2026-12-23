import {readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'

/** Produce a self-contained local report using only native render PNGs and
 * independent numeric measurements. Validate both responsive layouts before
 * exporting the two comparison sheets. No scene or render is modified. */
const [root,previous]=process.argv.slice(2).map(p=>resolve(p))
const json=async name=>JSON.parse(await readFile(join(root,name+'.json'),'utf8'))
const score=await json('paired-score'), spread=await json('spread'), extra=await json('holdout'), controls=await json('controls')
const png=async path=>'data:image/png;base64,'+(await readFile(path)).toString('base64')
const frames={}
for(const side of ['a','b']){
  for(let seed=1000;seed<=1015;seed++){
    const paths=[previous,root].map(dir=>join(dir,'Max',String(seed),side,'filtered.png'))
    frames[side+seed]=await Promise.all(paths.map(png))
  }
}
const template=await readFile(new URL('./denoise-view.html',import.meta.url),'utf8')
const portrait=await Promise.all(['Before','After'].map(key=>png(join(root,'Portrait',key,'filtered.png'))))
const data=JSON.stringify({score,spread,extra,controls,frames,portrait}).replaceAll('<','\\u003c')
const pagePath=join(root,'index.html')
await writeFile(pagePath,template.replace('/*MEASUREMENTS*/',()=>data))
const browser=await chromium.launch()
try{
  const page=await browser.newPage({viewport:{width:1088,height:980},deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(pathToFileURL(pagePath).href)
  const loaded=async()=>page.evaluate(async()=>{
    await Promise.all([...document.images].map(img=>img.decode()))
    return [...document.images].map(img=>img.naturalWidth)
  })
  assert.deepEqual(await loaded(),[384,384,64,64])
  for(const [id,name] of [['portraits','portraits'],['detail','right-eye']])
    await page.locator('#'+id).screenshot({path:join(root,name+'.png')})
  for(const side of ['a','b']){
    await page.getByTestId(side).click()
    assert.ok(await page.locator('#bars button span').evaluateAll(bars=>
      bars.length===32 && bars.every(b=>b.offsetHeight<=b.parentElement.clientHeight)))
    for(let n=1000;n<=1015;n++){
      await page.selectOption('#seed',String(n))
      assert.deepEqual(await loaded(),[384,384,64,64])
      const expected=score[side].samples[n][4096].fraction
      assert.ok((await page.locator('#newgain').innerText()).includes((expected*100).toFixed(2).replace('.',',')))
    }
  }
  await page.setViewportSize({width:390,height:820})
  assert.ok(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
