import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from 'playwright/test'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { chooseCommand, dockPanelWindow, openExportFormat, openGraphicsCanvas,
  selectTestOutput, smoke } from '../../packages/desktop/smoke.mjs'

const dir=await mkdtemp(join(process.cwd(),'build/qa-v063-export-panel-'))
console.log('Evidence',dir)

/** Exercise the actual Electron window, change its width, then dock during
 * encoding and inspect the published file independently from React state. */
await smoke(async ctx=>{
  const {application,page}=ctx
  await beginFolder(ctx,'Export panel')
  await openGraphicsCanvas(page)
  const panel=await openExportFormat(application,page,'SVG')
  const child=panel.page()
  child.setDefaultTimeout(12000)
  assert.equal(await child.evaluate(()=>typeof require),'undefined')
  assert.equal(await page.locator('dialog[open]').count(),0)
  const nav=panel.getByRole('navigation',{name:'Output formats'})
  const formats=await nav.getByRole('button').allTextContents()
  assert.deepEqual(formats,['Image (PNG / WebP / JPEG)','SVG','Lottie JSON','dotLottie (.lottie)',
    'After Effects Project','Image Sequence (ZIP)','Render','Standalone HTML','Web Player Scene (JSON)','Runtime JSON'])
  for(const format of formats){
    const button=nav.getByRole('button',{name:format,exact:true})
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed','true')
    await expect(panel.locator('h3').first()).toBeVisible()
  }
  await nav.getByRole('button',{name:'Render',exact:true}).click()
  await panel.getByLabel('Encoding method').selectOption('direct')
  await panel.getByLabel('Video quality').selectOption('compact')
  await child.screenshot({path:join(dir,'window.png')})
  const native=await application.browserWindow(child)
  await native.evaluate(win=>win.setContentSize(350,520))
  await expect(panel.getByLabel('Output format',{exact:true})).toHaveValue('render')
  assert.ok(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1))
  const quality = panel.getByLabel('Video quality')
  await quality.scrollIntoViewIfNeeded()
  const bottom = await quality.evaluate(node => node.getBoundingClientRect().bottom)
  const top = await panel.getByRole('button',{name:'Render MP4',exact:true})
    .evaluate(node => node.getBoundingClientRect().top)
  assert.ok(bottom <= top, 'The action bar must not cover the scrolled video settings')
  await child.screenshot({path:join(dir,'narrow.png')})
  await page.bringToFront()
  const before=application.windows().length
  await chooseCommand(page,'File','Export…')
  assert.equal(application.windows().length,before)
  const output=join(dir,'dock.mp4')
  await selectTestOutput(application,output)
  const frames=Number((await panel.innerText()).match(/([\d,]+) frames ·/)[1].replaceAll(',',''))
  await panel.getByRole('button',{name:'Render MP4',exact:true}).click()
  await panel.getByRole('progressbar').waitFor()
  await dockPanelWindow(child,page)
  const dock=page.getByRole('region',{name:'2D Export',exact:true})
  await expect(dock.getByLabel('Video quality')).toHaveValue('compact')
  await expect(dock.getByLabel('Encoding method')).toHaveValue('direct')
  await dock.getByRole('progressbar').scrollIntoViewIfNeeded().catch(()=>{})
  await page.screenshot({path:join(dir,'docked.png')})
  await expect.poll(async()=>stat(output).then(s=>s.size,()=>0),{timeout:150000}).toBeGreaterThan(32)
  const count=execFileSync('ffprobe',['-v','error','-count_frames','-select_streams','v:0',
    '-show_entries','stream=nb_read_frames','-of','csv=p=0',output])
  assert.equal(Number(count),frames)
  await expect(dock).toBeVisible()
  await expect(dock.getByLabel('Output format',{exact:true})).toBeEnabled()
  await chooseCommand(page,'File','Export…')
  assert.equal(application.windows().length,before-1)
  const [again]=await Promise.all([application.waitForEvent('window'),
    page.getByRole('button',{name:'Open Export in Window',exact:true}).click()])
  await expect(again.getByLabel('Video quality')).toHaveValue('compact')
  const resumed = join(dir,'close-window.mp4')
  await selectTestOutput(application,resumed)
  await again.getByRole('button',{name:'Render MP4',exact:true}).click()
  await again.getByRole('progressbar').waitFor()
  await again.close()
  await expect(dock).toBeVisible()
  await expect.poll(async()=>stat(resumed).then(s=>s.size,()=>0),{timeout:150000}).toBeGreaterThan(32)
  await expect(dock.getByLabel('Output format',{exact:true})).toBeEnabled()
  const [floating]=await Promise.all([application.waitForEvent('window'),
    page.getByRole('button',{name:'Open Export in Window',exact:true}).click()])
  await expect(floating.getByLabel('Video quality')).toHaveValue('compact')
  const modes=page.getByRole('navigation',{name:'Editor mode'})
  for(const name of ['3D Modeling & Animation','Image Editor']){
    await modes.getByRole('button',{name,exact:true}).click()
    await expect(dock).toBeHidden()
    await expect.poll(()=>floating.isClosed()).toBe(true)
    assert.equal(application.windows().some(win=>win!==page&&!win.isClosed()&&win.url()==='about:blank'),false)
  }
  await modes.getByRole('button',{name:'2D Graphics & Animation',exact:true}).click()
  await openGraphicsCanvas(page)
  await chooseCommand(page,'File','Export…')
  await expect(dock).toBeVisible()
  console.log('Verified 2D export formats, window focus, resize, dock, undock, mode isolation and movie frames',frames)
})
