/** Shared allowlist for renderer, server and native host. No command or
 * filesystem parameters cross this contract. Quality numbers are CRF. */
const profiles=[
  {format:'mp4',codec:'h264',encoder:'libx264',audio:'aac',mime:'video/mp4'},
  {format:'mp4',codec:'hevc',encoder:'libx265',audio:'aac',mime:'video/mp4'},
  {format:'mov',codec:'h264',encoder:'libx264',audio:'aac',mime:'video/quicktime'},
  {format:'mov',codec:'hevc',encoder:'libx265',audio:'aac',mime:'video/quicktime'},
  {format:'webm',codec:'vp9',encoder:'libvpx-vp9',audio:'libopus',mime:'video/webm'},
]
const qualityLevels={compact:28,balanced:22,high:17}

/** Normalize legacy profiles and reject unknown options at each native boundary.
 * @param {string} format
 * @param {{codec?:string,quality?:string,bitrateKbps?:number}} [options] */
function videoProfile(format,options={}) {
  const {codec=format==='webm'?'vp9':'h264',quality='balanced',bitrateKbps}=options
  const row=profiles.find(p=>p.format===format&&p.codec===codec)
  if(!row || typeof quality!=='string' || !Object.hasOwn(qualityLevels,quality))
    throw new Error('Unsupported video format, codec or quality.')
  if(bitrateKbps!==undefined && (!Number.isInteger(bitrateKbps)||bitrateKbps<100||bitrateKbps>100000))
    throw new Error('Use a video bitrate between 100 and 100,000 kbps.')
  return {...row,quality,bitrateKbps}
}
module.exports={profiles,qualityLevels,videoProfile}
