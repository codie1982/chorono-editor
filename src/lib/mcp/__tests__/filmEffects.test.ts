import {expect,it} from 'vitest'
import {emptyScene} from '../../defaults'
import {runSafeScript} from '../sandbox'
import {parseSceneJson} from '../../format/scene/SceneJsonConverter'
import {effectParameterChannels,sampleEffectParameter} from '../../effects/EffectParameterChannels'
import {resolveFilmLights} from '../../effects/film/lightPosition'
import {LayerIndex} from '../../scene/LayerIndex'
import {fakeEditor} from './support/fakeEditor'

it('creates film rows in QuickJS, resolves an animated light anchor and edits via MCP',async()=>{
  const app=fakeEditor('Ink')
  try {
    const {scene,logs}=await runSafeScript(`
      const owner=scene.add("rect"), source=scene.add("circle");
      owner.editEffect({kind:"add",type:"filmLight",id:"key",params:{sourceId:source.id,gain:2}})
        .editEffect({kind:"add",type:"filmGrade",id:"grade",params:{warmth:.15}})
        .editEffect({kind:"add",type:"filmVignette",id:"falloff"})
        .editEffect({kind:"add",type:"filmLines",id:"detail",params:{channel:"both"}})
        .editEffect({kind:"add",type:"filmOutline",id:"edge",params:{placement:"center"}});
      scene.log(owner.id,source.id)
    `,emptyScene())
    const [layerId,sourceId]=logs[0].split(' ')
    const owner=scene.layers.find(l=>l.id===layerId)!
    const source=scene.layers.find(l=>l.id===sourceId)!
    const rows=owner.effectsChain!
    const index=new LayerIndex(scene.layers)
    const frame=new Map([['layers.'+sourceId+'.transform.x',120]])
    const projected=resolveFilmLights(rows,scene,0,frame,index)
    expect(projected[0].params.centerX).toBeCloseTo((120+source.transform.anchorX)/scene.composition.width)
    expect(rows[0].params.centerX).toBe(.5)
    const path='effectsChainById.edge.params.widthPx'
    expect(effectParameterChannels(owner).find(c=>c.path===path)?.max).toBe(16)
    expect(sampleEffectParameter(owner,path,77).effectsChain![4].params.widthPx).toBe(16)
    expect(JSON.stringify(parseSceneJson(JSON.stringify(scene)))).toContain('filmGrade')
    app.replaceDocument(scene)
    const edit=(params:Record<string,unknown>)=>app.call('edit_2d_effect_stack',{layerId,operation:{kind:'update',id:'edge',params}})
    await expect(edit({widthPx:17})).rejects.toThrow()
    await expect(edit({placement:'outside'})).rejects.toThrow()
    await edit({widthPx:3})
    const read=()=>app.host.editor.getScene().layers.find(l=>l.id===layerId)!.effectsChain![4].params.widthPx
    expect(read()).toBe(3)
    await app.call('undo')
    expect(read()).toBe(2)
  }finally{await app.close()}
})
