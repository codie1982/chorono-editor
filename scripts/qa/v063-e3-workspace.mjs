import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beginFolder } from '../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../packages/desktop/mcp-smoke.mjs'
import { openGraphicsCanvas, smoke, dockPanelWindow, resizeWindow } from '../../packages/desktop/smoke.mjs'

/** Inspect and reopen a native mesh in a disposable profile. Keep the working
 * editor and all user media outside the acceptance flow. */
const root=await mkdtemp(join(process.cwd(),'build/qa-v063-exchange-'))
console.log(root)
await smoke(async ctx=>{
  const {page,application,profile,port}=ctx
  await beginFolder(ctx,'Layer checks')
  await openGraphicsCanvas(page)
  await resizeWindow(application,page,1440,900)
  await exerciseDesktopMCP(page,profile,root,port,async call=>{
    const read=()=>call('get_scene',{})
    const write=async(name,input)=>{
      const {revision,readToken}=await read()
      return call(name,{...input,expectedRevision:revision,readToken})
    }
    const {addedProjectModelSceneIds:[ownerId]}=await write('create_model3d_scene',{name:'Mesh inspection'})
    const script=(method,args)=>write('run_script',{code:'scene.model.'+method+'('+JSON.stringify({ownerId,...args})+')'})
    const objectId='ControlBox'
    await script('object',{edit:{operation:'add_primitive',objectId,kind:'box'}})
    await script('object',{edit:{operation:'rename',kind:'primitive',objectId,name:'One metre'}})
    const {content}=await script('mesh',{objectId,domain:'edges'})
    const mesh=JSON.parse(content)
    const measure={edgeId:mesh.items[0].id,fingerprint:mesh.measurementToken,space:'world',unit:'cm'}
    const measured=await script('mesh',{objectId,measure})
    assert.equal(JSON.parse(measured.content).measurement.length,100)
    await script('object',{edit:{operation:'mirror',objectIds:[objectId],origin:{x:1,y:0,z:0},axes:['x'],space:'world'}})
    const preflight=await script('exchange',{})
    assert.equal(preflight.unit,'m')
    assert.ok(preflight.formats.includes('glb'))
    assert.deepEqual(preflight.report.blockers,[])
    await assert.rejects(call('export_model3d_glb',{ownerId,format:'missing'}),/converter/)
    const artifact=await call('export_model3d_glb',{ownerId,write:true,name:'Pair'})
    assert.ok(artifact.reopened.meshes>=1)
    const bytes=await readFile(artifact.path)
    assert.equal(bytes.toString('ascii',0,4),'glTF')
    const {addedProjectModelSceneIds:[id]}=await write('import_asset',{name:'Pair.glb',mimeType:'model/gltf-binary',data:bytes.toString('base64'),projectSceneName:'Reopened pair'})
    const after=(await read()).scene.projectModelScenes.find(item=>item.id===id)
    assert.ok(after.model3d.content.instances.primary)
    await writeFile(join(root,'pair.glb'),bytes)
    await writeFile(join(root,'proof.json'),JSON.stringify({preflight,measured:JSON.parse(measured.content).measurement,reopened:artifact.reopened,sha256:artifact.sha256},null,2))
    console.log('GLB reopened',artifact.reopened)
    await write('select_project_document',{kind:'3d',id})
    const nav=page.getByRole('navigation',{name:'3D workspace · Beta',exact:true})
    const select=async name=>{
      const chooser=nav.getByRole('combobox',{name:'3D workspace'})
      if(await chooser.isVisible())await chooser.selectOption({label:name})
      else await nav.getByRole('button',{name,exact:true}).click()
    }
    await nav.waitFor()
    await select('Render')
    const next=application.waitForEvent('window',{timeout:12000})
    await select('Export')
    const child=await next
    child.setDefaultTimeout(12000)
    const composition=target=>target.getByRole('region',{name:'Render export composition'})
    await composition(child).waitFor()
    assert.equal(await child.evaluate(()=>typeof require),'undefined')
    const size=application.windows().length
    await page.bringToFront()
    await select('Export')
    assert.equal(application.windows().length,size)
    const combo=target=>composition(target).getByRole('combobox',{name:'Render output view'})
    await combo(child).selectOption('details')
    const native=await application.browserWindow(child)
    for (const [width,height] of [[1280,800],[820,560],[390,600]]){
      await native.evaluate((win,[w,h])=>win.setContentSize(w,h),[width,height])
      await child.waitForFunction(w=>innerWidth===w,width)
      await child.screenshot({path:join(root,width+'.png')})
      assert.ok(await composition(child).evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    }
    await dockPanelWindow(child,page)
    assert.equal(await combo(page).inputValue(),'details')
    await page.screenshot({path:join(root,'dock.png')})
    await select('Render')
    await select('Export')
    await composition(page).waitFor()
    console.log('Window focus, resize, docking and panel restoration passed')
  })
})
