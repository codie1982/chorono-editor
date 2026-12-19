import { mixBytes } from '../../../../packages/desktop/render/audioPayload.cjs'
export { validateMix } from '../../../../packages/desktop/render/audioPayload.cjs'
import { videoProfile } from '../../../../packages/desktop/render/videoProfiles.cjs'

export interface VideoDelivery {
  format:'mp4'|'mov'|'webm'
  codec?:'h264'|'hevc'|'vp9'
  quality?:'high'|'balanced'|'compact'
  bitrateKbps?:number
  sampleRate?:44100|48000
  durationMs:number
}
export interface ProfileSupport {format:string;codec:string;audio:boolean}

/** Validate the v1 body layout before allocating either artifact. The complete
 * body is a bounded PNG ZIP followed by an optional stereo 16-bit PCM WAV.
 * No filenames, renderer paths or encoder arguments are accepted. */
export function deliveryHeader(header:string,bytes:number) {
  if(header.length>512)throw new Error('Invalid video settings.')
  const value=JSON.parse(header)
  if(!value||value.version!==1||Object.keys(value).some(key=>!['version','format','codec','quality','bitrateKbps','durationMs','sampleRate'].includes(key)))
    throw new Error('Unsupported video delivery.')
  const {format,sampleRate,durationMs}=value as VideoDelivery
  const profile=videoProfile(format,value)
  const wavBytes=mixBytes(durationMs,sampleRate,format)
  if(bytes-wavBytes<64)throw new Error('Incomplete video upload.')
  return {profile,durationMs,sampleRate,wavBytes}
}
