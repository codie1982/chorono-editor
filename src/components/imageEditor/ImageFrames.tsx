import { useState } from 'react'
import { imageFrameTicks } from '@/lib/asset/imageDocument/timing'
import type { LayeredImageDocument, ImageEdit } from '@/lib/asset/imageDocument'
import styles from './imageEditor.module.css'

/** Each cell selects native frame and layer IDs without creating a cel or
 * changing the source history. */
export function ImageFrames({ document, frame, selected, onFrame, onLayer, disabled, run }: {
  document: LayeredImageDocument
  frame: string
  selected: string
  onFrame(id: string): void
  onLayer(id: string): void
  disabled: boolean
  run(edit: ImageEdit): void
}) {
  const at = document.frames.indexOf(frame)
  const layers = document.layers.filter(layer => layer.kind === 'raster')
  const [destination, setDestination] = useState('')
  const source = layers.find(layer=>layer.id===selected)
  const targets = document.frames.filter(id=>id!==frame&&!source?.cels[id]?.operations.length)
  const target = targets.includes(destination) ? destination : targets[0]
  const unavailable = disabled || source?.locked || !source?.cels[frame]?.operations.length || !target
  return <div className={styles.frames} aria-label="Sprite frames">
    {document.frames.length>1 && <div className={styles.celTools}>
      <label>To <select aria-label="Empty destination frame" value={target??''} disabled={unavailable}
        onChange={event=>setDestination(event.target.value)}>
        {!target && <option value="">No empty frame</option>}
        {targets.map(id=><option key={id} value={id}>Frame {document.frames.indexOf(id)+1}</option>)}
      </select></label>
      {(['copyCel','moveCel'] as const).map(kind=><button type="button" key={kind} disabled={unavailable}
        onClick={()=>{run({kind,id:selected,from:frame,frame:target}); onFrame(target)}}>
        {kind==='copyCel'?'Copy cel':'Move cel'}</button>)}
    </div>}
    <table className={styles.frameMatrix} style={{ minWidth: 154 + document.frames.length * 52 }}>
      <thead>
        <tr><th scope="col">Katman / Cel</th><th className={styles.frameRange} colSpan={document.frames.length}>
          <span>{document.name}</span><span>1–{document.frames.length} · {document.fps} FPS</span>
        </th></tr>
        <tr><th scope="col"><div className={styles.frameOrder}>
          <button type="button" aria-label="Move frame earlier" title="Move frame earlier" disabled={disabled || at === 0}
            onClick={() => run({ kind: 'moveFrame', id: frame, direction: -1 })}>←</button>
          <button type="button" aria-label="Move frame later" title="Move frame later" disabled={disabled || at === document.frames.length - 1}
            onClick={() => run({ kind: 'moveFrame', id: frame, direction: 1 })}>→</button>
        </div></th>
        {document.frames.map((id, index) => <th key={id} scope="col">
          <button type="button" aria-label={`Frame ${index + 1}`} aria-pressed={frame === id} disabled={disabled}
            onClick={() => onFrame(id)}><span>{index + 1}</span><small>{(1000 * imageFrameTicks(document,id) / document.fps).toFixed(1)} ms</small></button>
        </th>)}</tr>
      </thead>
      <tbody>
        {layers.map(layer => <tr key={layer.id}>
          <th scope="row"><button type="button" disabled={disabled} aria-pressed={selected === layer.id}
            onClick={() => onLayer(layer.id)} title={layer.name}>{layer.name}</button></th>
          {document.frames.map((id, index) => {
            const populated = !!layer.cels[id]?.operations.length
            return <td key={id}><button type="button" disabled={disabled} aria-pressed={selected === layer.id && frame === id}
              aria-label={`${layer.name} · Frame ${index + 1} · ${populated ? 'Has pixels' : 'Empty'}`}
              onClick={() => { onLayer(layer.id); onFrame(id) }}>{populated ? '●' : '—'}</button></td>
          })}
        </tr>)}
      </tbody>
    </table>
  </div>
}
