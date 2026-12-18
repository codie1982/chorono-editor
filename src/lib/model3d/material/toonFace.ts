/** Portable binary UV0 masks in top-left row order. Four pixels per hex digit.
 * Computed signed distances and device resources stay outside editable scenes. */
export interface ToonFace {
  version:1
  encoding:'directional-sdf-texel'
  headId:string
  keyId:string
  right:[number,number,number]
  forward:[number,number,number]
  amount:number
  rangeTexels:number
  softnessTexels:number
  size:number
  faceMask:string
  protectMask:string
  directions:{degrees:number;mask:string}[]
}

/** Quantize one explicitly selected binary mask. White means included or lit. */
export function packFaceMask(size:number,bit:(x:number,y:number)=>boolean){
  let mask=''
  for(let y=0;y<size;y++)for(let x=0;x<size;x+=4){
    let value=0
    for(let i=0;i<4;i++)value=2*value+Number(bit(x+i,y))
    mask+=value.toString(16)
  }
  return mask
}

/** Authoring template for a single front UV island, with independent side masks. */
export function newToonFace(size=128):ToonFace{
  const blank='0'.repeat(size*size/4),full='f'.repeat(size*size/4)
  return {version:1,encoding:'directional-sdf-texel',headId:'@surface',keyId:'@key',
    right:[1,0,0],forward:[0,0,1],amount:1,rangeTexels:16,softnessTexels:1,size,
    faceMask:full,protectMask:blank,directions:[
      {degrees:-180,mask:blank},{degrees:-90,mask:packFaceMask(size,x=>x<size/2)},
      {degrees:0,mask:full},{degrees:90,mask:packFaceMask(size,x=>x>=size/2)}]}
}

/** Split the largest angular gap on the closed light orbit. Copy the preceding
 * mask so the new direction can be edited independently. Preserve all authored
 * angles and masks and return the new selection, never mutate the input. */
export function addFaceDirection(rows:ToonFace['directions']){
  if(rows.length<3||rows.length>=32)throw Error('Use 3–32 face directions.')
  let gap=0,index=0
  rows.forEach(({degrees},i)=>{
    const arc=(rows[i+1]?.degrees??rows[0].degrees+360)-degrees
    if(arc>gap){gap=arc;index=i}
  })
  const mid=rows[index].degrees+gap/2
  const added={degrees:mid>=180?mid-360:mid,mask:rows[index].mask}
  const directions=[...rows,added].sort((a,b)=>a.degrees-b.degrees)
  return {directions,index:directions.indexOf(added)}
}

/** Shared semantic validation before saving or generating GLB extras. */
export function validToonFace(f:ToonFace):boolean {
  const id=(v:string)=>typeof v==='string' && v.length>0 && v.length<=128 && !/[\x00-\x1f]/.test(v)
  const axis=(a:number[])=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)&&Math.abs(Math.hypot(...a)-1)<=1e-4
  const mask=(v:string)=>typeof v==='string'&&v.length===f.size*f.size/4&&/^[a-f0-9]+$/.test(v)
  if(!f||Object.keys(f).length!==13||f.version!==1||f.encoding!=='directional-sdf-texel'||!id(f.headId)||!id(f.keyId)||
    !axis(f.right)||!axis(f.forward)||Math.abs(f.right.reduce((s,x,i)=>s+x*f.forward[i],0))>1e-4||
    !Number.isInteger(f.size)||f.size<4||f.size>1024||f.size%4||!mask(f.faceMask)||!/[1-9a-f]/.test(f.faceMask)||!mask(f.protectMask)||
    !Number.isFinite(f.amount)||f.amount<0||f.amount>1||!Number.isInteger(f.rangeTexels)||f.rangeTexels<1||f.rangeTexels>128||
    !Number.isFinite(f.softnessTexels)||f.softnessTexels<0||f.softnessTexels>f.rangeTexels||
    !Array.isArray(f.directions)||f.directions.length<3||f.directions.length>32)return false
  let last=(f.directions.at(-1)?.degrees??NaN)-360
  for(const d of f.directions){
    if(!d||Object.keys(d).length!==2||!mask(d.mask)||!Number.isFinite(d.degrees)||d.degrees< -180||d.degrees>=180||
      !(d.degrees>last && d.degrees-last<180))return false
    last=d.degrees
  }
  return true
}
