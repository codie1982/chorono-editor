'use client'
import { useEffect,useState } from 'react'
import { desktopRender,type VideoCapability,type VideoOptions } from '@/components/desktop/desktopRender'
import ScrubInput from '@/components/inputs/ScrubInput'

export type Container='mp4'|'mov'|'webm'

/** Retain authored compression controls while switching source or output type.
 * A missing encoder blocks only video. Never silently change a chosen codec. */
export function useVideoFields(format:string,provided?:VideoCapability[]) {
  const [local,setLocal]=useState<VideoCapability[]>()
  const [codec,selectCodec]=useState<'h264'|'hevc'>('h264')
  const [quality,selectQuality]=useState<NonNullable<VideoOptions['quality']>|'bitrate'>('balanced')
  const [bitrate,setBitrate]=useState(8000)
  useEffect(()=>{
    if(provided)return
    const host=desktopRender()
    if(!host?.videoProfiles)return
    let active=true
    host.videoProfiles().then(rows=>{if(active)setLocal(rows)},()=>{if(active)setLocal([])})
    return ()=>{active=false}
  },[provided])
  const capabilities=provided??local
  const options:VideoOptions={codec:format==='webm'?'vp9':codec,
    ...quality==='bitrate'?{bitrateKbps:bitrate}:{quality}}
  const profile=capabilities?.find(p=>p.format===format&&p.codec===options.codec)
  const error=!capabilities?'Checking video support…':!profile?'This format and codec are unavailable. Choose another pair or Image Sequence.':''
  return {options,profile,capabilities,error,selectCodec,quality,selectQuality,bitrate,setBitrate}
}

const field='grid min-w-0 gap-1 text-xs text-slate-200'
const input='w-full min-h-8 min-w-0 rounded border border-slate-600 bg-slate-900 px-2 focus-visible:outline-sky-300'

/** Only a fixed, validated profile crosses the desktop bridge. */
export function VideoFields({format,change,video,disabled}:{
  format:string; change(format:Container):void; video:ReturnType<typeof useVideoFields>; disabled?:boolean
}) {
  const {options,capabilities,selectCodec,quality,selectQuality,bitrate,setBitrate}=video
  return <fieldset className="grid min-w-0 gap-2" disabled={disabled}>
    <label className={field}>Delivery format
      <select className={input} value={format} onChange={e=>change(e.target.value as Container)}>
        {(['mp4','mov','webm'] as const).map(value=><option key={value} value={value}
          disabled={!capabilities?.some(p=>p.format===value)}>{value==='webm'?'WebM':value.toUpperCase()}</option>)}
      </select>
    </label>
    <label className={field}>Video codec
      <select className={input} value={options.codec} onChange={e=>selectCodec(e.target.value as 'h264'|'hevc')}>
        {format==='webm'?<option value="vp9">VP9</option>:['h264','hevc'].map(value=><option key={value} value={value}
          disabled={!capabilities?.some(p=>p.format===format&&p.codec===value)}>{value==='hevc'?'H.265 (HEVC)':'H.264 (AVC)'}</option>)}
      </select>
    </label>
    <label className={field}>Video quality
      <select className={input} value={quality} onChange={e=>selectQuality(e.target.value as typeof quality)}>
        <option value="high">High</option><option value="balanced">Balanced</option>
        <option value="compact">Smaller file</option><option value="bitrate">Target bitrate</option>
      </select>
    </label>
    {quality==='bitrate' && <div className={field}>Bitrate (kbps)
      <ScrubInput fieldLabel="Bitrate (kbps)" integer min={100} max={100000} step={100} resetValue={8000} value={bitrate} onChange={setBitrate} />
    </div>}
    <small className="text-xs text-slate-300">Transparent areas use a black background.</small>
    {video.error && <span className="text-xs text-amber-200" role="status">{video.error}</span>}
  </fieldset>
}
