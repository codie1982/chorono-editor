import assert from 'node:assert/strict'
/** A mesh artist uses the current logical edge IDs, keeps UVs and protects authored deformations. */
export async function mesh({test,snapshot,call,write,reject,portable,png}){
  let layerId,ids,topologyHash,modifierId,base,affected
  const layer=async()=> (await snapshot()).layers.find(l=>l.id===layerId)
  const geo=async()=> (await layer()).mesh2d.geometry
  const select=async mode=>{
    const value=await call('get_mesh2d_selection',{layerId,query:{kind:'all',mode}})
    return (typeof value.content==='string'?JSON.parse(value.content):value).ids
  }
  const connect=()=>write('edit_mesh2d_topology',{layerId,action:'connectEdges',ids,segments:3,topologyHash})
  const edit=operation=>write('edit_2d_modifier_stack',{layerId,operation})
  const change=values=>edit({kind:'settings',modifierId,values})
  const modifiers=async()=> (await layer()).modifierStack.modifiers
  await test('M1','400×200 piksel tek hücreli Mesh2D oluştur',async()=>{
    layerId=(await write('create_layer',{kind:'mesh2d'})).addedLayerIds[0]
    await write('set_mesh2d_grid',{layerId,grid:{columns:1,rows:1,width:400,height:200}})
    base=await geo()
    assert.equal(base.topology.vertexIds.length,4)
    topologyHash=base.topology.topologyHash
    const edges=await select('edge')
    assert.equal(edges.length,4)
    ids=edges.filter(e=>JSON.parse(e).every(k=>k.split(':')[1]===JSON.parse(e)[0].split(':')[1]))
    assert.equal(ids.length,2)
    return ids
  })
  if (!ids?.length) throw Error('Mesh source missing')
  const face=(await select('face'))[0]
  const addVertex=(x,y)=>write('edit_mesh2d_topology',{layerId,action:'addVertex',ids:[face],topologyHash,x,y})
  await test('M2','Seçili yüzün dışındaki noktayı reddet',()=>reject(()=>addVertex(450,80),/inside|outside/i))
  await test('M3','Yüz içine vertex ekle, UV koordinatını ve tek adımda geri almayı denetle',async()=>{
    await addVertex(100,50)
    const added=await geo()
    assert.equal(added.topology.vertexIds.length,5)
    assert.deepEqual(added.uvs.slice(-2),[.25,.25])
    assert.equal((await select('face')).length,4)
    await write('undo')
    assert.deepEqual(await geo(),base)
    return {x:100,y:50,u:.25,v:.25}
  })
  await test('M4','Karşılıklı iki kenarı üç kez bağla, yüz ve UV konumlarını denetle',async()=>{
    await connect()
    affected=await geo()
    const {positions,uvs,topology}=affected
    assert.equal(topology.vertexIds.length,10)
    assert.equal((await select('edge')).length,13)
    assert.equal((await select('face')).length,4)
    const xs=[],ys=[]
    for(let i=0;i<positions.length;i+=2) {
      xs.push(positions[i]);ys.push(positions[i+1])
      assert.ok(Math.abs(uvs[i]-positions[i]/400)<1e-6)
      assert.ok(Math.abs(uvs[i+1]-positions[i+1]/200)<1e-6)
    }
    assert.deepEqual(xs.sort((a,b)=>a-b),[0,0,100,100,200,200,300,300,400,400])
    assert.deepEqual(ys.sort((a,b)=>a-b),[0,0,0,0,0,200,200,200,200,200])
    return {vertices:10,edges:13,faces:4,columns:xs}
  })
  await test('M5','Eski kenar kimlikleri ile ikinci Connect işlemini engelle',()=>reject(connect,/topology|changed|stale|out of date/i))
  await test('M6','Geri al ve yinele ile topolojiyi ve UV verisini eksiksiz yükle',async()=>{
    await write('undo')
    assert.deepEqual(await geo(),base)
    await write('redo')
    assert.deepEqual(await geo(),affected)
  })
  await test('M7','UV Map üzerine boş bir 3×3 FFD ekle, sonra 6×6 yap',async()=>{
    await write('set_mesh2d_uv_map',{layerId,settings:{offsetX:4}})
    await edit({kind:'add',type:'meshFFD'})
    const cage=(await modifiers()).find(m=>m.type==='meshFFD')
    assert.equal(cage.settings.columns,3)
    assert.equal(cage.settings.rows,3)
    modifierId=cage.id
    await change({columns:6,rows:6})
    const layers=await modifiers(),active=layers.find(m=>m.id===modifierId)
    assert.equal(active.settings.columns,6)
    assert.equal(active.settings.rows,6)
    assert.equal(layers.find(m=>m.type==='meshUVMap').settings.offsetX,4)
    return layers.map(m=>m.type)
  })
  await test('M8','Kafes köşesini 12 px kaydır, UV’leri ve görünür sonucu karşılaştır',async()=>{
    const previous=await png('mesh-before',{width:960})
    const {uvs}=await geo()
    await change({p0_0X:12})
    const now=await png('mesh-after',{width:960})
    assert.equal((await modifiers()).find(m=>m.id===modifierId).settings.p0_0X,12)
    assert.deepEqual((await geo()).uvs,uvs)
    assert.ok(previous!==now,'Rendered PNG did not change')
  })
  await test('M9','Deforme edilmiş kafesi küçültüp düzenlemeyi kaybetmeyi önle',()=>reject(()=>change({columns:3,rows:3}),/reset|clear|lattice/i))
  await test('M10','Kafesin sınırı dışındaki kontrol noktasını reddet',()=>reject(()=>change({p7_7X:1}),/outside|invalid/i))
  await test('M11','Sınır hatalarından sonra Geri Al yalnızca son geçerli hamleyi kaldırsın',async()=>{
    await write('undo')
    const cage=(await modifiers()).find(m=>m.id===modifierId)
    assert.equal(cage.settings.p0_0X??0,0)
    assert.equal(cage.settings.columns,6)
    await write('redo')
    assert.equal((await modifiers()).find(m=>m.id===modifierId).settings.p0_0X,12)
  })
  await portable('M12',s=>s.layers.map(l=>[l.id,l.mesh2d?.geometry,l.modifierStack]))
}
