import assert from 'node:assert/strict'
/** A designer measures a layout, locks the destination and constructs a tangent point. */
export async function guides({test,snapshot,call,write,batch,png,reject,portable}){
  const p=(x,y=0)=>({x,y})
  const add=(id,kind,...points)=>({kind:'add',helper:{id,kind,points}})
  const patch=(id,patch)=>({kind:'update',id,patch})
  const link=(id,kind,source,other,extra={})=>({kind:'link',id,link:{kind,source,other,...extra}})
  const edit=operation=>write('edit_viewport_helpers',{operation})
  const group=ops=>batch(ops.map(operation=>({name:'edit_viewport_helpers',arguments:{operation}})))
  const points=async id=>(await snapshot()).editorGuides.helpers.find(h=>h.id===id).points
  const measure=async pts=>{
    const r=await call('measure_2d',{kind:'distance',points:pts})
    return (typeof r.content==='string'?JSON.parse(r.content):r).length
  }
  const empty=await png('before-helpers')
  await test('H1','Birim değişirken piksel geometrisini koru',async()=>{
    await edit({kind:'calibrate',calibration:{unit:'cm',pixelsPerInch:254}})
    const x=await measure([p(0),p(300,400)])
    assert.equal(x.value,5);assert.equal(x.pixels,500);assert.equal(x.unit,'cm')
    return x
  })
  await test('H2','İki kutu arasında 600 px boşluğu 200 px yap',async()=>{
    await group([add('a','box',p(0),p(100,100)),add('b','box',p(700),p(800,100)),add('gap','distance',p(100,50),p(700,50)),link('gap','measurement','a','b')])
    assert.equal((await measure(await points('gap'))).pixels,600)
    await edit({kind:'setGap',id:'gap',lengthPx:200})
    assert.deepEqual(await points('a'),[p(0),p(100,100)])
    assert.deepEqual(await points('b'),[p(300),p(400,100)])
    const length=await measure(await points('gap'))
    assert.equal(length.pixels,200)
    return length
  })
  await test('H3','Geri al ve yinele ile ölçüyü ve kutuyu birlikte taşı',async()=>{
    await write('undo')
    assert.equal((await measure(await points('gap'))).pixels,600)
    assert.equal((await points('b'))[0].x,700)
    await write('redo')
    assert.equal((await measure(await points('gap'))).pixels,200)
    assert.equal((await points('b'))[0].x,300)
  })
  await test('H4','Kilitli kutu için ölçü değişikliğini kayıpsız reddet',async()=>{
    await edit(patch('b',{locked:true}))
    return reject(()=>edit({kind:'setGap',id:'gap',lengthPx:80}),/Unlock|locked/i)
  })
  await test('H5','Hatalı toplu işlemde ilk değişikliği de geri çevir',async()=>{
    return reject(()=>group([patch('a',{name:'atomic-test'}),{kind:'setGap',id:'gap',lengthPx:80}]),/Unlock|locked/i)
  })
  await test('H6','Dairenin iki teğet temas noktasını hesapla',async()=>{
    await group([add('ring','circle',p(0),p(10)),add('origin','point',p(20)),add('follower','point',p(50,50)),link('follower','tangent','ring','origin',{branch:0})])
    const [a]=await points('follower')
    assert.ok(Math.abs(a.x-5)<1e-6 && Math.abs(a.y+Math.sqrt(75))<1e-6)
    await reject(()=>edit(link('follower','tangent','ring','origin',{branch:1})),/unlink the existing source/i)
    await group([{kind:'unlink',id:'follower'},link('follower','tangent','ring','origin',{branch:1})])
    const [b]=await points('follower')
    assert.ok(Math.abs(b.x-5)<1e-6 && Math.abs(b.y-Math.sqrt(75))<1e-6)
    return [a,b]
  })
  await test('H7','Daire içine düşen teğeti reddet, dış noktayı taşıyınca yeniden hesapla',async()=>{
    await reject(()=>edit(patch('origin',{points:[p(5)]})),/unavailable|tangent/i)
    await edit(patch('origin',{points:[p(25)]}))
    const [a]=await points('follower')
    assert.ok(Math.abs(a.x-4)<1e-6&&Math.abs(Math.hypot(a.x,a.y)-10)<1e-6)
    return a
  })
  await test('H8','200 px uzunluğu koruyarak ölçü çizgisini döndür',async()=>{
    await group([add('fixed','distance',p(120,120),p(320,120)),patch('fixed',{lengthLocked:true})])
    await reject(()=>edit(patch('fixed',{points:[p(120,120),p(321,120)]})),/length|unlock/i)
    await edit(patch('fixed',{points:[p(120,120),p(120,320)]}))
    assert.equal((await measure(await points('fixed'))).pixels,200)
  })
  await test('H9','Yardımcı çizgileri nihai PNG’ye taşıma',async()=>{
    assert.ok((await snapshot()).editorGuides.helpers.length>=7)
    assert.ok((await png('after-helpers'))===empty,'Helper overlay changed output')
  })
  await portable('H10',s=>s.editorGuides)
  await test('H11','Görsel katman yokken fazla katman uyarısı verme',async()=>{
    const s=await snapshot()
    assert.equal(s.layers.length,0)
    assert.ok(s.editorGuides.helpers.length>0)
    const val=await call('validate_scene',{})
    assert.ok(!val.warnings?.some(w=>w.code==='EXCESSIVE_LAYERS'),JSON.stringify(val.warnings))
    assert.equal(val.valid,true)
    assert.ok(val.warnings?.some(w=>w.code==='EMPTY_SCENE'),JSON.stringify(val.warnings))
    return val.warnings
  })
}
