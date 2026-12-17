/** Generate six seconds of mono PCM at 48 kHz. Peak before 2 s exceeds
 * the tested window. The final second is silent. No media encoder is used. */
export function waveform() {
  const rate = 48000, frames = rate*6
  const data = Buffer.alloc(44+frames*2)
  data.write('RIFF'); data.writeUInt32LE(data.length-8,4); data.write('WAVEfmt ',8)
  data.writeUInt32LE(16,16); data.writeUInt16LE(1,20); data.writeUInt16LE(1,22)
  data.writeUInt32LE(rate,24); data.writeUInt32LE(rate*2,28); data.writeUInt16LE(2,32)
  data.writeUInt16LE(16,34); data.write('data',36); data.writeUInt32LE(frames*2,40)
  for (let i=0;i<5*rate;i++) data.writeInt16LE(Math.round((i<rate*2?24576:8192)*Math.sin(2*Math.PI*i/100)),44+i*2)
  return data.toString('base64')
}
