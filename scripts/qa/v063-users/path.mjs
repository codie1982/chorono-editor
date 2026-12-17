import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {unzipSync} from 'fflate'
import {join} from 'node:path'
import {out} from './desktop.mjs'
/** Decode an actual MCP image and locate the red circle and the blue text in composition pixels. */
async function marks(page,data) {
  return page.evaluate(async data=>{
    const image=new Image()
    image.src='data:image/png;base64,'+data
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=image.width;canvas.height=image.height
    const ctx=canvas.getContext('2d')
    ctx.drawImage(image,0,0)
    const rgba=ctx.getImageData(0,0,image.width,image.height).data
    const bounds=condition=>{
      let left=image.width,right=-1,top=image.height,bottom=-1,n=0
      for(let i=0;i<rgba.length;i+=4){
        if(rgba[i+3]<180||!condition(rgba[i],rgba[i+1],rgba[i+2])) continue
        const x=(i/4)%image.width,y=Math.floor(i/4/image.width)
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);n++
      }
      return {x:(left+right+1)/2,y:(top+bottom+1)/2,w:right-left+1,h:bottom-top+1,n}
    }
    return {red:bounds((r,g,b)=>r>205&&g<110&&b<110),blue:bounds((r,g,b)=>r<100&&g<130&&b>190)}
  },data)
}
/** A motion designer binds two objects to an existing trimmed stroke without duplicating its source. */
export async function path({test,read,snapshot,call,write,batch,png,reject,script,portable,page,first}){
  const tl=first.scene.timelines[0]?.id??'qa'
  const timelineIds=[tl]
  let guide,ball,text
  const bind=(layerId,offsetY)=>({layerId,pathLayerId:guide.id,offsetX:-12,offsetY,orientToNormal:true,animateMs:1000,timelineId:tl})
  const layer=async id=>(await snapshot()).layers.find(l=>l.id===id)
  await test('P1','Önce dry run ile Path Stroke, daire ve metni önizle, sonra uygula',async()=>{
    await script(`
      scene.composition({width:640,height:360,durationMs:1500,frameRate:30,backgroundColor:'#FFFFFF'});
      const guide=scene.add('pathStroke');
      guide.patch({name:'Trimmed path',pathStroke:{path:{shapeType:'custom',customPath:'M20 0 L120 0 L220 0'},stroke:{color:'#279665',width:5,cap:'round'},trim:{mode:'movingSegment',offset:0.4,segmentLength:0.2}}});
      const ball=scene.add('circle');ball.set({name:'Red circle'});ball.fill='#EE3322';
      const caption=scene.add('text');caption.set({name:'Blue caption'});caption.text='TEST';caption.font({size:22,weight:'700',color:'#153BE1'});caption.size=[90,30];
    `)
    const scene=await snapshot()
    guide=scene.layers.find(l=>l.type==='pathStroke')
    ball=scene.layers.find(l=>l.shape==='circle')
    text=scene.layers.find(l=>l.type==='text')
    assert.ok(guide&&ball&&text)
    assert.equal(scene.layers.length,3)
    return [guide.name,ball.name,text.name]
  })
  if (!guide||!ball||!text) throw Error('Missing path input')
  await test('P2','Daire ve metni aynı eğriye farklı Y ofseti ve normal yönüyle bağla',async()=>{
    await batch([bind(ball.id,20),bind(text.id,160)].map(args=>({name:'assign_motion_path',arguments:args})))
    const scene=await snapshot()
    assert.equal(scene.layers.length,3)
    assert.deepEqual(await layer(guide.id),guide)
    for(const target of [ball,text]){
      const f=(await layer(target.id)).followPath
      assert.equal(f.pathLayerId,guide.id)
      assert.equal(f.attachment,'pivot')
      assert.equal(f.offsetX,-12);assert.equal(f.offsetY,target===ball?20:160)
      assert.equal(f.orientToNormal,true);assert.equal(f.orientToPath,true)
    }
    return scene.timelines.find(t=>t.id===tl).tracks.map(t=>t.target)
  })
  await test('P3','İlk, orta ve son karede piksel konumu ile normal yönünü kontrol et',async()=>{
    const frames=[]
    for(const timeMs of [0,500,1000]){
      const overrides=await call('evaluate_frame',{timeMs,timelineIds})
      const pixels=await marks(page,await png('follow-'+timeMs,{timeMs,timelineIds}))
      console.log('frame',timeMs,JSON.stringify(overrides.values).slice(0,160),JSON.stringify(pixels))
      for(const id of [ball.id,text.id]) assert.equal(overrides.values['layers.'+id+'.followPath.progress'],timeMs/1000)
      frames.push({timeMs,...pixels})
    }
    for(const {timeMs,red,blue} of frames) {
      assert.ok(red.n>100&&blue.n>30)
      assert.ok(Math.abs(red.x-(88+timeMs/5))<=1&&Math.abs(red.y-100)<=1,JSON.stringify(red))
      assert.ok(blue.h>blue.w*1.5,'Caption should stand vertically on a horizontal path')
      assert.ok(Math.abs(blue.x-frames[0].blue.x-timeMs/5)<=1)
    }
    return frames
  })
  await test('P4','Ofset değişince yalnızca daireyi taşı, metni ve anahtarları koru',async()=>{
    const before=await snapshot(),args={timeMs:500,timelineIds}
    const old=await marks(page,await png('follow-original',args))
    await write('assign_motion_path',{...bind(ball.id,66),offsetX:28})
    const current=await marks(page,await png('follow-offset',args))
    console.log('Moved',JSON.stringify(current))
    assert.equal(current.red.x-old.red.x,40);assert.equal(current.red.y-old.red.y,46)
    assert.deepEqual(current.blue,old.blue)
    assert.deepEqual(await layer(guide.id),guide)
    assert.deepEqual((await snapshot()).timelines,before.timelines)
    await write('undo')
    return current
  })
  await test('P5','Geçersiz ofseti QuickJS içinde reddet ve kaynağı koru',()=>reject(()=>write('run_script',{dryRun:true,code:'scene.get('+JSON.stringify(ball.id)+').followPath('+JSON.stringify(guide.id)+',{offsetX:"bad"})'}),/finite|number/i))
  await test('P6','Kendi kendisini izleyen bir kaynağa izin verme',()=>reject(()=>write('assign_motion_path',{...bind(guide.id,0)}),/circular|cycle|itself/i))
  await test('P7','Tasarımcının klavye düzenlemesini eski MCP isteğinden koru',async()=>{
    await page.getByTestId('canvas-viewport').click({position:{x:20,y:20}})
    const {documentEpoch}=await read()
    await call('select_layers',{documentEpoch,layerIds:[guide.id]})
    const prior=await read()
    assert.equal(prior.selected.primaryLayerId,guide.id)
    await page.keyboard.press('ArrowDown')
    const after=await read()
    assert.equal(after.documentEpoch,documentEpoch)
    assert.notEqual(after.revision,prior.revision)
    assert.equal((await layer(guide.id)).transform.y,guide.transform.y+1)
    await assert.rejects(call('delete_layer',{layerId:guide.id,expectedRevision:prior.revision,readToken:prior.readToken}),/revision conflict|SOURCE_REVISION_CONFLICT/i)
    assert.deepEqual(await snapshot(),after.scene)
    await write('undo')
    assert.deepEqual(await layer(guide.id),guide)
    return '1 px'
  })
  await portable('P8',s=>({layers:s.layers,timelines:s.timelines}),/follow-path-v2/)
  await test('P9','Yeniden açılan projeyi orta karede önizle',async()=>{
    const pixels=await marks(page,await png('follow-reopened',{timeMs:500,timelineIds}))
    assert.ok(Math.abs(pixels.red.x-188)<=1&&Math.abs(pixels.red.y-100)<=1)
    return pixels
  })
  await test('P10','Uyumsuz Runtime JSON çıktısını açıklama ile engelle',()=>reject(()=>call('export_runtime',{name:'path-runtime'}),/follow-path-v2/))
  await test('P11','İki kare/saniye PNG dizisi dışa aktar, konumları önizlemeyle karşılaştır',async()=>{
    const exported=await call('export_sequence',{name:'path-sequence',fps:2,timelineIds})
    const archive=await readFile(exported.path)
    await writeFile(join(out,'path-sequence.zip'),archive)
    const entries=unzipSync(archive), images=Object.keys(entries).filter(f=>f.endsWith('.png')).sort()
    const xs=[]
    for(const key of images) {
      const {red}=await marks(page,Buffer.from(entries[key]).toString('base64'))
      xs.push(red.x)
    }
    console.log('Exported',JSON.stringify(images),JSON.stringify(xs))
    assert.deepEqual(xs,[88,188,288])
    return {xs,files:images,warnings:exported.warnings}
  })
}
