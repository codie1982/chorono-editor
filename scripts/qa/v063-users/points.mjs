import assert from 'node:assert/strict'
import {chooseCommand} from '../../../packages/desktop/smoke.mjs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {out} from './desktop.mjs'
/** Compare numerically identical circular contours from different sources. Query tools must be read-only. */
export async function points({test,read,call,write,script,png,snapshot,page,portable}){
  const p=(x,y)=>({x,y})
  const query=async(kind,points,layerId)=>{
    const r=await call('measure_2d',{kind,points,...(layerId?{layerId}:{})})
    return typeof r.content==='string'?JSON.parse(r.content):r
  }
  const origin=p(20,20)
  await write('edit_viewport_helpers',{operation:{kind:'calibrate',calibration:{unit:'cm',pixelsPerInch:254}}})
  const areas=[
    ['box',[origin,p(220,120)],20000],
    ['circle',[origin,p(70,20)],2500*Math.PI],
    ['triangle',[origin,p(220,20),p(20,120)],10000],
    ['ellipse',[origin,p(120,70)],5000*Math.PI],
    ['polygon',[origin,p(70,20)],3750*Math.sqrt(3)]]
  for(const [i,[kind,pts,area]] of areas.entries()){
    await test('G'+(i+1),'Alanı piksel² ve cm² ile doğrula · '+kind,async()=>{
      const before=await read()
      const r=await query(kind,pts)
      assert.ok(Math.abs(r.area.squarePixels-area)<1e-6)
      assert.ok(Math.abs(r.area.value-area/1e4)<1e-6)
      assert.equal(r.area.unit,'cm²')
      assert.equal((await read()).revision,before.revision)
      return r.area
    })
  }
  await test('G6','Dik açıyı ölç, sıfır uzunluklu ışında sahte açı üretme',async()=>{
    const right=await query('angle',[p(70,20),origin,p(20,70)])
    assert.equal(right.degrees,90)
    const zero=await query('angle',[origin,origin,p(20,70)])
    assert.equal(zero.degrees,null)
    return [right.degrees,zero.degrees]
  })
  await script(`
    scene.composition({width:640,height:360,durationMs:1200,backgroundColor:'#FFFFFF'});
    const a=scene.add('circle');a.set({name:'Basic circle'});a.size=[100,100];a.pos=[100,100];a.fill='#EB4D42';
    const b=scene.add('ellipse');b.set({name:'Round ellipse'});b.size=[100,100];b.pos=[370,100];b.fill='#2383C7';
  `)
  await png('two-circles')
  const compare=async name=>{
    const source=(await snapshot()).layers.find(l=>l.name===name)
    const cx=source.transform.x+50,cy=source.transform.y+50
    console.log('tangent input',JSON.stringify({layer:name,source:source.shapeKind??source.shape,cx,cy,size:source.size}))
    const {contacts}=await query('tangent',[p(cx+100,cy)],source.id)
    assert.equal(contacts.length,2)
    for(const q of contacts){
      assert.ok(Math.abs(q.x-cx-25)<1e-5)
      assert.ok(Math.abs(Math.hypot(q.x-cx,q.y-cy)-50)<1e-5)
    }
    assert.ok((contacts[0].y-cy)*(contacts[1].y-cy)<0)
    return contacts
  }
  await test('G7','100×100 Circle katmanında dış noktadan iki teğet bul',()=>compare('Basic circle'))
  await test('G8','100×100 Ellipse kontrol örneğinde dış noktadan iki teğet bul',()=>compare('Round ellipse'))
  await test('G9','Dairesel Ellipse içindeki noktadan teğet üretme',async()=>{
    const layer=(await snapshot()).layers.find(l=>l.name==='Round ellipse')
    const r=await query('tangent',[p(layer.transform.x+50,layer.transform.y+50)],layer.id)
    assert.deepEqual(r.contacts,[])
  })
  await portable('G10',s=>s.layers)
  await chooseCommand(page,'Tools','Select')
  await chooseCommand(page,'Tools','Viewport Helpers…')
  const panel=page.getByRole('region',{name:'Viewport Helpers',exact:true})
  const view=page.getByTestId('canvas-viewport')
  const button=panel.getByRole('button',{name:'Point',exact:true})
  const contact=view.getByRole('button',{name:/^Tangent contact /})
  await panel.waitFor()
  /** Use actual screen coordinates, checking selection again just before a pointer click. */
  const check=async(name,offsetX)=>{
    const source=(await snapshot()).layers.find(l=>l.name===name)
    const {documentEpoch}=await read()
    await call('select_layers',{documentEpoch,layerIds:[source.id]})
    await button.click()
    await panel.getByRole('combobox',{name:/Point mode/i}).selectOption('tangent',{timeout:2500})
    assert.equal((await read()).selected.primaryLayerId,source.id)
    const box=await view.locator('canvas[width="640"][height="360"]').first().boundingBox()
    const pos={x:box.x+box.width*(source.transform.x+50+offsetX)/640,y:box.y+box.height*150/360}
    await page.mouse.click(pos.x,pos.y)
    await delay(260)
    const status=panel.getByRole('status').first()
    await status.scrollIntoViewIfNeeded()
    const message=await status.innerText()
    const count=await contact.count()
    await page.screenshot({path:join(out,'tangent-'+source.name.split(' ')[0]+'.png')})
    console.log(name,count,message)
    try {
      assert.equal(count,2,message)
      await contact.nth(1).click({timeout:2000})
      const rows=(await snapshot()).editorGuides.helpers
      assert.equal(rows.at(-1).kind,'point')
      const point=rows.at(-1).points[0]
      assert.ok(Math.abs(Math.hypot(point.x-source.transform.x-50,point.y-150)-50)<0.01)
      return {message,point}
    } finally {
      if(await button.getAttribute('aria-pressed')==='true') await button.click()
    }
  }
  await test('G11','Point → Tangent ile Circle üzerinde ikinci teması seç',()=>check('Basic circle',100))
  await test('G12','Point → Tangent ile Ellipse üzerinde ikinci teması seç',()=>check('Round ellipse',-100))
}
