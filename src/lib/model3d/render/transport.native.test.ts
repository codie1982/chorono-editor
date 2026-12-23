import { createRequire } from 'node:module'
import { mkdtemp, realpath, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { binaryModelBytes, triangleDocument } from '../__tests__/fixtures'
import { defaultModelRenderSettings } from '../renderSettings/modelRenderSettings'
import { defaultTransport } from '../renderSettings/transport'

/** Run the actual Desktop preparation worker and relocated CPU renderer
 * with a frozen, lit triangle and synthetic 4x2 HDR. Verify exact coverage,
 * reconstructed linear color and recoverable per-plane data. */
it.runIf(!!process.env.CHORONO_TEST_TRANSPORT)('delivers transport v2 through the installed Desktop worker', async () => {
  const require = createRequire(import.meta.url)
  const runtime = resolve(process.env.CHORONO_TEST_TRANSPORT!)
  const vendor = require(join(runtime,'renderVendor.cjs'))
  const { renderFrame } = require(resolve('packages/desktop/render/frameRenderer.cjs'))
  const { checkTransport } = require(resolve('packages/desktop/render/transport.cjs'))
  const { readPlane } = require(resolve('packages/desktop/render/dataPlanes.cjs'))
  const settings = { ...defaultModelRenderSettings(), width:64, height:64, samples:8, threads:2, renderer:'cpu-embree',
    device:'cpu', transport:{ ...defaultTransport, denoise:.8, sobol:true, adaptive:true, glossyMinSamples:64,
      contact:{instanceId:"primary",nodeId:"n0",slotId:"p0",strength:.5} } }
  await checkTransport(runtime, settings.transport)
  const hdr = Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n'),
    Buffer.from(Array.from({length:8},(_,i)=>[255,i*25,40,129]).flat())])
  const environment = { ...vendor.defaultEnvironment(), hdrHash:vendor.environmentHash(hdr) }
  const scene = triangleDocument()
  const map = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  const binary = new Uint8Array(60+map.length)
  binary.set(new Uint8Array(new Float32Array([-1,-1,0,1,-1,0,0,1,0,0,0,1,0,.5,1]).buffer))
  binary.set(map,60)
  scene.bufferViews.push({buffer:0,byteOffset:36,byteLength:24},{buffer:0,byteOffset:60,byteLength:map.length})
  scene.accessors.push({bufferView:1,componentType:5126,count:3,type:'VEC2'})
  scene.meshes[0].primitives[0].attributes.TEXCOORD_0=1
  scene.nodes[0].extras = {choronoRenderInstance:'primary',choronoMaterialSlots:{ownerId:'n0',slots:[{id:'p0'}]}}
  scene.textures=[{source:0}]
  scene.images=[{bufferView:2,mimeType:'image/png'}]
  scene.materials[0].pbrMetallicRoughness = {metallicFactor:0, roughnessFactor:.12}
  scene.materials[0].occlusionTexture={index:0,strength:.5}
  scene.buffers = [{ byteLength:binary.length }]
  scene.cameras = [{type:'perspective',perspective:{yfov:Math.PI/4,znear:.01,zfar:100}}]
  scene.nodes.push({camera:0,translation:[0,0,5]})
  scene.scenes[0].nodes.push(1)
  const output = await realpath(await mkdtemp(join(tmpdir(),'chorono-transport-')))
  try {
    const temporary = await mkdtemp(join(output,'pose-'))
    const source = join(temporary,'triangle.glb')
    await writeFile(source,new Uint8Array(binaryModelBytes(scene,binary)))
    const passes = ['beauty','directD','directG','rawBeauty','denoiseDelta','contactDelta','sampleAO']
    const frame = await renderFrame({vendor,runtime,source,temporary,output,index:0,settings,fps:24,passes,
      environment,hdr,ao:{samples:2,radius:1},signal:new AbortController().signal})
    const job = {directory:output,state:{passes,passVersion:2,settings,frames:[frame]}}
    const raw = await readPlane(job,0,'rawBeauty',vendor)
    const delta = await readPlane(job,0,'denoiseDelta',vendor)
    const glossy = await readPlane(job,0,'directG',vendor)
    const final = await readFile(join(output,vendor.frameName(0,'rgba32f')))
    expect(glossy.some((b:number)=>b!==0)).toBe(true)
    expect(delta.some((b:number)=>b!==0)).toBe(true)
    let err=0
    for(let i=0;i<64*64;i++){
      if(final.readUInt32LE(16*i+12)!==raw.readUInt32LE(16*i+12))throw Error('Coverage changed')
      for(let c=0;c<3;c++){
        const p=i*16+c*4
        err=Math.max(err,Math.abs(raw.readFloatLE(p)+delta.readFloatLE(i*12+c*4)-final.readFloatLE(p)))
      }
    }
    expect(err).toBeLessThan(1e-5)
    const { shotHistory } = require(resolve('packages/desktop/render/shotHistory.cjs'))
    const ordered = { ...settings, transport: { ...settings.transport, temporal: true } }
    await checkTransport(runtime, ordered.transport)
    const state = { id:'ordered', settings:ordered, frameCount:2 }
    for (const index of [0,1]) {
      const folder = await mkdtemp(join(output,'ordered-'))
      const pose = join(folder,'source.glb')
      await writeFile(pose,new Uint8Array(binaryModelBytes(scene,binary)))
      const result = await renderFrame({vendor,runtime,source:pose,temporary:folder,output:folder,index,
        settings:ordered,history:shotHistory(state,index,join(output,'history.ink')),fps:24,passes,
        environment,hdr,ao:{samples:2,radius:1},signal:new AbortController().signal})
      expect(result.planes.rawBeauty.sha256).toBe(frame.planes.rawBeauty.sha256)
      expect(result.raw.sha256).toBe(frame.raw.sha256)
    }
  } finally {
    await rm(output,{recursive:true,force:true})
  }
},60000)
