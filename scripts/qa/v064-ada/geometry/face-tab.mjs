import assert from 'node:assert/strict'
import { join,resolve } from 'node:path'
import { smoke,openGraphicsCanvas,chooseCommand } from '../../../../packages/desktop/smoke.mjs'
import { beginFolder } from '../../../../packages/desktop/document-smoke.mjs'

const [, , root,target,mode] = process.argv
const out = resolve(target)
await smoke(async ctx => {
  const { page } = ctx
  await beginFolder(ctx,'Ada Face Review')
  await openGraphicsCanvas(page)
  const button = (owner,name) => owner.getByRole('button',{ name,exact:true })
  const open = async action => (await Promise.all([page.waitForEvent('filechooser'),action()]))[0]
  try {
    {
      const picker = await open(() => chooseCommand(page,'File','Open Scene JSON…'))
      page.on('dialog',async dialog => {
        if (dialog.type() === 'confirm' && dialog.message().startsWith('Replace the current workspace?')) await dialog.accept()
        else await dialog.dismiss()
      })
      await picker.setFiles(resolve(root,'Ada-3D.chorono.json'))
      await page.getByText('Loaded scene from Ada-3D.chorono.json',{exact:true}).waitFor()
    }
    await button(page.getByRole('navigation',{name:'Editor mode'}),'3D Modeling & Animation').click()
    {
      const gallery = page.getByRole('list',{name:'Project 3D scenes',exact:true})
      await gallery.locator('button.desktop-viewport-open').first().click()
    }
    const nav = page.getByRole('navigation',{name:'3D workspace · Beta'})
    await nav.waitFor()
    const chooser = nav.getByRole('combobox',{name:'3D workspace',exact:true})
    if (await chooser.isVisible()) await chooser.selectOption({label:'IK / Rig'})
    else await button(nav,'IK / Rig').click()
    await page.getByRole('group',{name:'Rig task',exact:true}).getByText('Pose / Face',{exact:true}).click()
    const inspector = page.getByRole('region',{name:'Rig inspector',exact:true})
    const skeleton = page.getByRole('region',{name:'Rig skeleton',exact:true})
    await button(skeleton,'mixamorig:Head').click()
    await button(inspector,'Face Rig').click()
    const viewport = page.getByRole('region',{name:'3D viewport 1',exact:true})
    const frame = button(viewport,'Frame selection')
    if (await frame.isEnabled() && await frame.isVisible()) await frame.click()
    await page.waitForTimeout(800)
    const canvas = viewport.locator('canvas').first()
    const bounds = await canvas.boundingBox()
    if (bounds) {
      await page.mouse.move(bounds.x+bounds.width*.5,bounds.y+bounds.height*.30)
      await page.mouse.wheel(0,-460)
      await page.waitForTimeout(650)
    }
    const shot = name => page.screenshot({path:join(out,name+'.png'),animations:'disabled'})
    const tools = inspector.getByRole('region',{name:'Face helpers'})
    assert.equal(await button(inspector,'Blink L').count(),0)
    await tools.getByLabel('Control name').fill('Eyelid')
    await button(tools,'+ Add slider').click()
    const slider = tools.getByRole('slider',{name:'Eyelid'})
    await tools.getByText('Wire Parameters',{exact:true}).click()
    await tools.getByLabel('Face target').selectOption({label:'Blink left'})
    const wire = tools.getByRole('region',{name:'3D Wire Parameters'})
    const group = wire.getByLabel('Wire source object')
    const label = (await group.locator('option').allTextContents()).find(x=>x.includes('Face input'))
    assert.ok(label)
    await group.selectOption({label})
    await wire.getByLabel('Wire source channel').selectOption({label:'Eyelid'})
    await button(wire,'Add wire').click()
    await wire.getByText('Wire added.',{exact:true}).waitFor()
    await tools.getByText('Wire Parameters',{exact:true}).click()
    await slider.press('End')
    assert.equal(await slider.inputValue(),'1')
    await page.waitForTimeout(600)
    await shot('face-tools')
  } catch (error) {
    await page.screenshot({path:join(out,'failed-'+mode+'.png')})
    console.log((await page.locator('body').innerText()).slice(-900))
    throw error
  }
})
