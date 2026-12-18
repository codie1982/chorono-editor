import {expect,it} from 'vitest'
import {fakeEditor} from './support/fakeEditor'
import {modelBoxScene} from '../../model3d/__tests__/modelBoxScene'
import {withModelContent} from '../../model3d/content/modelContent'
import {parseSceneJson} from '../../format/scene/SceneJsonConverter'
import {checkCoverage} from '../texture/paint'
import {rasterTextureLayers} from '../../model3d/texture/rasterTextureLayers'
import type {TextureFaceIdDomain} from '../../model3d/texture/textureFaceIds'

it('authors isolated paint and mask streams by assignment, shares QuickJS and preserves undo',async()=>{
  const app=fakeEditor()
  try{
    const scene=modelBoxScene(0)
    scene.layers[0].model3d=withModelContent(scene.layers[0].model3d!,{
      revision:'0'.repeat(64),nodes:[],clips:[],materials:{},textures:[],textureColorSpaces:[]})
    app.replaceDocument(scene)
    const ownerId=scene.layers[0].id, objectId='Plane'
    await app.call('edit_model3d_object',{ownerId,edit:{objectId,kind:'plane',operation:'add_primitive'}})
    const target={ownerId,assignment:{kind:'primitive',objectId,slotId:'base'}}
    const read=(preview?:object)=>app.call('get_model3d_texture',{...target,...(preview?{preview}:{})})
    const write=(edit:object)=>app.call('edit_model3d_texture',{...target,edit})
    const uvChannelId=(await read()).channels[0].id
    const create={kind:'create',uvChannelId,resolution:[16,16]}
    await write(create)
    await expect(write(create)).rejects.toThrow(/already/)
    const layer={kind:'addLayer',name:'Seam',port:'map'}
    expect((await read(layer)).set.layers).toHaveLength(1)
    expect((await read()).set.layers).toBeUndefined()
    const layerId=(await write(layer)).set.layers[0].id
    await write({kind:'paintMask',layerId,value:1})
    const stroke={kind:'stroke',layerId,value:'#fd0000',points:[[.5,.5,1]],diameter:4}
    await expect(write({...stroke,tile:1002})).rejects.toThrow(/tile/)
    await expect(write({...stroke,mask:true})).rejects.toThrow()
    await app.call('run_script',{code:'scene.texture.edit('+JSON.stringify({...target,edit:stroke})+')'})
    const painted=(await read()).set
    expect(painted.layers[0].strokes[0]).toMatchObject({tile:1001,points:stroke.points})
    await write({...stroke,mask:true,value:0})
    const masked=(await read()).set
    expect(masked.layers[0].mask.source.strokes).toHaveLength(1)
    expect(masked.layers[0].strokes).toEqual(painted.layers[0].strokes)
    expect(parseSceneJson(JSON.stringify(app.host.editor.getScene()))).toBeDefined()
    await app.call('undo')
    expect((await read()).set).toEqual(painted)
  }finally{await app.close()}
})

it('rejects shared UV interiors, permits distinct UDIMs and clips a broad brush to selected faces',()=>{
  const domain:TextureFaceIdDomain={topology:'a'.repeat(16),triangles:[
    {id:'f0',ordinal:0,uv:[[0,0],[.5,0],[0,1]]},{id:'f1',ordinal:1,uv:[[.5,0],[1,0],[1,1]]}]}
  checkCoverage(domain,['f0'])
  expect(()=>checkCoverage(domain,['f2'])).toThrow(/Unknown/)
  expect(()=>checkCoverage({...domain,triangles:[domain.triangles[0],{...domain.triangles[1],uv:domain.triangles[0].uv}]},['f0'])).toThrow(/Shared/)
  checkCoverage({...domain,triangles:[domain.triangles[0],{...domain.triangles[1],uv:[[1,0],[1.5,0],[1,1]]}]},['f0'])
  const pixels=rasterTextureLayers({port:'map',width:8,height:8,faceIds:domain,layers:[
    {id:'tl_test',name:'Masked red',port:'map',enabled:true,kind:'paint',opacity:1,strokes:[
      {operation:'paint',value:'#ff0000',points:[[.5,.5,1]],diameter:16,resolution:[8,8],flow:1,opacity:1,hardness:1,spacing:.1}],
      mask:{source:{kind:'faceIds',ids:['f0'],topology:domain.topology},effects:[]}}]})
  expect(pixels[4*56+3]).toBe(255)
  expect(pixels[4*63+3]).toBe(0)
})
