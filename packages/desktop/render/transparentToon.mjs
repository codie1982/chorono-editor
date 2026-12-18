import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

/** The pinned 92e5229 viewport hardcodes an opaque context and clear color.
 * Add an optional constructor flag only to the isolated Desktop capture bundle.
 * Leave live viewports, materials, outlines, AA and the external checkout alone.
 * Remove this adapter when the donor exposes transparent capture natively.
 * Fail the build if either exact integration point changes. */
export function adaptViewport(text) {
  const edits=[
    ['private frame: HTMLElement,','private frame: HTMLElement, private readonly transparentToon = false,'],
    ['alpha: false,','alpha: this.transparentToon,'],
    ['this.renderer.render(this.world, this.camera);\n      ctx.imageSmoothingEnabled = true;',
      `if (this.transparentToon) {
        if (!gl.getContextAttributes()?.alpha) throw Error("GPU alpha unavailable. Choose CPU · Embree.")
        this.world.background = null
        this.renderer.setClearColor(0, 0)
      }
      this.renderer.render(this.world, this.camera);
      ctx.imageSmoothingEnabled = true;`]
  ]
  for(const [before,after] of edits) {
    if(text.split(before).length!==2)throw Error('Review the pinned GPU Toon capture adapter.')
    text=text.replace(before,after)
  }
  return text
}

/** Build only the browser capture entry point. Node and CLI bundles stay intact. */
export async function bundleCapture(source,output) {
  await build({entryPoints:[fileURLToPath(new URL('capture.mjs',import.meta.url))],outfile:join(output,'gpu-renderer.js'),
    bundle:true,alias:{'chorono-render-source':source},platform:'browser',format:'esm',target:'chrome140',
    plugins:[{name:'transparent-toon',setup(builder){
      builder.onLoad({filter:/[\\/]companion[\\/]viewport\.ts$/},async({path})=>({
        contents:adaptViewport(await readFile(path,'utf8')),loader:'ts'
      }))
    }}]})
}
