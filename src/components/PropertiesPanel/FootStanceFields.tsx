import type { FootPlant2D } from '@/lib/rig2d/contact2d'
/** Retiming edits preserve the original receiver coordinate. Each blur commits
 * one validated native source change; Undo refreshes the keyed input value. */
export function FootStanceFields({plant,onChange}:{plant:FootPlant2D;onChange:(patch:Partial<FootPlant2D>)=>void}){
  const fields=[['plantMs','Plant (ms)'],['releaseMs','Release (ms)'],['approachMs','Approach (ms)'],['departMs','Depart (ms)'],['rotationOffsetDeg','Sole rotation offset (deg)']] as const
  return <details><summary>Stance timing / sole angle</summary>{fields.map(([key,label])=><label key={key} className="mt-1 flex items-center justify-between gap-2">{label}<input key={plant[key]} aria-label={label+' '+plant.id} type="number" className="w-24 rounded border border-slate-600 bg-slate-800 p-1" defaultValue={plant[key]} onBlur={e=>{const value=Number(e.target.value);if(e.target.value.trim()&&Number.isFinite(value)&&value!==plant[key])onChange({[key]:value})}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>)}</details>
}
