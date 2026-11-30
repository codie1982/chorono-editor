import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { initImportPipeline, importManager } from '../../import/initImportPipeline'
import { releaseImportSources } from '../../import/resources/importSources'
import { acquireTextDownload } from '../../export/text'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { resolveLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { importEditableLottie } from './LottieImporter'
import { exportEditableLottie } from './LottieExporter'
import fixture from '../../../../examples/lottie/editable-path.json'

describe('editable Lottie JSON',()=>{
  it('imports via the registered document handler and undoes its layers, timeline and source together',async()=>{
    initImportPipeline()
    const source=emptyScene(),file=new File([JSON.stringify(fixture)],'bodymovin-path.json',{type:'application/json'})
    const result=await importManager.importFile(file)
    try{
      expect(result.format).toBe('application/lottie+json')
      expect(result.warnings).toEqual([])
      const imported=result.commands[0].execute(source),timeline=result.timelines[0]
      const path=imported.layers.find(layer=>layer.name==='Editable outline')!
      expect(path.path?.anchors[1]).toMatchObject({x:12,y:0,inX:10,inY:-4})
      expect(timeline.lottieSource).toMatchObject({width:96,height:64,frameRate:30})
      expect(timeline.durationMs).toBe(1000)
      expect(timeline.tracks[0].keyframes[0]).toMatchObject({timeMs:0,value:6,easing:{type:'hold'}})
      expect(result.commands[0].undo(imported)).toEqual(source)

      path.path!.anchors[1].x=14
      const download=await acquireTextDownload(imported,'lottie-json',{lottie:{timelineId:timeline.id}})
      try{
        const payload=JSON.parse(await download.value.blob.text())
        expect(payload).toMatchObject({w:96,h:64,fr:30,ip:0,op:30})
        let id=0
        const decoded=importEditableLottie(payload,()=>`roundtrip_${++id}`,'Round trip')
        expect(decoded.warnings).toEqual([])
        expect(decoded.layers.find(layer=>layer.path)?.path?.anchors[1].x).toBe(14)
        const replay={...emptyScene(),layers:decoded.layers,timelines:[decoded.timeline]}
        for(const timeMs of [0,250,400,750,950]){
          const expected=resolveLayerWorldMatrix(path,imported,timeMs,evaluateSceneFrame(imported,timeMs).overrides)
          const actual=resolveLayerWorldMatrix(replay.layers.find(layer=>layer.path)!,replay,timeMs,evaluateSceneFrame(replay,timeMs).overrides)
          expect(actual.e).toBeCloseTo(expected.e,6)
          expect(actual.f).toBeCloseTo(expected.f,6)
        }
      }finally{download.release()}
    }finally{releaseImportSources(result)}
  })

  it('reports unsupported edits and rejects malformed layer graphs',()=>{
    const scene=emptyScene(),layer=newRectLayer()
    scene.layers=[{...layer,name:'Unsupported mesh',type:'mesh2d'}]
    expect(()=>exportEditableLottie(scene)).toThrow('Unsupported mesh')
    let counter=0
    expect(()=>importEditableLottie({...fixture,layers:[{...fixture.layers[0],parent:1}]},()=>String(++counter),'bad')).toThrow('Cyclic')
  })
})
