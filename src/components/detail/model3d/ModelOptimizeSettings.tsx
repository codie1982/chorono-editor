import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { PolyEditSelection } from '@/lib/model3d/modeling/poly/editSelection'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { evaluatePolyObject } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import { polyModifierRecords } from '@/lib/model3d/modeling/stack/polyStackSource'
import type { OptimizeSettings } from '@/lib/model3d/modeling/optimize/native'
import { OptimizeFields } from './OptimizeImport'

/** Project the same local, oblique view for both wire previews. */
function Wire({mesh,title}:{mesh:MeshSnapshot;title:string}) {
  const points=new Map(mesh.vertices.map(({id,position:{x,y,z}})=>[id,[x-.45*z,.4*z-y]]))
  const all=Array.from(points.values()), xs=all.map(p=>p[0]),ys=all.map(p=>p[1])
  const left=Math.min(...xs),top=Math.min(...ys),size=Math.max(Math.max(...xs)-left,Math.max(...ys)-top,1e-8)
  return <figure className="min-w-0"><svg role="img" aria-label={title} viewBox={[left-.05*size,top-.05*size,size*1.1,size*1.1].join(' ')}>
    <path d={mesh.edges.map(({vertices:[a,b]})=>'M'+points.get(a)+'L'+points.get(b)).join('')} stroke="currentColor" strokeWidth={size*.006} fill="none"/>
  </svg><figcaption>{title}</figcaption></figure>
}

/** Bind a face subset only against this row's input topology. Edits follow
 * the stack's existing preview/Undo owner, including cancel and Apply Through. */
export function ModelOptimizeSettings({object,id,settings,selection,patch}:{
  object:PrimitiveObject;id:string;settings:OptimizeSettings;selection:PolyEditSelection|null;patch:(v:Record<string,unknown>)=>void
}) {
  const index=polyModifierRecords(object).findIndex(r=>r.id===id)
  const input=evaluatePolyObject(object,index), output=evaluatePolyObject(object,index+1)
  const fingerprint=topologyFingerprint(input.mesh)
  const before=input.mesh.faces.reduce((n,f)=>n+f.corners.length-2,0)
  const report=output!==input?output.optimize:undefined
  const canCapture=selection?.objectId===object.id && selection.mode==='polygon' && selection.ids.length && selection.sourceFingerprint===fingerprint
  return <>
    <OptimizeFields value={settings} max={before} onChange={v=>patch({...v})}/>
    <p>Changed polygons become triangles. Use 100% to select input faces. Boundaries and pins stay fixed.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={!canCapture} className="rounded border border-slate-600 p-1 disabled:opacity-50"
        onClick={()=>patch({faceIds:selection?.ids,inputFingerprint:fingerprint})}>Use selected faces</button>
      <button type="button" className="rounded border border-slate-600 p-1" onClick={()=>patch({faceIds:[],inputFingerprint:''})}>All faces</button>
    </div>
    <p>{settings.faceIds.length?settings.faceIds.length+' bound faces':'Object · respects Select'}</p>
    <div className="grid grid-cols-2 gap-2 text-sky-300"><Wire mesh={input.mesh} title={'Input · '+before}/><Wire mesh={output.mesh} title={'Output · '+(report?.after??before)}/></div>
    <p role="status">{report?`${report.stop} · error ${report.error.toPrecision(3)} · ≈${Math.ceil(report.bytes/1024)} KiB`:'Unchanged'}</p>
  </>
}
