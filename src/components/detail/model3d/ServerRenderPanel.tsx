'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IndirectLightingFields } from './IndirectLightingFields'
import { defaultDiffuseGI, type DiffuseGI } from '@/lib/model3d/renderSettings/giPreferences'
import { ToonLightingSettings } from './ToonLightingSettings'
import { activeToonGI, type ModelRenderSettings, type ToonGISettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { maxFrames, type Prepare } from '@/lib/model3d/render/server/capture'
import type { Format, Settings } from '@/lib/model3d/render/server/client'
import { useServerRender } from './useServerRender'
import { ModelNumber } from './ModelNumber'
import styles from './ModelRenderWorkspace.module.css'

type Props = {
  settings: ModelRenderSettings; prepare?: Prepare; project: string; timeMs: number; durationMs: number
  disabled?: boolean; blocker: string; children: ReactNode; request?: { consume(): void }
}

/** CPU-only destination shared by the browser and Electron inspector. Range
 * and format are job preferences and never overwrite the local renderer. */
export function ServerRenderPanel({settings,prepare,project,timeMs,durationMs,disabled,blocker,children,request}: Props) {
  const render = useServerRender()
  const [format,setFormat] = useState<Format>('png')
  const [quality,setQuality] = useState<Settings['videoQuality']>('balanced')
  const [fps,setFps] = useState(30)
  const [start,setStart] = useState(0)
  const [count,setCount] = useState<number>()
  const {width,height,shader,antiAliasing,samples} = settings
  // Start from the scene preference. Remote overrides belong only to this panel.
  const [override,setOverride] = useState<ToonGISettings>()
  const [diffuseOverride,setDiffuse] = useState<DiffuseGI | null>()
  const diffuse = diffuseOverride === undefined ? settings.gi : diffuseOverride
  const lighting = override ?? settings.toonGI
  const gi = diffuse ? undefined : activeToonGI({ ...settings, device:'cpu', toonGI:lighting }, 'cpu-embree')
  const still = format === 'png'
  const startMs = still ? timeMs : start
  const limit = maxFrames(width,height)
  const available = durationMs ? Math.max(1,Math.ceil((durationMs - start) * fps / 1000)) : limit
  const frames = still ? 1 : count ?? (durationMs ? available : Math.min(fps,limit))
  const reason = blocker || (gi?.quality === 'reference' ? 'Choose a server GI preset or turn GI off.' :
    !prepare ? 'Scene capture is unavailable.' :
    format === 'mp4' && (width%2 || height%2) ? 'MP4 requires even width and height.' :
    frames > limit ? 'At this resolution the server accepts up to ' + limit + ' frames.' :
    frames > available || (!still && durationMs > 0 && start >= durationMs) ? 'Select a range within the animation.' : '')
  const { output, preview, progress } = render
  const pct = Math.max(0,Math.min(100,Math.round((progress?.fraction ?? 0)*100)))
  const submit = () => {
    if (!prepare || reason || disabled || gi?.quality === 'reference') return
    void render.run({prepare,startMs,settings:{project:project.trim().slice(0,160) || 'Chorono', width,height,shader,
      ...(diffuse && {gi:shader === 'pbr' ? {...diffuse,toonCap:.15} : diffuse}),
      ...(gi && {toonGI:{quality:gi.quality,strength:gi.strength}}),
      samples,antiAliasing,frames,fps,format,...(format === 'mp4' && {videoQuality:quality})}})
  }
  const scroll = useRef<HTMLDivElement>(null)
  const handled = useRef<Props['request']>()
  useEffect(() => {
    if (render.active && scroll.current) scroll.current.scrollTop = 0
  }, [render.active])
  useEffect(() => {
    if (!render.checking && request && request !== handled.current) {
      handled.current = request
      request.consume()
      if (render.connected && !render.active) submit()
    }
  })
  return <>
    <div ref={scroll} className={styles.scroll}>
      {(preview || output) && <div className={styles.fields}>
        {preview && <figure><img className={styles.remoteFrame} src={preview.url} alt={'Rendered frame ' + (preview.index+1)} />
          <figcaption>Frame {preview.index+1}</figcaption></figure>}
        {output?.url && output.name.endsWith('.png') && <img className={styles.remoteFrame} alt="Rendered frame" src={output.url} />}
        {output?.url && output.name.endsWith('.mp4') && <video controls className={styles.remoteFrame} src={output.url} />}
        {output && (output.url && !render.desktop ? <a className={styles.button} download={output.name} href={output.url}>Download {output.name}</a>
          : <button type="button" className={styles.button} onClick={render.reveal}>Show {output.name} in folder</button>)}
      </div>}
      <fieldset disabled={disabled || render.active} className={styles.remoteFields}>
        <section className={styles.group}>
          <h3 className={styles.groupTitle}>CPU · Embree</h3>
          {render.name && <p className={styles.hint}>Signed in as {render.name}</p>}
          <div className={styles.fields}>
            <label className={styles.field}>Server output
              <select value={format} onChange={e => setFormat(e.target.value as Format)}>
                <option value="png">Current frame · PNG</option><option value="sequence">Animation · PNG sequence</option>
                <option value="mp4">Animation · MP4</option>
              </select>
            </label>
            {!still && <>
              {durationMs > 0 && <ModelNumber label="First frame time (ms)" min={0} max={durationMs} value={start} step={1}
                onChange={n => { setStart(n); setCount(undefined) }} resetValue={0} />}
              <ModelNumber label="Frames per second" min={1} max={120} step={1} integer value={fps}
                onChange={n => { setFps(n); setCount(undefined) }} resetValue={30} />
              <ModelNumber label="Frame count" min={1} max={Math.min(available,limit)} value={frames} step={1} integer
                onChange={setCount} resetValue={Math.min(available,limit)} />
            </>}
            {format === 'mp4' && <label className={styles.field}>Video quality
              <select value={quality} onChange={e => setQuality(e.target.value as Settings['videoQuality'])}>
                <option value="compact">Compact</option><option value="balanced">Balanced</option><option value="high">High</option>
              </select></label>}
            {!still && <p className={styles.hint}>Use fixed geometry, materials, lights and camera for server animation.</p>}
            <p className={styles.hint}>{format === 'sequence' ? 'PNG frames download as they finish. A ZIP follows.' :
              format === 'mp4' ? 'The MP4 downloads after encoding.' : 'The PNG downloads automatically.'} Outputs expire after 24 hours.</p>
          </div>
        </section>
        {children}
        {diffuse ? <IndirectLightingFields settings={{...settings,device:'cpu',gi:diffuse}} integrated server
          onChange={next=>{
            setDiffuse(next.gi ?? null)
            if (!next.gi) setOverride(next.toonGI ?? {enabled:false,quality:'balanced',strength:1})
          }}/> : <>
          {shader === 'toon' && <ToonLightingSettings server device="cpu" value={lighting} onChange={setOverride} />}
          <button type="button" className={styles.button} onClick={()=>setDiffuse(settings.gi ?? {...defaultDiffuseGI})}>Use Diffuse GI</button>
        </>}
      </fieldset>
      {render.connected && <details className={styles.group}>
        <summary>Recent server jobs <small>{render.jobs.length}</small></summary>
        <div className={styles.fields}>
          <button type="button" className={styles.button} onClick={render.refresh}>Refresh</button>
          {render.jobs.map(job => <button key={job.jobId} type="button" disabled={render.active} className={styles.button}
            onClick={() => void render.run({job})}>{job.state === 'completed' ? 'Download' : 'Follow'} · {job.settings.project} · {job.settings.format.toUpperCase()} · {new Date(job.createdAt).toLocaleString()}</button>)}
        </div>
      </details>}
    </div>
    <footer className={styles.footer}>
      {render.error ? <p className={styles.warning} role="alert">{render.error}</p>
        : <p className={styles.hint} role="status">{render.status || reason || 'Uploads the captured scene to Chorono.'}
          {progress && ' · ' + progress.frames + '/' + progress.total + ' · ' + pct + '%'}</p>}
      {progress && <progress aria-label="Server render progress" className={styles.remoteProgress} max={100} value={pct} />}
      {render.active ? <button type="button" className={styles.button} onClick={render.stop}>Cancel</button>
        : render.connected ? <button type="button" className={styles.primary} disabled={disabled || !!reason} onClick={submit}>Start server render</button>
        : <button type="button" className={styles.primary} disabled={render.checking || render.connecting} onClick={render.connect}>
          {render.checking ? 'Checking account…' : render.connecting ? 'Signing in…' : 'Sign in to Chorono'}</button>}
    </footer>
  </>
}
