import { describe, expect, it } from 'vitest'
import { runSafeScript } from '../sandbox'
import { getCapabilities } from '../catalog'
import { emptyScene } from '../../defaults'
import { resolvePlanarLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { splineDimensions } from '../../editor/spline/splineDimensions'

describe('v0.6 desktop authoring APIs', () => {
  it('publishes native authoring tools and advanced gradient stops', async () => {
    const definition = await getCapabilities('standard', { toolName: 'edit_2d_effect_stack' })
    expect(JSON.stringify(definition)).toContain('edit_2d_effect_stack')
    expect(JSON.stringify(await getCapabilities('standard', { toolName: 'replace_layer_fields' }))).toContain('midpoint')
  })

  it('rebinds a spline without rewriting existing progress keys or settings', async () => {
    const result = await runSafeScript(`
      const a = scene.createTimeline({id:'a',durationMs:1000}), b = scene.createTimeline({id:'b',durationMs:1000});
      const actor = scene.add('rect');
      const guide = scene.addPath([[0,0],[100,0]]);
      const newGuide = scene.addSpline('line',{x1:0,y1:0,x2:200,y2:0});
      scene.useTimeline('a');
      actor.followPath(guide.id,{seedIfEmpty:true,orientToPath:true,perpendicularOffset:7});
      a.key(actor,'followPath.progress',300,0.65,'easeOut');
      const before = a.data.tracks[0];
      actor.followPath(newGuide.id,{seedIfEmpty:true});
      if (JSON.stringify(a.data.tracks[0]) !== JSON.stringify(before)) throw new Error('Rebinding rewrote the first track');
      actor.followPath(newGuide.id,{seedIfEmpty:true,timelineId:'b'});
      scene.log(actor.id);
    `, emptyScene())
    const id = result.logs[0]
    expect(result.scene.layers.find(layer => layer.id === id)?.followPath).toMatchObject({ orientToPath: true, perpendicularOffset: 7 })
    expect(result.scene.timelines[0].tracks[0].keyframes.map(key => key.value)).toEqual([0, 0.65, 1])
    expect(result.scene.timelines[1].tracks[0].keyframes.map(key => key.value)).toEqual([0, 1])
  })

  it('moves a stable effect row, guards cyclic masks, and preserves keyed mask addresses', async () => {
    const result = await runSafeScript(`
      const owner = scene.add('rect'), mask = scene.add('circle'), other = scene.add('rect');
      owner.editEffect({kind:'add',id:'blur',type:'blur',params:{radius:12}})
        .editEffect({kind:'add',id:'glow',type:'glow'})
        .editEffect({kind:'move',id:'glow',index:0})
        .editEffect({kind:'update',id:'blur',enabled:false});
      owner.editMask({kind:'add',id:'circle',maskLayerId:mask.id}).editMask({kind:'add',id:'rect',maskLayerId:other.id});
      const timeline = scene.createTimeline({id:'main',durationMs:1000});
      timeline.key(owner,'masks.0.opacity',100,0.5);
      scene.log(owner.id,mask.id);
    `, emptyScene())
    const [owner, mask] = result.logs[0].split(' ')
    expect(result.scene.layers.find(layer => layer.id === owner)?.effectsChain).toMatchObject([
      { id: 'glow', enabled: true }, { id: 'blur', enabled: false, params: { radius: 12 } },
    ])
    await expect(runSafeScript(`scene.get('${owner}').editMask({kind:'move',id:'circle',index:1})`, result.scene)).rejects.toThrow(/animated or linked/)
    await expect(runSafeScript(`scene.get('${mask}').editMask({kind:'add',id:'cycle',maskLayerId:'${owner}'})`, result.scene)).rejects.toThrow(/cycl/i)
  })

  it('evaluates a transformed Path Array and mirrors a multi-root selection', async () => {
    const result = await runSafeScript(`
      const parent = scene.add('group'); parent.pos = [300,100]; parent.rotation = 90; parent.scale = [2,1];
      const guide = scene.addPath([[0,0],[100,0]],{x:0,y:0}); guide.parent(parent);
      const actor = scene.add('rect'); actor.pos = [50,50];
      const peer = scene.add('rect'); peer.pos = [70,50];
      const copies = scene.array(actor,{pattern:'path',pathLayerId:guide.id,count:2,orientation:'fixed'});
      const mirrors = scene.mirror([actor.id,peer.id],[{axis:'x',x:100,y:0}]);
      scene.log(JSON.stringify({copies:copies.map(layer=>layer.id),mirrors:mirrors.map(layer=>layer.id)}));
    `, emptyScene())
    const { copies, mirrors } = JSON.parse(result.logs[0])
    const outputs = copies.map((id: string) => result.scene.layers.find(layer => layer.id === id)!)
    const pivots = outputs.map((layer: typeof outputs[number]) => resolvePlanarLayerWorldMatrix(layer, result.scene)
      .applyToPoint({ x: layer.transform.anchorX, y: layer.transform.anchorY }))
    expect(pivots.map((pivot: { x: number }) => Math.round(pivot.x))).toEqual([300, 300])
    expect(pivots.map((pivot: { y: number }) => Math.round(pivot.y))).toEqual([100, 300])
    expect(mirrors).toHaveLength(2)
    expect(result.scene.layers.filter(layer => mirrors.includes(layer.id)).every(layer => layer.transform.scaleX * layer.transform.scaleY === -1)).toBe(true)
  })

  it('measures Circle tangent contacts through QuickJS without creating helper objects', async () => {
    const result = await runSafeScript(`
      const circle = scene.add('circle');
      circle.size = [100, 100];
      circle.pos = [100, 100];
      const hit = scene.measure({kind:'tangent',layerId:circle.id,points:[{x:250,y:150}]});
      scene.log(JSON.stringify(hit.contacts));
    `, emptyScene())
    expect(JSON.parse(result.logs[0])).toEqual([
      { x: expect.closeTo(175), y: expect.closeTo(106.699) },
      { x: expect.closeTo(175), y: expect.closeTo(193.301) },
    ])
    expect(result.scene.editorGuides?.helpers ?? []).toHaveLength(0)
  })

  it('edits persistent helpers and resizes a spline using the same physical calibration', async () => {
    const result = await runSafeScript(`
      scene.editViewportHelpers({kind:'calibrate',calibration:{unit:'cm',pixelsPerInch:254}});
      scene.editViewportHelpers({kind:'add',helper:{id:'ref',kind:'distance',points:[{x:0,y:0},{x:300,y:400}],locked:true}});
      const rectangle=scene.addSpline('rectangle',{width:200,height:150,cornerMode:'sharp'});
      rectangle.setSplineDimension({dimension:'width',value:3});
      scene.log(JSON.stringify(scene.measure({kind:'distance',points:[{x:0,y:0},{x:300,y:400}]})));
    `, emptyScene())
    expect(JSON.parse(result.logs[0])).toMatchObject({ length: { pixels: 500, value: 5, unit: 'cm' } })
    const layer = result.scene.layers[0]
    expect(splineDimensions(layer.spline!, resolvePlanarLayerWorldMatrix(layer, result.scene))?.values).toMatchObject({ width: 300, height: 150 })
    await expect(runSafeScript(`scene.editViewportHelpers({kind:'update',id:'ref',patch:{points:[{x:0,y:0},{x:5,y:5}]}})`, result.scene)).rejects.toThrow(/Unlock/)
  })
})
