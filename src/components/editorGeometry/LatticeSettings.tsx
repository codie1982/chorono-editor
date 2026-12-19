'use client'
import { useMemo, useState } from 'react'
import { latticeBounds } from '@/lib/geometry/mesh2d/modeling/lattice'
import { controlKey,latticeKeys,maxLatticeSize,maxLatticeOffset,readLattice,resetLattice } from '@/lib/modifiers/mesh/LatticeModifier'
import type { ModifierRecord } from '@/lib/modifiers/types'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'
import type { ChronoScene } from '@/lib/types'
import { latticeHasDrivers } from '@/lib/editor/modifiers/commands'
import { modifierParameterPath } from '@/lib/modifiers/parameterAnimation'
import { ModifierParameterKey } from './ModifierParameterKey'
import { previewLattice, shiftControls } from './latticeDraft'
import type { ModifierStackSession } from './useModifierStackSession'
import { SelectControl } from '../inputs/NativeFieldControls'
import ScrubInput from '../inputs/ScrubInput'

type Props = {
  layerId:string; scene:ChronoScene; input:Mesh2DGeometry; row:ModifierRecord; session:ModifierStackSession
  disabled:boolean; apply(patch:Record<string,number>):boolean
}

/** The inspector and canvas edit one row-scoped transient draft. Applying
 * creates one native command. Dimension changes require a pristine cage.
 * Only existing control addresses can be keyed or linked. */
export function LatticeSettings({layerId,scene,input,row,session,disabled,apply}:Props) {
  const cage=readLattice(row.settings), {columns,rows}=cage
  const [selected,select]=useState(controlKey(0,0))
  const bounds=useMemo(()=>latticeBounds(input),[input])
  const draft=session.lattice?.base===row ? session.lattice : undefined
  const preview=useMemo(()=>draft ? previewLattice(scene,layerId,draft) : {},[draft,scene,layerId])
  const current=draft ?? {base:row,bounds,values:{},selected:[selected]}
  const keys=latticeKeys(columns,rows)
  const active=keys.includes(current.selected[0]) ? current.selected[0] : keys[0]
  const drivers=latticeHasDrivers(scene,layerId,row.id)
  const changed=cage.offsets.some(p=>p.x || p.y)
  const locked=drivers || changed || !!draft
  const dirty=!!draft && !!Object.keys(draft.values).length
  const resize=(x:number,y:number)=>{
    if (!locked && apply({columns:x,rows:y})) select(keys[0])
  }
  const edit=(ids:readonly string[])=>{
    select(ids[0]);session.setLattice({...current,selected:ids})
  }
  const stop=()=>{ select(active);session.setLattice(undefined) }
  const button='rounded border border-gray-600 px-2 min-h-8 hover:bg-gray-700 focus-visible:outline-sky-300 disabled:opacity-40'
  return <fieldset className="min-w-0 space-y-2" aria-label="Lattice controls" disabled={disabled}>
    <div className="flex flex-wrap gap-1">{[2,3,4,5,6].map(n=><button className={button+' aria-pressed:bg-blue-800'}
      type="button" key={n} disabled={locked} aria-pressed={columns===n && rows===n}
      onClick={()=>resize(n,n)}>{n}×{n}</button>)}</div>
    <div className="grid gap-2" style={{gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,8rem),1fr))'}}>
      {(['Columns','Rows'] as const).map(label=><label className="min-w-0" key={label}>{label}
        <ScrubInput fieldLabel={'Lattice '+label} min={2} max={maxLatticeSize} step={1} integer resetValue={3}
          value={label==='Columns'?columns:rows} disabled={disabled||locked}
          onChange={n=>label==='Columns'?resize(n,rows):resize(columns,n)} />
      </label>)}
    </div>
    {locked && <p className="text-amber-200">{drivers?'Animation or wires use these controls. Keep this grid or add a separate FFD.':
      draft?'Finish this draft before resizing.':'Reset and apply before resizing, or add another FFD.'}</p>}
    <p>{keys.length} points · {current.selected.length} selected</p>
    <div className="flex flex-wrap gap-2">
      {!draft && <button type="button" className={button} onClick={()=>edit([active])}>Edit Lattice</button>}
      <button type="button" className={button} onClick={()=>edit(keys)}>Select all points</button>
    </div>
    <SelectControl aria-label="Lattice point" value={active} onChange={e=>edit([e.target.value])}>
      {keys.map((id,index)=><option value={id} key={id}>Row {Math.floor(index/columns)+1} · Column {index%columns+1}</option>)}
    </SelectControl>
    {(['X','Y'] as const).map(axis=>{
      const key=active+axis, path=modifierParameterPath(row.id,key)
      const label='Lattice '+axis+' offset', value=Number(draft?.values[key] ?? row.settings[key])
      return <div key={axis} className="space-y-1"><span>{label} (px)</span>
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1"><ScrubInput propertyPath={path} fieldLabel={label} value={value} resetValue={0}
            min={-maxLatticeOffset} max={maxLatticeOffset} step={.5} disabled={disabled}
            onChange={n=>session.setLattice(shiftControls({...current,selected:draft?.selected ?? [active]},
              {x:axis==='X'?n-value:0,y:axis==='Y'?n-value:0}))} /></div>
          <ModifierParameterKey path={path} label={label} value={value} disabled={disabled||dirty} />
        </div>
      </div>
    })}
    {preview.error && <p role="alert" className="text-amber-200">{preview.error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} onClick={()=>session.setLattice({...current,values:resetLattice(columns,rows)})}>Reset Lattice</button>
      {draft && <>
        <button type="button" className={button} onClick={stop}>Cancel</button>
        <button type="button" className={button+' bg-blue-700'} disabled={!dirty || !!preview.error}
          onClick={()=>{ if (apply(draft.values)) stop() }}>Apply Lattice</button>
      </>}
    </div>
  </fieldset>
}
