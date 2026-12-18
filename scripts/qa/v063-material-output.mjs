import { join, resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { expect } from 'playwright/test'
import { smoke, resizeWindow, openGraphicsCanvas, createNamedScene, chooseCommand, finishNumericPrimitive } from '../../packages/desktop/smoke.mjs'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'

const output = resolve(process.argv[2] ?? 'build/qa-material-output')
await mkdir(output,{ recursive: true })

/** Check both directions using only the visible desktop controls. Own the
 * temporary project and profile through smoke(), preserving the open editor. */
await smoke(async ctx => {
  const { application, page } = ctx
  const button = (scope,name) => scope.getByRole('button',{name,exact:true})
  try {
    await beginFolder(ctx,'Material output controls')
    await openGraphicsCanvas(page)
    await resizeWindow(application,page,1440,900)
    await button(page.getByRole('navigation',{name:'Editor mode'}),'3D Modeling & Animation').click()
    await createNamedScene(page,'Toon slots')
    await chooseCommand(page,'Create','Box')
    await finishNumericPrimitive(page)
    await page.getByRole('tab',{name:'Modifiers',exact:true}).click()
    const stack=page.getByRole('region',{name:'Modifier stack'})
    await stack.getByRole('combobox',{name:'Add modifier'}).selectOption('optimize')
    await expect(stack.getByRole('img',{name:'Input · 12'})).toBeVisible()
    await expect(stack.getByRole('img',{name:'Output · 12'})).toBeVisible()
    await stack.screenshot({path:join(output,'mesh-optimize.png')})
    const toolbar = page.getByRole('toolbar',{name:'3D modeling tools',exact:true})
    const nav = page.getByRole('navigation',{name:'3D workspace · Beta',exact:true})
    const settings = page.getByRole('region',{name:'Chorono Render settings',exact:true})
    const renderer = settings.getByRole('region',{ name:'Renderer',exact:true })
    const open = button(renderer,'Edit Material Output')
    const surface = page.getByRole('combobox',{name:'Surface family',exact:true})
    await button(toolbar,'Render Settings').click()
    await expect(open).toBeEnabled()
    await open.press('Enter')
    await expect(page.getByRole('region',{name:'Material graph',exact:true})).toBeVisible()
    await button(page,'Cartoon Film').click()
    await expect(surface).toHaveValue('celToon')
    await button(page,'Add painted region').click()
    const paint=page.getByRole('img',{name:'Paint region in UV0'})
    await paint.click()
    await button(page,'Protect').click()
    await paint.click({position:{x:15,y:30}})
    await expect(button(page,'Clear 2/256')).toBeVisible()
    const view=page.getByRole('combobox',{name:'CPU render view'})
    await view.selectOption('mask')
    await expect(page.getByText(/Output includes this diagnostic view/)).toBeVisible()
    await view.selectOption('composite')
    await paint.scrollIntoViewIfNeeded()
    await page.screenshot({path:join(output,'slot.png')})
    await button(nav,'Modeling').click()
    await button(toolbar,'Render Settings').click()
    await renderer.getByRole('combobox',{name:'Render engine'}).selectOption('cpu-embree')
    const shader = renderer.getByRole('combobox',{name:'Shader'})
    await shader.selectOption('toon')
    await expect(renderer).toContainText('Material · Cel Toon · Output · Cel Toon')
    await page.screenshot({path:join(output,'settings.png')})
    await shader.selectOption('pbr')
    await expect(renderer).toContainText('Slot ramp inactive')
    await open.click()
    await expect(surface).toHaveValue('celToon')
    console.log('Render Settings → Material Output → Cartoon Film → CPU Toon → PBR, slot kept.')
  } catch (error) {
    await page.screenshot({path:join(output,'failure.png')}).catch(()=>{})
    throw error
  }
})
