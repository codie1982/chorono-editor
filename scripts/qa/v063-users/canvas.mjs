import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {join} from 'node:path'
import {out} from './desktop.mjs'
/** Bridge real pointer/keyboard UI actions to independent MCP reads on the same document. */
export async function canvas({test,call,read,snapshot,write,png,script,page,portable}){
  await script(`
    scene.composition({width:640,height:360,durationMs:1200,frameRate:30,backgroundColor:'#FFFFFF'});
    const line=scene.add('pathStroke');
    line.patch({name:'Outline',pathStroke:{path:{shapeType:'custom',customPath:'M20 0 L420 0'},stroke:{color:'#279665',width:5,cap:'round'},trim:{mode:'movingSegment',offset:0,segmentLength:1}}});
    const label=scene.add('text');label.set({name:'Heading'});label.text='Chorono';label.font({size:42,color:'#153BE1'});label.pos=[220,190];label.size=[210,64];
  `)
  const scene=await snapshot(),line=scene.layers.find(l=>l.type==='pathStroke'),label=scene.layers.find(l=>l.type==='text')
  const select=async id=>{
    const {documentEpoch}=await read()
    await call('select_layers',{documentEpoch,layerIds:[id]})
    assert.equal((await read()).selected.primaryLayerId,id)
  }
  const layer=async id=>(await snapshot()).layers.find(l=>l.id===id)
  const quick=page.getByRole('complementary',{name:'Quick appearance'})
  const widths=page.getByRole('textbox',{name:/^stroke width$/i})
  const floating=quick.getByRole('textbox',{name:/^stroke width$/i})
  const fixed=widths.and(page.locator(':not(.desktop-quick-appearance *)'))
  const fill=async (box,value)=>{
    await box.fill(String(value),{timeout:2500})
    await box.press('Enter')
    await delay(120)
  }
  await test('C1','Quick Appearance değişikliğini Properties ve MCP üzerinden oku',async()=>{
    await select(line.id)
    await quick.waitFor({timeout:3000})
    await fill(floating,15)
    assert.equal(await fixed.inputValue({timeout:2500}),'15')
    assert.equal((await layer(line.id)).pathStroke.stroke.width,15)
    await png('canvas-width-15')
  })
  await test('C2','Properties üzerinden değiştir, aynı kalınlığı yüzen panelde gör',async()=>{
    await select(line.id)
    await fill(fixed,18)
    assert.equal(await floating.inputValue({timeout:2500}),'18')
    assert.equal((await layer(line.id)).pathStroke.stroke.width,18)
    await page.screenshot({path:join(out,'canvas-panels.png')})
  })
  const capture=async name=>page.screenshot({path:join(out,name+'.png')})
  const convert=async accept=>{
    await select(label.id)
    await delay(200)
    const area=await page.getByTestId('canvas-viewport').locator('canvas[width="640"][height="360"]').first().boundingBox()
    assert.ok(area)
    const x=area.x+area.width*260/640, y=area.y+area.height*209/360
    await page.mouse.click(x,y,{button:'right'})
    const menu=name=>page.getByRole('menuitem',{name,exact:true})
    try {
      await menu('Convert').hover({timeout:2500})
      const seen=page.waitForEvent('dialog',{timeout:4000}).then(async dialog=>{
        const message=dialog.message()
        if(accept&&/Use Geist/.test(message)) await dialog.accept()
        else await dialog.dismiss()
        return message
      })
      await Promise.all([seen,menu('Convert Spline').click({timeout:3000})])
      assert.match(await seen,/Use Geist/)
    }catch(err){
      await capture('canvas-convert-debug')
      await page.keyboard.press('Escape')
      throw err
    }
  }
  await test('C3','Font eksikse dönüştürmeyi iptal et, metni aynı bırak',async()=>{
    const before=await snapshot()
    await png('text-original')
    await convert(false)
    assert.deepEqual(await snapshot(),before)
  })
  await test('C4','Test projesinde Geist onayıyla metni aynı konum ve kimlikte spline yap',async()=>{
    await convert(true)
    for(let n=0;n<40&&(await layer(label.id))?.type!=='spline';n++) await delay(100)
    const actual=await layer(label.id)
    assert.equal(actual.type,'spline')
    assert.equal((await snapshot()).layers.length,2)
    assert.deepEqual(actual.transform,label.transform)
    assert.equal(actual.name,label.name)
    assert.ok(Object.keys(actual.spline.points).length>10)
    await png('text-converted')
    await capture('canvas-spline')
    return {sameId:actual.id===label.id,points:Object.keys(actual.spline.points).length,x:actual.transform.x,y:actual.transform.y}
  })
  await test('C5','Geri Al ile özgün metni, Yinele ile eğriyi aynı kimliğe getir',async()=>{
    assert.equal((await layer(label.id)).type,'spline')
    await write('undo')
    assert.deepEqual(await layer(label.id),label)
    await write('redo')
    assert.equal((await layer(label.id)).type,'spline')
  })
  await portable('C6',s=>s.layers)
}
