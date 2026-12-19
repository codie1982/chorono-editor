'use client'
import { useState } from 'react'
import type { ExpressionValueType } from '@/lib/core/expression/ExpressionValue'
import type { ChronoScene } from '@/lib/types'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'

const examples: Record<ExpressionValueType, string[]> = {
  number: ['round(53/2)', 'floor(53/2)', 'ceil(53/2)', 'abs(-1)', 'sign(-2)', 'min(2,3)', 'max(2,3)',
    'clamp(5,0,10)', 'map(5,0,10,0,100)', 'lerp(10,50,0.5)', 'sin(pi/2)', 'cos(pi)', 'tan(0)', 'asin(1)',
    'acos(0)', 'atan(1)', 'atan2(1,0)', 'rad(90)', 'deg(pi)', 'sqrt(9)', 'cbrt(8)', 'pow(2,3)', 'dist(1,5)',
    'distance(0,0,3,4)', 'loop(12,5)', 'pingpong(7,5)', 'easeIn(0.5)', 'easeOut(0.5)', 'smoothstep(0.5)',
    'smootherstep(0.5)', 'random(42,0)', 'noise(42,0.5)', 'wiggle(42,0.5,2,10)', 'if(1<2,1,0)',
    'x(vec2(3,4))','y(vec2(3,4))', ...['red','green','blue','alpha'].map(fn => fn + '(rgb(40,80,120))')],
  boolean: ['1 < 2', 'if(2 > 1,true,false)'],
  string: ['concat("Layer ",str(2))', 'fixed(pi,2)', 'str(12)'],
  color: ['rgb(40,120,230)', 'rgba(40,120,230,0.5)', 'color("#ff7700")', 'mixColor("#ff0000","#0000ff",0.5)'],
  vec2: ['vec2(10,20)'],
}

/** Type-filtered recipes are drafts. Selecting one never modifies the scene. */
export function FormulaHelp({ kind, live, select }: { kind: ExpressionValueType; live?: boolean; select(text: string): void }) {
  const [query, setQuery] = useState('')
  const choices = live && kind === 'number'
    ? ['round(lerp(10,50,timeNormalized))', 'wiggle(42,timeSec,2,10)', 'pingpong(timeSec,2)', ...examples.number]
    : examples[kind]
  const rows = choices.filter(text => text.toLowerCase().includes(query.trim().toLowerCase()))
  return <details className="mt-2 text-xs">
    <summary className="cursor-pointer text-sky-300">Functions and examples</summary>
    <input type="search" aria-label="Find a function" placeholder="Search functions" value={query}
      onChange={event => setQuery(event.target.value)} className="my-2 w-full rounded border border-slate-600 bg-slate-950 p-2" />
    <div className="flex max-h-32 flex-wrap gap-1 overflow-auto">
      {rows.map(item => <button type="button" key={item} onClick={() => select(item)}
        className="rounded bg-slate-800 p-2 font-mono hover:bg-blue-800">{item}</button>)}
      {!rows.length && <span role="status">No matching functions</span>}
    </div>
    {kind === 'number' && <p className="mt-2 text-slate-300">atan2(y,x) returns radians. distance(x1,y1,x2,y2) uses field units.
      loop and pingpong take time and a positive period in the same units. wiggle takes seed, seconds, Hz and amplitude.</p>}
  </details>
}

/** Explicitly sample 21 local times through the production frame evaluator.
 * Gaps mark invalid values. Never evaluate the entire timeline per keystroke. */
export function FormulaSamples({ scene, timelineId, target }: { scene: ChronoScene; timelineId: string; target: string }) {
  const [samples, setSamples] = useState<Array<number | null>>([])
  const duration = scene.timelines.find(t => t.id === timelineId)?.durationMs ?? 0
  const draw = () => setSamples(Array.from({ length: 21 }, (_, i) => {
    const localTimeMs = duration * i / 20
    try {
      const frame = evaluateSceneFrame(scene, localTimeMs, { externalTime: { timelineId, localTimeMs } })
      const v = frame.overrides.get(target)
      return typeof v === 'number' && Number.isFinite(v) && !frame.expressionErrors?.has(target) ? v : null
    } catch { return null }
  }))
  const values = samples.filter((v): v is number => v !== null)
  const min = Math.min(...values), range = Math.max(...values) - min
  return <div className="my-2 text-xs">
    <button type="button" onClick={draw} className="rounded bg-slate-800 p-2">Sample timeline · {duration} ms</button>
    {samples.length > 0 && <svg role="img" aria-label={'Timeline samples, invalid ' + (samples.length - values.length)}
      viewBox="0 0 210 48" className="mt-1 h-16 w-full rounded bg-slate-950">
      {samples.map((v, i) => <circle key={i} cx={5 + i * 10} cy={v === null ? 44 : 40 - (v - min) / (range || 1) * 34}
        r={2.5} fill={v === null ? '#ff454d' : '#84c1ff'}><title>{duration * i / 20} ms · {v ?? 'Invalid'}</title></circle>)}
    </svg>}
  </div>
}
