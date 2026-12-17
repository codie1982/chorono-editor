import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeFile } from 'node:fs/promises'
import { smoke, chooseCommand, openGraphicsCanvas } from '../../../packages/desktop/smoke.mjs'
import { beginFolder } from '../../../packages/desktop/document-smoke.mjs'
import { exerciseDesktopMCP } from '../../../packages/desktop/mcp-smoke.mjs'
import { exercisePreview } from '../../../packages/desktop/round3-preview-smoke.mjs'
import { exerciseMesh } from '../../../packages/desktop/round3-mesh-smoke.mjs'
export const out = process.env.CHORONO_USER_TEST_OUTPUT
assert.ok(out, 'Launch using scripts/qa/v063-users/run.mjs')
/** Use a new app profile and a real paired stdio client for a single user workflow. */
export async function desktop(name, exercise, before) {
  await smoke(async ctx=>{
    const {page,profile,port} = ctx
    await beginFolder(ctx, 'MCP QA '+name)
    await openGraphicsCanvas(page)
    if (before) await before(page,chooseCommand,out)
    await exerciseDesktopMCP(page,profile,out,port,async call=>{
      const first=await call('get_scene',{})
      assert.ok(first.documentEpoch)
      console.log('Paired with disposable editor. Layers:',first.scene.layers.length)
      await exercise({call,page,first,profile})
    })
  })
  console.log('PASS disconnect, no renderer exception')
}
const mode=process.argv[1]===fileURLToPath(import.meta.url)?process.argv[2]:undefined
if (['preview','mesh'].includes(mode)) await desktop(mode,async ({call,first})=>{
  const {scene}=first
  const layer=scene.layers.find(l=>l.type===(mode==='preview'?'model3d':'mesh2d'))
  assert.ok(layer)
  const summary = {type:layer.type,keys:Object.keys(layer),assets:scene.assets.map(a=>({id:a.id,type:a.type, width:a.width, height:a.height})), transform:layer.transform,
    modifiers:layer.modifierStack?.modifiers.map(m=>({type:m.type,rows:m.settings.rows,columns:m.settings.columns})),
    vertices:layer.mesh2d?.geometry.topology.vertexIds.length, boxView:layer.model3d?.boxView??layer.boxView, modelKeys:Object.keys(layer.model3d??{})}
  console.log('Read after UI edits:',summary.type,summary.vertices??summary.boxView?.kind)
  const val=await call('validate_scene',{})
  summary.valid=val.valid
  summary.size=layer.size
  summary.errors=val.errors
  console.log('Runtime diagnostic',JSON.stringify(val.errors)?.slice(0,400))
  summary.warnings=val.warnings
  await writeFile(join(out,mode+'-paired.json'),JSON.stringify(summary,null,2))
  if (mode==='preview') {
    assert.deepEqual(layer.size,{width:100,height:100})
    assert.equal(summary.boxView.kind,'image')
    assert.ok(summary.assets.some(a=>a.type==='image'&&a.id===summary.boxView.assetId&&a.width===100&&a.height===100))
    assert.deepEqual(val.errors?.map(e=>e.code),['UNSUPPORTED_3D'])
  } else {
    assert.equal(val.valid,true)
    assert.equal(summary.vertices,10)
    assert.ok(summary.modifiers.some(m=>m.type==='meshUVMap'))
    assert.ok(summary.modifiers.some(m=>m.type==='meshFFD'&&m.rows===3&&m.columns===3))
  }
  const png=await call('render_preview',{timeMs:0,width:960})
  assert.equal(png.mimeType,'image/png')
  await writeFile(join(out,mode+'-mcp.png'),Buffer.from(png.data,'base64'))
},mode==='preview'?exercisePreview:exerciseMesh)
