import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { rig } from '../verify.mjs'

/** Check neutral skin at bind and body motion at eight reference frames.
 * Probe each new channel on the decoded rig. No contralateral lid motion,
 * no deformed face skin during gaze and no stale target references. */
export function verifyGeometry(source,copy,face,api) {
  const before = rig(source), after = rig(copy)
  const a = new Vector3(), b = new Vector3()
  const body = after.mesh.geometry.attributes.position
  const neutralPeakMetres = {}
  for (const frame of [null,0,18,43,44,86,159,160,191]) {
    if (frame === null) {before.update(); after.update()}
    else { before.seek(frame/24); after.seek(frame/24) }
    let peak = 0
    for (let i=0;i<body.count;i++) peak = Math.max(peak,before.point(i,a).distanceTo(after.point(i,b)))
    assert.ok(peak < 1e-6)
    assert.deepEqual(before.nodes.get('n44').matrixWorld.elements,after.nodes.get('n44').matrixWorld.elements)
    neutralPeakMetres[frame ?? 'bind'] = peak
  }
  const ids = ['n66','n71','n72','n73','n74','n75','n76','n77','n78']
  const rest = ['n68','n69','n70'].map(id => after.nodes.get(id).quaternion.clone())
  const positions = ids.map(id => {
    const m=after.nodes.get(id)
    return Array.from({length:m.geometry.attributes.position.count},(_,i)=>m.getVertexPosition(i,new Vector3()))
  })
  const responses = {}
  for (const role of Object.keys(api.neutralFaceValues())) {
    const values = { ...api.neutralFaceValues(),[role]:1 }
    api.applyModelFace({...face,values},id => after.nodes.get(id))
    after.update()
    const moved = []
    for (const [index,id] of ids.entries()) {
      const m=after.nodes.get(id)
      const peak = positions[index].reduce((p,v,i)=>Math.max(p,m.getVertexPosition(i,a).distanceTo(v)),0)
      assert.ok(Number.isFinite(peak) && peak < .06)
      if (peak > 1e-6) moved.push(id)
    }
    const expected = role === 'jawOpen' ? ['n66','n75','n77','n78'] :
      role.startsWith('eyeLook') ? ['n71','n73'] : [face.morphs[role].nodeId]
    assert.deepEqual(moved,expected,role)
    responses[role] = moved
    rest.forEach((q,i)=>after.nodes.get('n'+(68+i)).quaternion.copy(q))
  }
  return {neutralPeakMetres,channels:copy.inventory.clips[0].channels.length,responses}
}
