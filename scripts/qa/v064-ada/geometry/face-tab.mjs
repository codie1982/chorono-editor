import assert from 'node:assert/strict'
import { join,resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { smoke,openGraphicsCanvas,chooseCommand } from '../../../../packages/desktop/smoke.mjs'
import { beginFolder } from '../../../../packages/desktop/document-smoke.mjs'
import { digest } from '../rig.mjs'

const [, , root,target,mode] = process.argv
const out = resolve(target)
const report = JSON.parse(await readFile(join(root,'rig.json')))
const create = mode === 'copy'
await smoke(async ctx => {
  const { page } = ctx
  await beginFolder(ctx,'Ada Face Review')
  await openGraphicsCanvas(page)
  const button = (owner,name) => owner.getByRole('button',{ name,exact:true })
  const open = async action => (await Promise.all([page.waitForEvent('filechooser'),action()]))[0]
  try {
    if (!create) {
      const picker = await open(() => chooseCommand(page,'File','Open Scene JSON…'))
      page.on('dialog',async dialog => {
        if (dialog.type() === 'confirm' && dialog.message().startsWith('Replace the current workspace?')) await dialog.accept()
        else await dialog.dismiss()
      })
      await picker.setFiles(resolve(root,'Ada-3D.chorono.json'))
      await page.getByText('Loaded scene from Ada-3D.chorono.json',{exact:true}).waitFor()
    }
    await button(page.getByRole('navigation',{name:'Editor mode'}),'3D Modeling & Animation').click()
    if (create) {
      const picker = await open(() => button(page,'Open GLB / glTF').click())
      await picker.setFiles(resolve(root,'../Ada-64-02/Ada-Face64.glb'))
    } else {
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
    if (create) {
      await inspector.getByText('64-02 calibrated preset',{exact:true}).click()
      const build = button(inspector,'Create editable face copy')
      await build.scrollIntoViewIfNeeded()
      await shot('face-geometry')
      const path = join(ctx.profile,'Face-copy.chorono.json')
      await ctx.application.evaluate(({BrowserWindow},file) => {
        BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_event,item)=>item.setSavePath(file))
      },path)
      await build.click()
      await inspector.getByText('Open the saved 3D project to test the new targets.',{exact:true}).waitFor()
      let project
      for (let i=0;i<80 && !project;i++) {
        try { project = JSON.parse(await readFile(path)) }
        catch (error) {
          if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
          await page.waitForTimeout(100)
        }
      }
      assert.ok(project,'The project download did not complete.')
      const rig = project.projectModelScenes[0].model3d.content.instances.primary
      assert.equal(rig.revision,report.revision)
      assert.equal(digest(Buffer.from(project.assets.find(a=>a.id === rig.assetId).url.split(',')[1],'base64')),report.revision)
      assert.deepEqual(rig.face.morphs,report.binding.morphs)
    } else {
      await button(inspector,'Blink L').click()
      await button(inspector,'Smile').click()
      await inspector.getByText('Face preview',{exact:true}).waitFor()
      await page.waitForTimeout(600)
      await shot('face-tools')
      await button(inspector,'Save face rig').click()
      await inspector.getByText('Saved face controls',{exact:true}).waitFor()
      await button(inspector,'O').click()
      await button(inspector,'Cancel face preview').click()
      await inspector.getByText('Saved face controls',{exact:true}).waitFor()
    }
  } catch (error) {
    await page.screenshot({path:join(out,'failed-'+mode+'.png')})
    console.log((await page.locator('body').innerText()).slice(-900))
    throw error
  }
})
