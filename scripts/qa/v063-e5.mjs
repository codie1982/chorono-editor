import assert from 'node:assert/strict'
import {copyFile,mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {beginFolder} from '../../packages/desktop/document-smoke.mjs'
import {exerciseDesktopMCP} from '../../packages/desktop/mcp-smoke.mjs'
import {chooseCommand,openGraphicsCanvas,resizeWindow,smoke} from '../../packages/desktop/smoke.mjs'

const root=await mkdtemp(resolve('build/qa-v063-e5-'))
const [, , fixture,raw]=process.argv
console.log(root)

/** Exercise the same Electron worker as a person opening a heavy GLB.
 * Cancel the first run. The next attempt must be independent. */
async function importLarge(page){
  await page.getByRole('navigation',{name:'Editor mode'}).getByRole('button',{name:'3D Modeling & Animation'}).click()
  const dialog=page.getByRole('dialog',{name:'Optimize and import GLB'})
  for(const cancel of [true,false]){
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),cancel?
      chooseCommand(page,'File','Optimize and Import GLB…'):page.getByRole('button',{name:'Open GLB / glTF',exact:true}).click()])
    await picker.setFiles(resolve(raw))
    if(!cancel)await dialog.getByRole('checkbox',{name:/Limit base color/}).check()
    await dialog.getByRole('button',{name:'Preview LOD'}).click()
    if(cancel){
      await dialog.getByRole('button',{name:'Cancel'}).click()
      await dialog.waitFor({state:'hidden'})
    }
  }
  await dialog.getByRole('status').filter({hasText:'1080162 → 26000'}).waitFor({timeout:30000})
  const status=await dialog.getByRole('status').innerText()
  console.log(status)
  const fileSize=Number(status.match(/([\d.]+) MiB file/)?.[1])
  assert.ok(fileSize>0 && fileSize<8.59,'Expected a smaller file with the 1024px base color budget')
  await dialog.screenshot({path:join(root,'optimize.png')})
  await dialog.getByRole('button',{name:'Import',exact:true}).click()
  await page.getByRole('navigation',{name:'3D workspace · Beta'}).waitFor({timeout:30000})
  await page.screenshot({path:join(root,'imported.png')})
  console.log('Heavy GLB cancelled, reprocessed and accepted')
}

/** Native modifier identity, topology readback, atomic Undo and evaluated GLB. */
async function stack(call,write){
  const {addedProjectModelSceneIds:[ownerId]}=await write('create_model3d_scene',{name:'Mesh QA'})
  const objectId='Grid'
  const mesh=async()=>JSON.parse((await call('get_model3d_mesh',{ownerId,objectId,limit:1})).content)
  const object=edit=>write('edit_model3d_object',{ownerId,edit:{...edit,objectId}})
  await object({operation:'add_primitive',kind:'plane'})
  for(const axis of ['x','z'])await object({operation:'set_segments',axis,count:8})
  const args={layerId:ownerId,objectId,edit:{kind:'add',type:'optimize',id:'m14'}}
  await write('run_script',{code:'scene.model.stack('+JSON.stringify(args)+')'})
  const {optimizations:[{report}]}=await mesh()
  assert.equal(report.before,128)
  assert.ok(report.after<128)
  console.log('M14 report',report)
  const glb=await call('export_model3d_glb',{ownerId,write:true,name:'Grid'})
  assert.ok(glb.reopened.meshes)
  await write('edit_model3d_modifier_stack',{...args,edit:{kind:'applyThrough',id:'m14'}})
  assert.equal((await mesh()).optimizations.length,0)
  await write('undo')
  assert.deepEqual((await mesh()).optimizations[0].report,report)
}

/** Keep all slot mutations in the temporary profile. Compare real CPU
 * renders at the same time and camera. No client credentials in evidence. */
async function portrait({profile},call,write,read){
  const projects=join(profile,'mcp','projects')
  await mkdir(projects,{recursive:true})
  await copyFile(fixture,join(projects,'Ada-E5.chorono.json'))
  await write('load_project',{name:'Ada-E5'})
  const ada=(await read()).scene.layers.find(l=>l.type==='model3d')
  const target={ownerId:ada.id,instanceId:'primary'}
  const {assetRevision,slots:[{nodeId,slotId,materialId}]}=await call('get_model3d_material',target)
  const address={...target,nodeId,slotId}
  const region={source:'paint',marks:[{u:.5,v:.5,radius:.42,value:.7},{u:.5,v:.5,radius:.15,value:0}],
    palette:['#ffbb99','#804433','#331122'],amount:.65,threshold:.37,shadow:'#746786',light:'#efefef',ink:.1}
  const hashes=new Set()
  for(const view of ['base','normal','lighting','contour','mask','composite']){
    const toon={family:'celToon',bands:3,threshold:.37,stops:[.72],keyGain:1,fillGain:.8,castShadow:false,receiveShadow:false,
      specular:0,rim:0,outline:1,view,region}
    const args={...address,materialId,assetRevision,edit:{kind:'surface',toon}}
    await write('run_script',{code:'scene.material.edit('+JSON.stringify(args)+')'})
    const slot=await call('get_model3d_material',address)
    assert.deepEqual(slot.surface.toon.region,region)
    const options={layerId:ada.id,settings:{...ada.model3d.render,width:640,height:360,samples:4,device:'cpu',shader:'toon',format:'png'},
      background:'transparent',target:{mode:'only',instanceId:'primary'},timeMs:500,cameraId:ada.model3d.sceneObjects.activeCameraId,
      passes:['beauty','alpha'],name:'Ada-'+view}
    let job=await call('start_model3d_render',options)
    for(let i=0;i<500 && job.state==='rendering';i++){
      await delay(300)
      job=await call('get_model3d_render_job',{jobId:job.jobId})
    }
    assert.equal(job.state,'complete',job.error)
    await copyFile(job.path,join(root,view+'.png'))
    console.log(view,job.sha256)
    hashes.add(job.sha256)
  }
  assert.equal(hashes.size,6)
  await call('save_project',{name:'MAT63',expectedRevision:(await read()).revision})
  await write('load_project',{name:'MAT63'})
  const {surface}=await call('get_model3d_material',address)
  assert.deepEqual(surface.toon.region,region)
  await writeFile(join(root,'toon.json'),JSON.stringify(surface.toon,null,2))
}

await smoke(async ctx=>{
  const {page,profile,port,application}=ctx
  await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.on('will-prevent-unload',event=>event.preventDefault()) && true)
  await beginFolder(ctx,'E5 acceptance')
  await openGraphicsCanvas(page)
  await resizeWindow(application,page,1440,900)
  try {
    if(!process.argv.includes('--import-only'))await exerciseDesktopMCP(page,profile,root,port,async call=>{
      const read=()=>call('get_scene',{})
      const write=async(name,input={})=>{
        const {revision,readToken}=await read()
        return call(name,{...input,expectedRevision:revision,readToken})
      }
      await stack(call,write)
      if(fixture)await portrait(ctx,call,write,read)
    })
    if(raw)await importLarge(page)
  }catch(error){await page.screenshot({path:join(root,'error.png')});throw error}
})
