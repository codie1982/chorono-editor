import { audibleAudioLayers } from '../../audio/audioEvaluation'
import { resolveAudioClipWindow } from '../../audio/audioClip'
import { renderAudioMixInScope } from '../../audio/audioRender'
import type { ChronoScene } from '../../types'
import type { OutputScope } from '../resources'

/** Summarize the selected authored timelines and half-open work area. Audio
 * in a video element must be replaced by an audio layer and the video muted
 * before delivery. Never count its soundtrack twice or claim it was mixed. */
export function videoMixStatus(scene:ChronoScene,start:number,end:number,file=false) {
  const active=audibleAudioLayers(scene).filter(layer=>{
    const asset=scene.assets.find(item=>item.id===layer.audio!.assetId)
    const window=resolveAudioClipWindow(layer,asset?.durationMs,scene.composition.durationMs)
    return window.startMs<end&&window.endMs>start
  })
  const missing=active.filter(l=>!scene.assets.some(a=>a.id===l.audio!.assetId&&a.type==='audio'&&a.url))
  const muted=active.filter(l=>l.audio?.muted)
  const video=scene.layers.find(l=>l.video&&!l.hidden&&!l.video.muted&&(l.video.volume??1)>0&&
    (l.startMs??0)<end&&(l.endMs??scene.composition.durationMs)>start)
  const error=video?'Mute the video soundtrack and use a separate audio layer.':
    missing.length?'Missing audio: '+missing.map(l=>l.name).join(', '):
    scene.composition.audioMuted||active.length===muted.length?'No unmuted audio in this range.':
    !file&&end-start>120000?'Use at most 120 seconds of audio.':''
  return {active:active.length,muted:muted.length,error}
}

/** Use the same offline graph and resource lease as WAV export. A silent
 * mix is a recoverable authoring error when audio was explicitly requested. */
export async function mixForVideo(scene:ChronoScene,startMs:number,durationMs:number,sampleRate:44100|48000,
  scope:OutputScope,signal?:AbortSignal) {
  const {error}=videoMixStatus(scene,startMs,startMs+durationMs)
  if(error)throw new Error(error)
  const mix=await renderAudioMixInScope(scene,{startMs,durationMs,sampleRate},scope,signal)
  if(!mix.clips.length||!mix.stats.peak)throw new Error('The selected audio mix is silent. Adjust the mix or choose video only.')
  return mix
}
