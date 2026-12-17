'use client'

import { useEffect, useState } from 'react'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { readViewportGraphics, saveViewportGraphics } from '@/components/detail/model3d/modelViewportGraphics'
import { DEFAULT_VIEWPORT_GRAPHICS, type ModelViewportGraphics } from '@/lib/model3d/inspection/types'
import { gpuCapabilities, type GPUCapabilityReport } from '@/lib/render/gpu/GPUCapabilities'
import { SettingsRow } from './SettingsRow'

/** Keep labels indexed by Settings search while deferring the local hardware
 * probe until this page opens. Never persist the renderer report or change
 * an active context. All changes belong to the local WebGL2 viewport. */
export function GraphicsSettings({ active }: { active: boolean }) {
  const [report, setReport] = useState<GPUCapabilityReport | null>()
  const [graphics, setGraphics] = useState(DEFAULT_VIEWPORT_GRAPHICS)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!active) return
    setGraphics(readViewportGraphics())
    setFailed(false)
    try { setReport(gpuCapabilities.getReport()) }
    catch { setReport(null) }
  }, [active])

  function update(patch: Partial<ModelViewportGraphics>) {
    const next = { ...graphics, ...patch }
    const saved = saveViewportGraphics(next)
    setFailed(!saved)
    if (saved) setGraphics(next)
  }

  const available = report?.tier === 'webgl2'
  const device = report && report.tier !== 'none' ? report : undefined
  const support = (value?: boolean) => value === undefined ? 'Unavailable' : value ? 'Supported' : 'Unsupported'
  return <>
    <h4>3D viewport</h4>
    <p className="desktop-preferences-path">Changes apply when a new WebGL2 context opens. Restart Chorono to refresh open viewports. WebGPU and final renders keep their own settings.</p>
    {report !== undefined && !available && <p role="status">
      {report === null ? 'Could not check this device’s graphics capabilities.' : 'This device does not currently provide WebGL2.'} The 3D viewport requires WebGL2.
    </p>}
    <SettingsRow id="settings-gpu-power" label="GPU preference"
      hint="Request a GPU for the viewport. Your system makes the final choice."
      onReset={graphics.powerPreference === DEFAULT_VIEWPORT_GRAPHICS.powerPreference ? undefined :
        () => update({ powerPreference: DEFAULT_VIEWPORT_GRAPHICS.powerPreference })}>
      <SelectControl id="settings-gpu-power" aria-describedby="settings-gpu-power-hint"
        value={graphics.powerPreference} disabled={!available}
        onChange={event => update({ powerPreference: event.currentTarget.value as WebGLPowerPreference })}>
        <option value="default">System default</option>
        <option value="high-performance">High performance</option>
        <option value="low-power">Low power</option>
      </SelectControl>
    </SettingsRow>
    <SettingsRow id="settings-gpu-antialias" label="Anti-aliasing"
      hint="Smooth edges with multisampling where supported. Turn it off to reduce GPU load."
      onReset={graphics.antialias === DEFAULT_VIEWPORT_GRAPHICS.antialias ? undefined :
        () => update({ antialias: DEFAULT_VIEWPORT_GRAPHICS.antialias })}>
      <CheckboxControl id="settings-gpu-antialias" role="switch" aria-describedby="settings-gpu-antialias-hint"
        checked={graphics.antialias} disabled={!available} onChange={event => update({ antialias: event.currentTarget.checked })} />
    </SettingsRow>
    {failed && <p role="alert">Could not save graphics preferences on this device. Your previous settings are still in effect.</p>}
    <h4>Device capabilities</h4>
    <dl className="desktop-preferences-paths">
      <div><dt>WebGL renderer</dt>
        <dd>{report === undefined ? 'Checking…' : device ? device.renderer || 'Hidden by the system' : 'Unavailable'}</dd>
      </div>
    </dl>
    <dl className="desktop-preferences-shortcuts">
      <div><dt>WebGL version</dt><dd>{device ? device.tier === 'webgl2' ? 'WebGL 2' : 'WebGL 1' : 'Unavailable'}</dd></div>
      <div><dt>Maximum texture side</dt><dd>{device?.maxTextureSize ? device.maxTextureSize + ' px' : 'Unavailable'}</dd></div>
      <div><dt>Maximum point size</dt><dd>{device?.maxPointSize ? device.maxPointSize + ' px' : 'Unavailable'}</dd></div>
      <div><dt>Hardware instancing</dt><dd>{support(device?.supportsInstancing)}</dd></div>
      <div><dt>Vertex array objects</dt><dd>{support(device?.supportsVertexArrayObject)}</dd></div>
      <div><dt>Shader derivatives</dt><dd>{support(device?.supportsStandardDerivatives)}</dd></div>
    </dl>
  </>
}
