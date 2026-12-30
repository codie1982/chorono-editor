import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {SphereGeometry,Color} from 'three'
import {smoke,saveProject,openGraphicsCanvas,chooseCommand,createNamedScene,finishNumericPrimitive} from '../../../../packages/desktop/smoke.mjs'
import {beginFolder} from '../../../../packages/desktop/document-smoke.mjs'

const out=resolve(process.argv[2]), mode=process.argv[3] ?? 'static'
await mkdir(out,{recursive:true})

/** A new rig-free character made of ellipsoids. All nodes share one sphere
 * accessor and have nonuniform local scales. No eyes, brows, cheeks or mouth. */
async function bear() {
  const geometry=new SphereGeometry(1,48,32)
  const buffers=[],bufferViews=[],accessors=[]
  const add=(attribute,type,bounds={})=>{
    const bytes=Buffer.from(attribute.array.buffer)
    buffers.push({uri:'data:application/octet-stream;base64,'+bytes.toString('base64'),byteLength:bytes.length})
    bufferViews.push({buffer:buffers.length-1,byteLength:bytes.length})
    return accessors.push({bufferView:bufferViews.length-1,count:attribute.count,type,
      componentType:attribute.array instanceof Uint16Array ? 5123 : 5126,...bounds})-1
  }
  const attributes={POSITION:add(geometry.attributes.position,'VEC3',{min:[-1,-1,-1],max:[1,1,1]}),
    NORMAL:add(geometry.attributes.normal,'VEC3')}
  const indices=add(geometry.index,'SCALAR')
  const materials=['#cc8151','#a35039','#ffda9d','#432831'].map(hex=>({
    pbrMetallicRoughness:{baseColorFactor:[...new Color(hex).toArray(),1],metallicFactor:0,roughnessFactor:.85},
  }))
  const meshes=materials.map((_,material)=>({primitives:[{attributes,indices,material}]}))
  const nodes=[{name:'Head',mesh:0,scale:[1,.88,.72]},
    {name:'Muzzle',mesh:2,translation:[0,-.285,.592],scale:[.456,.325,.225]},
    {name:'Nose',mesh:3,translation:[0,-.153,.795],scale:[.14,.086,.082]}]
  for (const side of [-1,1]) {
    nodes.push({name:'Ear '+side,mesh:0,translation:[.74*side,.624,0],scale:[.32,.317,.16]},
      {name:'Inner ear '+side,mesh:1,translation:[.754*side,.63,.113],scale:[.219,.219,.091]})
  }
  const path=join(out,'Pip.gltf')
  await writeFile(path,JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],
    nodes,meshes,buffers,bufferViews,accessors,materials}))
  geometry.dispose()
  return path
}

await smoke(async ctx=>{
  const {page}=ctx
  const shot=name=>page.screenshot({path:join(out,mode+'-'+name+'.png'),animations:'disabled'})
  const button=(owner,name)=>owner.getByRole('button',{name,exact:true})
  const open=async action=>(await Promise.all([page.waitForEvent('filechooser'),action()]))[0]
  await beginFolder(ctx,'Face region review')
  await openGraphicsCanvas(page)
  const project=resolve(process.argv[4] ?? join(out,'Pip-Face.chorono.json'))
  try {
    if (mode==='reopen') {
      const picker=await open(()=>chooseCommand(page,'File','Open Scene JSON…'))
      page.on('dialog',async dialog=>dialog.type()==='confirm'?dialog.accept():dialog.dismiss())
      await picker.setFiles(project)
      await page.getByText('Loaded scene from Pip-Face.chorono.json',{exact:true}).waitFor()
    }
    await button(page.getByRole('navigation',{name:'Editor mode'}),'3D Modeling & Animation').click()
    if (mode==='reopen') {
      await page.getByRole('list',{name:'Project 3D scenes',exact:true}).locator('button.desktop-viewport-open').first().click()
    } else if (mode==='native') {
      await createNamedScene(page,'Face native')
      const viewport=page.getByRole('region',{name:'3D viewport 1',exact:true})
      await button(viewport,'Add 3D object').click()
      await button(page,'Polygon / Primitive').press('ArrowDown')
      await button(page,'Add sphere').click()
      await finishNumericPrimitive(page)
    } else {
      const picker=await open(()=>button(page,'Open GLB / glTF').click())
      await picker.setFiles(mode==='ada' ? resolve('artifacts/Ada-64-02/Ada-Face64.glb') : await bear())
    }
    const nav=page.getByRole('navigation',{name:'3D workspace · Beta'})
    await nav.waitFor()
    const chooser=nav.getByRole('combobox',{name:'3D workspace',exact:true})
    if (await chooser.isVisible()) await chooser.selectOption({label:'IK / Rig'})
    else await button(nav,'IK / Rig').click()
    await page.getByRole('group',{name:'Rig task',exact:true}).getByText('Pose / Face',{exact:true}).click()
    const inspector=page.getByRole('region',{name:mode==='native'?'Native face tools':'Rig inspector',exact:true})
    await button(inspector,'Face Rig').click()
    if (mode==='reopen' || mode==='ada') {
      const viewport=page.getByRole('region',{name:'3D viewport 1',exact:true})
      if (mode==='ada') await button(page.getByRole('region',{name:'Rig skeleton',exact:true}),'mixamorig:Head').click()
      await button(viewport,'Viewport settings').click()
      await viewport.getByRole('combobox',{name:'View source',exact:true}).selectOption('preset:front')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(500)
      const frame=button(viewport,'Frame selection')
      if (mode==='ada' && await frame.isVisible() && await frame.isEnabled()) await frame.click()
      await page.waitForTimeout(500)
      const bounds=await viewport.locator('canvas').first().boundingBox()
      if (bounds) {
        await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2)
        await page.mouse.wheel(0,-185)
      }
    }
    const tools=inspector.getByRole('region',{name:'Face helpers'})
    assert.equal(await button(inspector,'Blink L').count(),0)
    const bind=async(name,x,y,w,h)=>{
      await button(tools,'+ Add helper').click({timeout:10000})
      const dialog=page.getByRole('dialog',{name:'Surface helper'})
      await dialog.getByLabel('Helper name').fill(name)
      const canvas=dialog.locator('canvas')
      await page.waitForTimeout(450)
      const bounds=await canvas.boundingBox()
      const scale=Math.min(bounds.width,bounds.height)/(2.14*Math.hypot(1.06,.9105,.7985))
      const move=(dx,dy,steps=1)=>page.mouse.move(bounds.x+bounds.width/2+dx*scale,bounds.y+bounds.height/2+(.0305-dy)*scale,{steps})
      await move(x-w,y-h)
      await page.mouse.down()
      await move(x+w,y+h,8)
      await page.mouse.up()
      await page.waitForTimeout(350)
      if (await dialog.getByRole('alert').count()) throw Error(await dialog.getByRole('alert').innerText())
      if (mode==='reopen') {
        for (const [label,value] of [['Closure (%)','0'],['Move Y (%)','25']]) {
          const field=dialog.getByRole('textbox',{name:label,exact:true})
          await field.dblclick()
          await field.fill(value)
          await field.press('Enter')
        }
      }
      await shot('weights')
      await button(dialog,'Undo').click()
      await button(dialog,'Redo').click()
      await button(dialog,'Weights').click()
      await shot('before')
      await button(dialog,'Full effect').click()
      await page.waitForTimeout(350)
      await shot('after')
      if (mode==='native') {
        const file=join(out,'native-rig.chorono.json')
        await ctx.application.evaluate(({BrowserWindow},file)=>{
          BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_event,item)=>item.setSavePath(file))
        },file)
        await button(dialog,'Save rig project').click()
        await dialog.getByText(/to create and wire controls/).waitFor({timeout:15000})
        await page.waitForTimeout(450)
        const model=JSON.parse(await readFile(file)).projectModelScenes[0].model3d
        assert.equal(Object.keys(model.content.instances.primary.face.helpers).length,1)
        await button(dialog,'Close').click()
        return
      }
      await button(dialog,'Bind helper').click()
      await button(tools,name+' · Edit').waitFor({timeout:6000})
    }
    if (mode==='native') {await bind('Move',.15,.12,.35,.28);return}
    if (mode==='static') await bind('Muzzle',0,-.31,.63,.48)
    if (mode==='ada') await bind('Cheek',.175,.632,.115,.1)
    if (mode==='reopen') await bind('Brow',.392,.43,.28,.19)
    const add=async(name,kind)=>{
      await tools.getByLabel('Control name').fill(name)
      await button(tools,'+ Add '+kind).click()
    }
    await add('Close','slider')
    await add('Lift','button')
    const slider=tools.getByRole('slider',{name:'Close'})
    await slider.waitFor({timeout:4000})
    await tools.getByText('Wire Parameters',{exact:true}).click()
    const wire=tools.getByRole('region',{name:'3D Wire Parameters'})
    const connect=async(source,target)=>{
      if(target) await tools.getByLabel('Face target').selectOption({label:target})
      const group=wire.getByLabel('Wire source object')
      const label=(await group.locator('option').allTextContents()).find(x=>x.includes('Face input'))
      assert.ok(label)
      await group.selectOption({label})
      await wire.getByLabel('Wire source channel').selectOption({label:source})
      await shot('wire')
      await button(wire,'Add wire').click()
      await wire.getByText('Wire added.',{exact:true}).waitFor({timeout:4000})
    }
    await connect(mode==='reopen'?'Lift':'Close')
    if (mode==='reopen') {
      await connect('Close','Blink left')
      await connect('Close','Blink right')
      await connect('Lift','Raise right brow')
    }
    await tools.getByText('Wire Parameters',{exact:true}).click()
    await slider.press('Home')
    await page.waitForTimeout(500)
    await shot('open')
    await slider.press('End')
    await button(tools,'Lift').click()
    await page.waitForTimeout(500)
    await shot('closed')
    assert.equal(await slider.inputValue(),'1')
    assert.equal(await button(tools,'Lift').getAttribute('aria-pressed'),'true')
    assert.match(await tools.locator('output').first().innerText(),/100%/)
    console.log(await tools.innerText())
    if (mode==='reopen') {
      await slider.press('Home')
      await button(tools,'Lift').click()
      await button(page,'Apply & return').click()
      const file=join(ctx.profile,'Pip-Wire.chorono.json')
      const doc=await saveProject(ctx.application,page,file)
      const model=doc.projectModelScenes[0].model3d
      assert.equal(model.wires.connections.length,4)
      const face=model.content.instances.primary.face
      assert.equal(Object.keys(face.inputs).length,2)
      const original=JSON.parse(await readFile(project))
      assert.equal(model.content.instances.primary.revision,original.projectModelScenes[0].model3d.content.instances.primary.revision)
      assert.equal(Object.values(face.helpers)[0].y,25)
      await writeFile(join(out,'Pip-Wire.chorono.json'),await readFile(file))
      const picker=await open(()=>chooseCommand(page,'File','Open Scene JSON…'))
      await picker.setFiles(file)
      await page.getByText('Loaded scene from Pip-Wire.chorono.json',{exact:true}).waitFor()
      if (!await nav.isVisible()) {
        const gallery=page.getByRole('list',{name:'Project 3D scenes',exact:true})
        if (!await gallery.isVisible()) await button(page.getByRole('navigation',{name:'Editor mode'}),'3D Modeling & Animation').click()
        await gallery.locator('button.desktop-viewport-open').first().click()
      }
      if (await chooser.isVisible()) await chooser.selectOption({label:'IK / Rig'})
      else await button(nav,'IK / Rig').click()
      await page.getByRole('group',{name:'Rig task',exact:true}).getByText('Pose / Face',{exact:true}).click()
      await button(inspector,'Face Rig').click()
      assert.equal(await slider.inputValue(),'0')
      assert.equal(await tools.locator('output').first().innerText(),'0%')
      await slider.press('End')
      await button(tools,'Lift').click()
      assert.match(await tools.locator('output').first().innerText(),/100%/)
      await slider.press('Home')
      await button(tools,'Lift').click()
      await page.waitForTimeout(400)
      await shot('restored')
    }
  } catch (error) {
    await shot('failure')
    console.log((await page.locator('body').innerText()).slice(-1100))
    throw error
  }
})
