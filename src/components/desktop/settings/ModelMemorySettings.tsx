'use client'

import { useEffect, useState } from 'react'
import { limitsFor, modelLimits, type MemoryMode } from '@/lib/resources/modelLimits'
import { SettingsRow } from './SettingsRow'

export function ModelMemorySettings() {
  const [mode, setMode] = useState<MemoryMode>()
  const [pressure, setPressure] = useState<import('@/lib/resources/budget/pressure').MemoryPressure>()
  useEffect(() => window.choronoModelMemory?.onPressure?.(setPressure), [])
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => { setMode(window.choronoModelMemory?.preference()) }, [])
  if (!mode || !window.choronoModelMemory) return null
  const desktop = window.choronoModelMemory
  const preview = limitsFor(desktop.gib, mode)
  const save = async (value: MemoryMode) => {
    setSaving(true)
    setFailed(false)
    try {
      if (await desktop.save(value)) setMode(value)
      else setFailed(true)
    } catch { setFailed(true) }
    finally { setSaving(false) }
  }
  return <>
    <h4>3D models</h4>
    <SettingsRow id="desktop-model-memory" label="Memory profile"
      hint={`${desktop.gib} GiB RAM detected. Automatic uses the highest supported profile. Lower the profile if memory is tight.`}>
      <select id="desktop-model-memory" aria-describedby="desktop-model-memory-hint" value={mode}
        disabled={saving} onChange={event => void save(event.target.value as MemoryMode)}>
        <option value="auto">Automatic</option>
        <option value="standard">Standard</option>
        {desktop.gib >= 6 && <option value="medium">Medium</option>}
        {desktop.gib >= 8 && <option value="studio">Studio</option>}
      </select>
    </SettingsRow>
    <div aria-live="polite">
      <p>{preview.input / 1024 ** 2} MiB per file · {preview.instances} instances per layer · {preview.shared / 1024 ** 2} MiB shared ceiling</p>
      {pressure && <p>Memory pressure · {pressure}. {pressure === 'critical'
        ? 'Idle resources released. Rendering waits up to one minute between frames. Close unused applications.'
        : pressure === 'elevated' ? 'Reduced cache budget. Active work stays in memory.' : 'Full budget available.'}</p>}
      {preview.tier !== modelLimits.tier && <p>Save your work and restart Chorono Editor to apply these limits.</p>}
      {failed && <p role="alert">Could not save the memory profile. Try again.</p>}
    </div>
  </>
}
