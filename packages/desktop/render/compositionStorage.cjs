const { lstat } = require('node:fs/promises')
const { join } = require('node:path')
const { deliveredPasses, isDataPass } = require('./passes.cjs')
const { suffix } = require('./dataPlanes.cjs')

/** A composition references local job IDs and frame indices only. Validate the
 * stored data before it reaches a timeline or crosses the project boundary. */
function validateComposition(value) {
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max
  const text = (s, limit) => typeof s === 'string' && s.length > 0 && s.length <= limit
  if (!value || value.version !== 1 || !integer(value.fps, 1, 120) || !Array.isArray(value.layers) || value.layers.length > 16)
    throw new Error('Invalid render composition.')
  const ids = new Set()
  for (const layer of value.layers) {
    if (!layer || !text(layer.id, 100) || ids.has(layer.id) || !text(layer.name, 100) ||
      typeof layer.visible !== 'boolean' || !Array.isArray(layer.clips) || layer.clips.length > 128) throw new Error('Invalid composition layer.')
    ids.add(layer.id)
    for (const clip of layer.clips) {
      if (!clip || !text(clip.id, 100) || ids.has(clip.id) ||
        typeof clip.jobId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(clip.jobId) ||
        !integer(clip.start, 0, 1799) || !integer(clip.inFrame, 0, 1799) || !integer(clip.outFrame, clip.inFrame + 1, 1800) ||
        (clip.pass !== undefined && !['beauty', 'alpha', 'mask', 'visibleMask','dof','clean','outline'].includes(clip.pass)) ||
        (clip.opacity !== undefined && (!Number.isFinite(clip.opacity) || clip.opacity < 0 || clip.opacity > 1)) ||
        (clip.blend !== undefined && !['source-over', 'screen', 'multiply'].includes(clip.blend)) ||
        (clip.maskClipId !== undefined && !text(clip.maskClipId, 100)) ||
        (clip.invertMask !== undefined && typeof clip.invertMask !== 'boolean') ||
        !integer(clip.hold, 1, 1800)) throw new Error('Invalid composition clip.')
      if (clip.ink !== undefined) {
        if (clip.pass && clip.pass !== 'beauty') throw Error('Ink adjustments require Beauty.')
        require('./passes.cjs').inkSettings(clip.ink)
      }
      if (clip.focus !== undefined) {
        if (clip.pass && clip.pass !== 'beauty') throw Error('Focus requires Beauty and Depth.')
        require('./passes.cjs').focusSettings(clip.focus)
      }
      ids.add(clip.id)
    }
  }
  const clips = new Map(value.layers.flatMap(layer => layer.clips.map(clip => [clip.id, clip])))
  for (const clip of clips.values()) {
    if (!clip.maskClipId) continue
    const mask = clips.get(clip.maskClipId)
    if (!mask || !['alpha', 'mask', 'visibleMask'].includes(mask.pass) || (mask.jobId === clip.jobId && mask.pass !== 'visibleMask') || clip.pass && !['beauty','dof','clean','outline'].includes(clip.pass))
      throw new Error('Invalid render mask.')
  }
  return { version: 1, fps: value.fps, layers: value.layers.map(({ id, name, visible, clips }) =>
    ({ id, name, visible, clips: clips.map(({ id, jobId, start, inFrame, outFrame, hold, pass, opacity, blend, maskClipId, invertMask, focus, ink }) =>
      ({ id, jobId, start, inFrame, outFrame, hold, pass, opacity, blend, maskClipId, invertMask, focus, ink })) })) }
}

/** Check the ranges of changed tracks and any masks they reference before
 * publishing. Use only queue-generated filenames. Do not decode or hash all
 * pixels during timeline gestures. The read and delivery paths verify hashes. */
async function verifyCompositionInputs(jobs,root,next,previous) {
  const clips=new Map(next.layers.flatMap(layer=>layer.clips.map(clip=>[clip.id,clip])))
  const old=new Map(previous?.layers.map((layer,index)=>[layer.id,{layer,index}]))
  const changed=new Set()
  next.layers.forEach((layer,index)=>{
    const before=old.get(layer.id)
    if (index===before?.index && JSON.stringify(before.layer)===JSON.stringify(layer)) return
    for (const clip of layer.clips) {
      changed.add(clip)
      if (clip.maskClipId) changed.add(clips.get(clip.maskClipId))
    }
  })
  const sources=new Map(),checked=new Set()
  for (const clip of changed) {
    if (!sources.has(clip.jobId)) {
      const job=await jobs.completed(root,clip.jobId)
      sources.set(clip.jobId,{job,passes:deliveredPasses(job.state)})
    }
    const {job,passes}=sources.get(clip.jobId)
    const pass=clip.pass??'beauty'
    if (clip.focus && !passes.includes('depth')) throw Error('Focus requires retained Depth.')
    if (!passes.includes(pass)) throw Error('This channel was not rendered.')
    if (clip.outFrame>job.state.frameCount) throw Error('Invalid source frame range.')
    if (clip.ink && (!passes.includes('clean') || !passes.includes('outline')))
      throw Error('Render Clean and Outline first.')
    const channels=clip.focus || clip.ink ? ['raw'] : [isDataPass(pass)?pass:'png']
    if (clip.ink) channels.push('clean','outline')
    if (clip.focus) channels.push('depth')
    for (let index=clip.inFrame;index<clip.outFrame;index++) {
      const frame=job.state.frames[index]
      for (const channel of channels) {
        const key=clip.jobId+'/'+channel+'/'+index
        if (checked.has(key)) continue
        const plane=isDataPass(channel)
        const record=plane?frame?.planes?.[channel]:frame?.[channel]
        if (!record) throw Error('Missing rendered frame.')
        const extension=plane?suffix(channel):channel==='raw'?'rgba32f':'png'
        const info=await lstat(join(job.directory,jobs.vendor.frameName(index,extension)))
        if (!info.isFile() || info.size!==record.byteLength) throw Error('Invalid rendered frame.')
        checked.add(key)
      }
    }
  }
}
module.exports={validateComposition,verifyCompositionInputs}
