/* Shared by the desktop bridge and the integrated HTTP route. */
/** Exact stereo PCM byte count including the canonical WAV header.
 * @param {number} durationMs
 * @param {number|undefined} sampleRate
 * @param {string} format */
function mixBytes(durationMs, sampleRate, format) {
  if (!Number.isFinite(durationMs) || durationMs <= 0 ||
    (sampleRate !== undefined && (![44100, 48000].includes(sampleRate) || durationMs > 120000)))
    throw new Error('Invalid audio duration or sample rate.')
  if (sampleRate && format === 'webm' && sampleRate !== 48000) throw new Error('WebM audio requires 48 kHz.')
  return sampleRate ? 44 + 4 * Math.ceil(durationMs * sampleRate / 1000) : 0
}

/** Only accept the exact canonical PCM header produced by the audio mixer.
 * Reject zero samples, trailing bytes and mismatched channel/sample counts.
 * @param {Uint8Array} buffer
 * @param {number} rate */
function validateMix(buffer,rate,allowSilence=false) {
  const view=new DataView(buffer.buffer,buffer.byteOffset,buffer.byteLength)
  const get=(i)=>view.getUint32(i,true)
  if(buffer.byteLength<48||view.getUint32(0)!==0x52494646||get(4)!==buffer.byteLength-8||
    view.getUint32(8)!==0x57415645||view.getUint32(12)!==0x666d7420||get(16)!==16||
    get(20)!==0x20001||get(24)!==rate||get(28)!==4*rate||get(32)!==0x100004||
    view.getUint32(36)!==0x64617461||get(40)!==buffer.byteLength-44||(!allowSilence&&!buffer.subarray(44).some(b=>b!==0)))
    throw new Error('Missing, silent or invalid stereo mix.')
}

module.exports = {mixBytes, validateMix}
