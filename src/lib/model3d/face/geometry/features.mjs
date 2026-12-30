import { Matrix4, SphereGeometry, Vector3 } from 'three'
import { aperture, part } from './mesh.mjs'

/** Fixed CCW polar samples, starting at the rightmost point. */
function loop(fn) {
  return Array.from({ length: 40 }, (_,i) => fn(Math.cos(i*Math.PI/20),Math.sin(i*Math.PI/20)))
}

/** Add an independently skinned, closed ellipsoid. Radii are in mm. */
function solid(mesh,color,center,radii,joint) {
  const sphere = new SphereGeometry(1,joint >= 67 ? 32 : 16,joint >= 67 ? 20 : 10)
  const start = mesh.points.length / 3, p = sphere.attributes.position
  for (let i = 0; i < p.count; i++)
    mesh.vertex(center.map((v,k) => v + radii[k]*p.getComponent(i,k)),color,0,{},joint)
  for (const id of sphere.index.array) mesh.triangles.push(start+id)
}

/** Rotate around the globe centre. Rebase just this eye's local
 * translation and its corresponding inverse-bind matrix. */
function pivot(doc,rows,entry,mm) {
  const ibm = rows[doc.skins[0].inverseBindMatrices].data
  const p = new Vector3(...mm).multiplyScalar(.001)
  entry.pivot = p.toArray()
  new Matrix4().makeTranslation(-p.x,-p.y,-p.z).toArray(ibm,entry.jointIndex*16)
  const local = p.applyMatrix4(new Matrix4().fromArray(ibm,5*16))
  doc.nodes[doc.skins[0].joints[entry.jointIndex]].translation = local.toArray()
}

/** Make the sclera, iris and pupil follow one rigid joint. Each curved
 * patch sits 0.3 mm in front of the previous one to avoid z-fighting. */
function globe(side,sign,center,joint,zAt,irisScale) {
  const ball = part('Ada_Globe.'+side,2)
  ball.center = center
  solid(ball,'white',center,[61,61,61],joint)
  for (const [color,rx,ry,dz] of [['rim',19,28,.35],['iris',17.5,26.5,.65],['pupil',12.8,20,.95]]) {
    const sample = (c,s) => {
      const x = sign*60 + rx*c*irisScale, y = center[1]-3 + ry*s*irisScale
      return ball.vertex([x,y,zAt(x,y)+dz],color,0,{},joint)
    }
    let outer = loop(sample)
    for (let i = 3; i >= 1; --i) {
      const next = loop((c,s) => sample(i*c/4,i*s/4))
      ball.bridge(outer,next)
      outer = next
    }
    const middle = sample(0,0)
    outer.forEach((v,i) => ball.triangles.push(v,outer[(i+1)%40],middle))
  }
  return ball
}

/** One eyelid target per side. Interpolate along the tangent at the
 * midpoint of the blink arc. A straight chord would cut into the globe
 * at half closure. Keep corner and boundary weights fixed. */
export function eye(doc,rows,entry,side,irisScale) {
  const sign = side === 'L' ? 1 : -1
  const [cx,cy] = entry.pivot.map(x => x*1000)
  const center = [sign*51,cy,106]
  const boundary = aperture(rows,cx,cy,46,51,106)
  pivot(doc,rows,entry,center)
  const zAt = (x,y) => 106 + Math.sqrt(61**2-(x-center[0])**2-(y-cy)**2)
  const blink = 'eyeBlink.'+side
  const lid = part('Ada_Lids.'+side,1,[blink])
  function layer(t,edge,color) {
    return loop((c,s) => {
      const x = cx+(36-2.5*t-edge)*c
      const y = cy+(45-3*t-(s>0 ? edge*3 : .4*edge))*s
      const closed = cy-5*s*s + 1.5*s*(1-edge)
      const end = y+(closed-y)*t
      const mid = (y+end)/2
      const z = zAt(x,mid)
      // The measured lower cheek stands forward of the sphere. Blend
      // into it over the fixed rim instead of carving a deep socket.
      const cheek = 175 - .0038*x*x - .11*(y-cy)
      const tangent = h => Math.max(z + (cy-mid)*(h-mid)/(z-106) + 1.85 + edge*.15,
        cheek - 2 - 6*t)
      return lid.vertex([x,y,tangent(y)],color,0,{ [blink]: [x,end,tangent(end)] })
    })
  }
  let previous = layer(0,0,'skin')
  lid.patch(boundary,previous)
  for (let i = 1; i <= 6; ++i) {
    const next = layer(i/6,0,'skin')
    lid.bridge(previous,next)
    previous = next
  }
  lid.bridge(layer(1,0,'lash'),layer(1,1,'lash'))
  return [globe(side,sign,center,entry.jointIndex,zAt,irisScale), lid]
}

/** Build nested lip and mucosa loops, an enclosed rear wall, teeth
 * and tongue. Upper attachments follow the head, lower attachments
 * blend to the jaw. All five shapes share a single neutral topology. */
export function mouth(rows,lipScale) {
  const roles = ['mouthSmile.L','mouthSmile.R','viseme.AA','viseme.O','viseme.MBP']
  const lips = part('Ada_Lips',1,roles)
  const boundary = aperture(rows,0,901,47,18,151)
  function layer(color,rx,ry,depth,amount,arch=6) {
    return loop((c,s) => {
      const x = rx*c*(1+(lipScale-1)*amount), y = 900+arch*c*c+ry*s, z = depth-10*c*c+s*1.4
      const up = amount * Math.max(c,0), down = amount * Math.max(-c,0)
      const jaw = (.5-.5*Math.tanh(3*s))*(1-.68*c*c)
      return lips.vertex([x,y,z],color,jaw,{
        'mouthSmile.L': [x+6*up,y+8*up,z-2*up],
        'mouthSmile.R': [x-6*down,y+8*down,z-2*down],
        'viseme.AA': [x*(1+.09*amount),y+(s>0?5:10)*s*amount,z],
        'viseme.O': [x*(1-.52*amount),y+(9*s-arch*c*c)*amount,z+4*amount],
        'viseme.MBP': [x,y-Math.min(1.1*amount,ry-.05)*s,z+1.5*amount],
      })
    })
  }
  const rim = layer('skin',35,7,187,.55)
  const surround = layer('skin',40,15,185,.1,1)
  lips.patch(boundary,surround)
  lips.bridge(surround,rim)
  lips.bridge(rim,layer('skin',32,3.7,189,.85))
  lips.bridge(layer('lip',32,3.7,189,.85),layer('lip',31,1.2,189,1))
  lips.bridge(layer('line',31,1.2,189,1),layer('line',30,.15,186,1))
  const back = layer('inside',29,13,155,.1,1)
  const throat = layer('inside',31,11,171,.35,2)
  lips.bridge(layer('inside',30,.15,186,1),throat)
  lips.bridge(throat,back)
  const middle = lips.vertex([0,900,148],'inside',.4)
  back.forEach((id,i) => lips.triangles.push(id,back[(i+1)%40],middle))
  function oral(name,color,point,size,joint) {
    const shape = part('Ada_'+name,3)
    solid(shape,color,point,size,joint)
    return shape
  }
  return [lips,oral('UpperTeeth','teeth',[0,907,173],[24,6,4],5),
    oral('LowerTeeth','teeth',[0,890,164],[21,4,3],66),
    oral('Tongue','tongue',[0,891,162],[20,6,8],66)]
}
