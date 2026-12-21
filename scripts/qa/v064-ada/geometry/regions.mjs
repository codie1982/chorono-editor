import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {SphereGeometry,Color} from 'three'
import {smoke,openGraphicsCanvas,chooseCommand,createNamedScene,finishNumericPrimitive} from '../../../../packages/desktop/smoke.mjs'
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
  const project=join(out,'Pip-Face.chorono.json')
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
    if (mode==='reopen') {
      const viewport=page.getByRole('region',{name:'3D viewport 1',exact:true})
      await button(viewport,'Viewport settings').click()
      await viewport.getByRole('combobox',{name:'View source',exact:true}).selectOption('preset:front')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(500)
      const bounds=await viewport.locator('canvas').first().boundingBox()
      if (bounds) {
        await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2)
        await page.mouse.wheel(0,-185)
      }
      for (const label of ['Blink L','Smile','Raise R','Puff L']) await button(inspector,label).click()
      await inspector.getByText('Face preview',{exact:true}).waitFor()
      await page.waitForTimeout(500)
      await shot('expressions')
      await button(inspector,'Save face rig').click()
      await inspector.getByText('Saved face controls',{exact:true}).waitFor()
      return
    }
    await button(inspector,'Select face regions').click({timeout:8000})
    const dialog=page.getByRole('dialog',{name:'Face regions'})
    const canvas=dialog.locator('canvas')
    await dialog.getByText('Preparing surface…').waitFor({state:'hidden'})
    await page.waitForTimeout(600)
    await shot('before')
    if (await dialog.getByRole('alert').count()) throw Error(await dialog.getByRole('alert').innerText())
    const bounds=await canvas.boundingBox()
    const scale=Math.min(bounds.width,bounds.height)/(2.14*Math.hypot(1.06,.9105,.7985))
    const move=(x,y,steps=1)=>page.mouse.move(bounds.x+bounds.width/2+x*scale,bounds.y+bounds.height/2+(.0305-y)*scale,{steps})
    const place=async(label,x,y,w,h)=>{
      await button(dialog,label).click()
      await move(x-w,y-h)
      await page.mouse.down()
      await move(x+w,y+h,8)
      await page.mouse.up()
      await page.waitForTimeout(100)
      if (await dialog.getByRole('alert').count()) throw Error(await dialog.getByRole('alert').innerText())
    }
    if (mode==='ada') {
      await place('Left cheek',.175,.632,.052,.035)
    } else if (mode==='native') {
      await place('Left eye',.33,.11,.16,.18)
      await place('Right eye',-.33,.11,.16,.18)
      await place('Mouth',0,-.29,.27,.12)
    } else {
      for (const [side,d] of [['Left',1],['Right',-1]]) {
        await place(side+' eye',d*.371,.133,.169,.194)
        await place(side+' brow',d*.392,.386,.159,.054)
        await place(side+' cheek',d*.586,-.145,.132,.073)
      }
      await place('Mouth',0,-.36,.235,.093)
    }
    await button(dialog,'Undo').click()
    await button(dialog,'Redo').click()
    await page.waitForTimeout(350)
    await shot('after')
    if (mode==='static') {
      await button(dialog,'Left brow').click()
      await button(dialog,'Test Raise').click()
      await shot('brow')
      await button(dialog,'Neutral').click()
      await button(dialog,'Left cheek').click()
      await button(dialog,'Test Puff').click()
      await shot('cheek')
      await button(dialog,'Neutral').click()
      await button(dialog,'Original').click()
      await button(dialog,'Original').click()
    }
    const file=mode==='static'?project:join(out,mode+'-Face.chorono.json')
    await ctx.application.evaluate(({BrowserWindow},file)=>{
      BrowserWindow.getAllWindows()[0].webContents.session.once('will-download',(_event,item)=>item.setSavePath(file))
    },file)
    await button(dialog,'Save face copy').click()
    await dialog.getByText(/to animate these targets/).or(dialog.getByRole('alert')).waitFor({timeout:25000})
    if (await dialog.getByRole('alert').count()) throw Error(await dialog.getByRole('alert').innerText())
    let copy
    for (let i=0;i<80 && !copy;i++) {
      try {copy=JSON.parse(await readFile(file))}
      catch (error) {
        if (error.code!=='ENOENT' && !(error instanceof SyntaxError)) throw error
        await page.waitForTimeout(100)
      }
    }
    const actor=copy.projectModelScenes[0].model3d.content.instances.primary
    assert.equal(Object.keys(actor.face.morphs).length,mode==='ada'?1:mode==='native'?7:11)
    console.log(actor.face.morphs)
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    await button(inspector,'Select face regions').waitFor({timeout:3000})
  } catch (error) {
    await shot('failure')
    console.log((await page.locator('body').innerText()).slice(-1100))
    throw error
  }
})
