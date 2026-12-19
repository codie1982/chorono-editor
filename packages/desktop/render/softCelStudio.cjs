/** Apply the opt-in soft cel lighting rig to a private job snapshot.
 * The authored model and scene are never modified. Texture coordinates,
 * embedded maps, cutout coverage, point lights and the key direction remain
 * intact. Values follow the low-contrast cel reference for the film.
 * This look deliberately replaces material bands and face overrides. */
function softCelStudio(scene,slots) {
  const key=scene.lights.find(l=>l.kind==='directional' && l.role==='key')
  const targets=scene.materials.filter(m=>slots.has(m.id) && m.family==='celToon')
  if(!key || !targets.length) throw Error('Soft cel studio requires a directional key and a Cel Toon material.')
  scene.ambientColor=[.826,.789,.9]
  Object.assign(key,{castShadow:false,color:[1,.94,.85],intensity:.31})
  for(const m of targets) {
    if(m.toonControls && m.toonControls.view!=='composite')
      throw Error('Select Composite material view before using Soft cel studio.')
    m.baseColor=[1,.985,.99]
    m.shadeColor=[1,.99,1]
    m.ramp={stops:[{position:0,value:[0,0,0]},{position:.37,value:[1,1,1]},{position:1,value:[1,1,1]}]}
    m.rampSoftness=0
    m.specularStrength=0
    m.rimStrength=0
    m.outline={...m.outline,color:[.157,.079,.154]}
    m.regionMap=null
    m.toonControls={version:1,keyGain:1,fillGain:m.toonControls?.fillGain??1,
      castShadow:m.toonControls?.castShadow??true,receiveShadow:m.toonControls?.receiveShadow??true,
      view:'composite',region:null,edges:{version:1,silhouette:true,depth:true,normal:true,depthPercent:3,normalDegrees:65}}
  }
}
module.exports={softCelStudio}
