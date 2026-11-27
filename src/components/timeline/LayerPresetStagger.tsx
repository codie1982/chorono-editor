'use client'
import { useState } from 'react'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import { ANIMATION_PRESETS } from '@/lib/timeline/presets'

/** Apply the selected preset with a user-entered millisecond offset per layer. */
export function LayerPresetStagger({ count, onApply }: { count: number; onApply: (presetId: string, stepMs: number) => void }) {
  const [stepMs, setStepMs] = useState(80)
  return (
    <div className="border-t border-gray-700 p-2 space-y-1.5 bg-gray-900/70">
      <div className="text-[10px] text-gray-500 uppercase tracking-wider">
        Stagger ({count} layers)
      </div>
      <div className="flex items-center gap-1.5">
        <CalculationNumberInput aria-label="step Ms" value={stepMs} min={0} step={10}
          onChange={(e) => setStepMs(Number(e.target.value))}
          className="w-14 bg-gray-800 border border-gray-600 rounded px-1.5 py-0.5 text-[11px] text-gray-200
                     [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" onCalculate={calculated => setStepMs(calculated)} />
        <span className="text-[10px] text-gray-500">ms / layer</span>
      </div>
      <select
        defaultValue=""
        onChange={(e) => { if (e.target.value) { onApply(e.target.value, stepMs); e.target.value = '' } }}
        className="w-full text-[11px] bg-gray-800 border border-gray-600 rounded px-1.5 py-1 text-purple-300
                   focus:outline-none focus:border-purple-500"
      >
        <option value="" disabled>✨ Apply preset (staggered)…</option>
        {ANIMATION_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  )
}
