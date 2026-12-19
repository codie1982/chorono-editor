import { sequenceManifest } from '../../model3d/render/boxSequence/manifest'
import type {ChronoScene,Asset} from '../../types'
import {measureJson} from '../../format/json'
import {BoundedBinaryReader} from '../../resources/io'
import {assetSourcePool} from '../../asset/sources'
import {OutputResources,editorOutputResources,type OutputScope} from '../resources'
import {outputBase64} from '../resources/OutputEncoding'
import type {ResourceLease} from '../../resources/residency'
import {sceneSourceData} from '../../format/scene/sceneSourceData'

const SCENE_CHARS=32*1024**2,ASSET_BYTES=16*1024**2
const EDITOR_BYTES=64*1024**2,SEQUENCE_BYTES=32*1024**2

/** Only indexed local render sequences in an editor save may use the larger
 * media limit. Validate the complete manifest before reserving any bytes. */
function sequenceSize(asset:Asset):number {
  sequenceManifest(asset)
  const size=asset.metadata!.filesize!
  if(size>SEQUENCE_BYTES)throw new RangeError('Render sequence exceeds the 32 MiB editor media limit.')
  return size
}

/** Version-preserving portable conversion inside an existing output job. Pins
 * original URLs through fetch/read/conversion; strips runtime fields before
 * cloning so DOM/GPU/decoder state is never copied. Unknown plain source fields,
 * stable IDs and non-Blob URLs survive. Scene clone/node policy and embedded
 * strings overlap the same output/host budget. Encoded files stream under the
 * 16 MiB cap. An editor session with indexed render frames uses the existing
 * 64 MiB editor file limit and allows up to 32 MiB per sequence. Other
 * assets, MCP portable transfers and runtime conversions keep their limits.
 *
 * Scope owns the independent mutable scene through consumption. Caller validates
 * the scene protocol at its boundary. Native fetch/body buffers are opaque; no
 * process-RAM hard cap is claimed. Injected fetch retains platform receiver.
 */
export async function portableSceneInScope(scene:ChronoScene,scope:OutputScope,signal?:AbortSignal,fetcher:typeof fetch=globalThis.fetch,mode:'portable'|'editor'='portable'):Promise<ChronoScene>{
  return assetSourcePool.withAssets(scene.assets,async()=>{
    scope.check(signal)
    if(scene.assets.length>500)throw new RangeError('Portable scene asset limit exceeded.')
    const editorSequence=mode==='editor'&&scene.assets.some(asset=>asset.type==='modelRenderSequence')
    const limits=editorSequence?{maxChars:EDITOR_BYTES,maxBytes:EDITOR_BYTES}:{maxChars:SCENE_CHARS,maxBytes:SCENE_CHARS*3}
    const view=scope.child()
    try{
      const source=view.own(Math.max(1,scene.assets.length*256+256),()=>sceneSourceData(scene))
      const measured=measureJson(source.value,limits)
      const copy=scope.own(Math.max(1,measured.chars*2+measured.nodes*64),()=>structuredClone(source.value)).value
      view.dispose()
      await embedAssetSourcesInScope(copy.assets,scope,signal,fetcher,false,editorSequence)
      scope.check(signal);measureJson(copy,limits);return copy
    }finally{view.dispose()}
  })
}

/** Independent portable-scene result pin. Release after serialization/transport;
 * construction queues in the output owner. Composed MCP uses the in-scope step
 * instead of recursively entering the same bounded queue. */
export function acquirePortableScene(scene:ChronoScene,options:{signal?:AbortSignal;resources?:OutputResources;fetch?:typeof fetch}={}):Promise<ResourceLease<ChronoScene>>{
  return assetSourcePool.withAssets(scene.assets,()=>(options.resources??editorOutputResources).run((scope,signal)=>portableSceneInScope(scene,scope,signal,options.fetch),{signal:options.signal}))
}

/** Embed encoded source URLs on an already scope-owned mutable asset array.
 * Caller pins original sources and owns its copy; original descriptors are not
 * mutated. Optional remote embedding is used by standalone image documents.
 * Actual input bytes are bounded; source/encoding errors publish no package. */
export async function embedAssetSourcesInScope(assets:Asset[],scope:OutputScope,signal?:AbortSignal,fetcher:typeof fetch=globalThis.fetch,includeRemote=false,editorSequence=false):Promise<void>{
  const fetchSource=fetcher.bind(globalThis)
  for(const asset of assets){
    scope.check(signal)
    if(asset.type==='model3d' && asset.url.startsWith('chorono-model:'))
      throw Error('This high-detail model belongs to a Desktop project. Copy the project folder with its media.')
    if(asset.type==='modelRenderSequence' && asset.url.startsWith('chorono-sequence:'))
      throw Error('This render sequence belongs to a Desktop project. Copy the project folder with its media.')
    const expected=editorSequence&&asset.type==='modelRenderSequence'?sequenceSize(asset):undefined
    if(!asset.url.startsWith('blob:')&&(!includeRemote||asset.url.startsWith('data:')))continue
    const temporary=scope.child()
    try{
      const maxBytes=expected??ASSET_BYTES
      const reader=new BoundedBinaryReader({maxBytes,budget:scope.budget})
      const response=await fetchSource(asset.url,{signal})
      const input=await reader.readResponse(response,{signal})
      try{
        if(expected!==undefined && input.buffer.byteLength!==expected)throw new Error('Incomplete sequence bytes.')
        const encoded=outputBase64(temporary,new Uint8Array(input.buffer),maxBytes,signal)
        // MIME originates from the response but is bounded independently of
        // source bytes. Preserve the old default and complete header value.
        const mime=response.headers.get('content-type')||'application/octet-stream'
        if(mime.length>1024)throw new RangeError('Portable asset MIME header is too long.')
        const chars=5+mime.length+8+encoded.value.length
        if(chars>(expected?EDITOR_BYTES:SCENE_CHARS))throw new RangeError('Portable scene size limit exceeded.')
        asset.url=scope.own(chars*2,()=>`data:${mime};base64,${encoded.value}`).value
        asset.storage={...asset.storage,mode:'embedded'}
      }finally{input.release()}
    }finally{temporary.dispose()}
  }
}
