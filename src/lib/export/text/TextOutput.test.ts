import { applicationBuildInfo } from '../../version/applicationBuildInfo'
import {describe,expect,it,vi} from 'vitest'
import {emptyScene,newRectLayer,newTimeline} from '../../defaults'
import {OutputResources} from '../resources'
import {acquireSceneText,acquireTextDownload} from './TextOutput'
import {exportHTML} from '../html/htmlExport'
import {exportToRuntime} from '../runtimeExport'
import {ShapeToPathConverter} from '../../geometry'
import {clipAcceptanceScene} from '../../model3d/__tests__/clipAcceptanceScene'
import {binaryGlbBytes} from '../../model3d/__tests__/fixtures'
import {assertPlaybackCompatibility} from '../../player/PlaybackCompatibility'
import {parseSceneJson} from '../../format/scene/SceneJsonConverter'

describe('owned text output',()=>{
  it('emits a browser scene with embedded model bytes and authored 3D clips', async () => {
    const scene = clipAcceptanceScene()
    const url = URL.createObjectURL(new Blob([binaryGlbBytes()], { type: 'model/gltf-binary' }))
    const resources = new OutputResources()
    scene.assets[0].url = url
    scene.layers[0].locked = true
    try {
      const file = await acquireTextDownload(scene, 'web-player-json', {}, { resources })
      try {
        expect(file.value.filename).toBe('model-clip-t2.web-player.json')
        const payload = await file.value.blob.text()
        expect(JSON.parse(payload).playbackRequirements).toEqual({ version: 1, features: ['web-player-json', 'boxed-3d'] })
        const loaded = parseSceneJson(payload, true)
        expect(loaded.assets[0].url).toMatch(/^data:model\/gltf-binary;base64,/)
        expect(loaded.layers[0].locked).toBeUndefined()
        expect(loaded.layers[0].model3d).toEqual(scene.layers[0].model3d)
        expect(loaded.timelines).toEqual(scene.timelines)
      } finally { file.release() }
    } finally { URL.revokeObjectURL(url); resources.dispose() }
  })

  it('declares new curve requirements from both scene curves and private 3D clips', async () => {
    const scene = clipAcceptanceScene(), resources = new OutputResources()
    scene.timelines[0].tracks[0].outOfRange = { version: 2, before: 'constant', after: 'constant', rangeStartMs: 200 }
    const leading = scene.layers[0].model3d!.animation!.clips[0].tracks[0].keyframes[0]
    leading.easing = { type: 'hold', holdSide: 'right' }
    leading.tangentMode = 'broken'
    try {
      const pin = await acquireSceneText(scene, 'web-player-json', {}, { resources })
      try {
        const output = JSON.parse(pin.value.text)
        expect(output.playbackRequirements.features).toEqual(['web-player-json', 'boxed-3d', 'curve-out-of-range-v2', 'right-sided-hold'])
        expect(() => assertPlaybackCompatibility(output)).toThrow(/curve-out-of-range-v2, right-sided-hold/)
        expect(output.layers[0].model3d.animation.clips[0].tracks[0].keyframes[0].easing.holdSide).toBe('right')
      } finally { pin.release() }
    } finally { resources.dispose() }
  })

  it('rejects unsupported authored interpolation in legacy runtime and standalone HTML outputs', async () => {
    const scene = emptyScene(), layer = newRectLayer(), timeline = newTimeline(), resources = new OutputResources()
    scene.layers = [layer]
    scene.timelines = [{ ...timeline, tracks: [{ target: `layers.${layer.id}.transform.x`, keyframes: [
      { id: 'lead', value: 0, timeMs: 0, easing: { type: 'hold', holdSide: 'right' } },
      { id: 'end', value: 100, timeMs: 100, easing: { type: 'linear' } },
    ] }] }]
    expect(() => exportToRuntime(scene)).toThrow(/right-sided-hold/)
    expect(() => exportHTML(scene)).toThrow(/right-sided-hold/)
    try {
      for (const kind of ['legacy-runtime-json', 'runtime-json', 'html'] as const) {
        await expect(acquireSceneText(scene, kind, {}, { resources })).rejects.toThrow(/right-sided-hold/)
      }
      const editor = await acquireSceneText(scene, 'editor-json', {}, { resources })
      try { expect(JSON.parse(editor.value.text).timelines[0].tracks[0].keyframes[0].easing.holdSide).toBe('right') }
      finally { editor.release() }
    } finally { resources.dispose() }
  })

  it('adds the editable source header and preserves HTML/legacy-runtime bytes, exact metadata and final output lifetime',async()=>{
    const scene=emptyScene(),resources=new OutputResources()
    scene.composition.id='Şişe <script> & 🧊';scene.layers=[newRectLayer()]
    for(const kind of ['editor-json','html','legacy-runtime-json'] as const){
      const pin=await acquireSceneText(scene,kind,{}, {resources})
      try{
        const expected=kind==='editor-json'?JSON.stringify({...scene,choronoSource:{version:1,kind:'2d',editorVersion:applicationBuildInfo.appVersion,documents:[{kind:'2d',id:'main'}],start:{kind:'2d',id:'main'}}},null,2):kind==='html'?exportHTML(scene).html:JSON.stringify(exportToRuntime(scene),null,2)
        expect(pin.value.text).toBe(expected);expect(pin.value.byteLength).toBe(new TextEncoder().encode(expected).length)
        expect(pin.value.lines).toBe(expected.split('\n').length);expect(resources.getSnapshot().residency.protectedBytes).toBeGreaterThan(0)
      }finally{pin.release()}
      expect(resources.getSnapshot().residency.chargedBytes).toBe(0)
    }
    const download=await acquireTextDownload(scene,'html',{}, {resources})
    expect(await download.value.blob.text()).toBe(exportHTML(scene).html)
    expect(resources.getSnapshot().residency.chargedBytes).toBe(download.value.blob.size+1)
    download.release();expect(resources.getSnapshot().residency.chargedBytes).toBe(0);resources.dispose()
  })
  it('denies serialization/Blob construction before allocation when policy does not fit',async()=>{
    const resources=new OutputResources({maxBytes:100}),native=vi.spyOn(globalThis,'Blob')
    try{await expect(acquireTextDownload(emptyScene(),'editor-json',{}, {resources})).rejects.toThrow('budget');expect(native).not.toHaveBeenCalled()}
    finally{native.mockRestore();resources.dispose()}
    expect(resources.getSnapshot().residency.chargedBytes).toBe(0)
  })
  it('refuses tiny-source huge polygon before dense geometry conversion',async()=>{
    const scene=emptyScene(),shape=newRectLayer(),resources=new OutputResources(),convert=vi.spyOn(ShapeToPathConverter,'convert')
    shape.shapeKind='polygon';shape.shapeParams={kind:'polygon',sides:10000000};scene.layers=[shape]
    try{await expect(acquireSceneText(scene,'svg',{}, {resources})).rejects.toThrow('command limit');expect(convert).not.toHaveBeenCalled()}
    finally{convert.mockRestore();resources.dispose()}
    expect(resources.getSnapshot().residency.chargedBytes).toBe(0)
  })
  it('refuses runtime dense bake before invoking unsupported/unbounded sampling',async()=>{
    const scene=emptyScene(),timeline=newTimeline(),shape=newRectLayer(),resources=new OutputResources()
    scene.layers=[shape];timeline.durationMs=3600000;timeline.tracks=[{target:`layers.${shape.id}.transform.x`,keyframes:[],modifiers:[]}]
    // The authoritative predicate recognizes a valid nonconstant range rule.
    timeline.tracks[0].outOfRange={before:'cycle',after:'constant'}
    scene.timelines=[timeline]
    await expect(acquireSceneText(scene,'legacy-runtime-json',{}, {resources})).rejects.toThrow('sample limit')
    expect(resources.getSnapshot().residency.chargedBytes).toBe(0);resources.dispose()
  })
})
