'use client'

import { useState } from 'react'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

/** Remember the user's inclusive range for this source only. Native APIs
 * receive a zero-based offset and count, never one-based end points. */
export function useDeliveryRange(id:string,total:number) {
  const [range,setRange]=useState({id:'',total:0,first:1,last:1})
  const {first,last}=range.id===id && range.total===total ? range : {first:1,last:total}
  return {first,last,total,from:first-1,count:last-first+1,
    update:(a:number,b:number)=>setRange({id,total,first:a,last:b})}
}

/** Display the actual range duration without rounding each frame separately. */
export function DeliveryRange({range,fps,sequence,disabled}:{
  range:ReturnType<typeof useDeliveryRange>; fps:number; sequence:boolean; disabled?:boolean
}) {
  const {first,last,total,count,update}=range
  return <>
    <div className={styles.pair}>
      <ModelNumber layout="column" label="First frame" min={1} max={last} value={first} step={1} integer
        resetValue={1} disabled={disabled} onChange={n=>update(n,last)} />
      <ModelNumber layout="column" label="Last frame" min={first} max={total} value={last} step={1} integer
        resetValue={total} disabled={disabled} onChange={n=>update(first,n)} />
    </div>
    <small className={styles.hint}>{count} frames · {fps} fps · {(count/fps).toFixed(3)} s
      {sequence && <><br/>frame_000000.png · PNG with alpha</>}</small>
  </>
}
