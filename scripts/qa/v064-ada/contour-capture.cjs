/** Standalone WebGL2 QA driver. Bundle an instrumented *copy* of the two
 * CLI entries. Both arms use identical source assets, camera and animation.
 * Use the pinned spatial shader and, for the fast-motion comparisons,
 * the matching temporal shader for Before. Use the working renderer for After. */
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs'),
  p = require('node:path')
const [directory, root, group, treatment = 'linear', selection] = process.argv.slice(2)
// C14 exercises the film's animated lamp and real skinned mesh. Preserve
// the shot clock. Only the close-ups and lighting controls are isolated.
const lamp = ['lamp', 'lampOff', 'lampRef', 'lampEqual'].includes(treatment)
// C12 compares the full authored film and two isolated, animated key-shadow shots.
const portrait = ['fringe', 'fringeOff', 'fringeRef', 'fringe2x'].includes(treatment)
const shadows = lamp || treatment === 'shadow' || treatment === 'shadowRef' || portrait
if (!shadows && !['linear', 'toon', 'stable', 'fast', 'fast1080'].includes(treatment))
  throw Error('Unknown treatment')
const hd = treatment === 'fast1080'
const fast = treatment === 'fast' || hd || shadows
const stable = fast || treatment === 'stable'
const height = hd ? 1080 : 720
const toon = stable || treatment === 'toon'
if (!directory || !root || !['Before', 'After'].includes(group))
  throw Error('Expected Cizgi directory, QA directory and Before or After')
const D = p.resolve(directory),
  B = p.resolve(root),
  R = p.resolve('../chorono-render')
const { build } = require(p.join(R, 'node_modules/esbuild'))
const baseline = lamp ? 'dcfe8aa1c61b0d28c7ed2e16d512a1ec5be1c08b' : shadows
  ? '962763a6b8aa65733c2ccbb9324740e8b7aa137b'
  : fast
    ? '3f1158e59ae5e4983d1c6ddc84af34b3538a9a0f'
    : stable
      ? '7806137f70fd569d9aa0cbbe26f5fd12f0957363'
      : toon
        ? '788a2099ee5187335832f762190d7b1d2c15dae9'
        : 'cd045e03ba5c25e3d67274917c4b1a7683383fe0'
const film = Array.from({ length: 312 }, (_, i) => i)
if (hd && selection) throw Error('fast1080 uses the two complete portrait shots')
const frames =
  hd || (portrait && !selection)
    ? [...film.slice(63, 102), ...film.slice(137, 186)]
    : selection
      ? selection.split(',').map(Number)
      : lamp ? [...film.slice(102, 186), ...film.slice(244)] : film
if (!frames.every((n) => Number.isInteger(n) && n >= 0 && n < 312)) throw Error('Invalid pose')
const out = p.join(B, group),
  output = p.join(out, 'frames'),
  packageRoot = p.join(out, 'scene')
const read = (path) => fs.readFileSync(path, 'utf8'),
  write = (path, x) => fs.writeFileSync(path, JSON.stringify(x))
/** Accept only the reviewed source, including all injected browser snippets. */
function fixture(file, hash) {
  const value = read(p.join(D, file))
  if (createHash('sha256').update(value).digest('hex') !== hash)
    throw Error('Unexpected film fixture ' + file)
  return value
}
const scene = JSON.parse(
  fixture('Sahne/scene.json', 'ad79e51ea68b959e72990e22b7bed3467db7286e6730a1e5bf3776d647654a4b'),
)
if (lamp) {
  // Match the two light roles in the night study. Exclude distant high-poly
  // props in these three shots. The shade encloses the source, so its mesh
  // remains emissive and receive-only. No edits are made to the project.
  const skip = new Set(['ayi-tarcin','ayi-kestane','tavsan','koltuk','pusula','pusula-ibre','pusula-kadran'])
  scene.nodes = scene.nodes.filter(n => !skip.has(n.assetId))
  const used = new Set(scene.nodes.map(n => n.assetId))
  scene.assets = scene.assets.filter(a => a.kind === 'image' || used.has(a.id))
  for(const node of scene.nodes) if(node.assetId==='lamba') node.castShadow=false
  // Use C13's night light placement in both arms. Preserve the string
  // pull and time curve. Cool the background emissives to the night key.
  scene.nodes.find(n=>n.id==='abajur-n').translation=[-.172,1.229,-.307]
  for (const m of scene.materials) {
    if (['outside','haze','moss','sunleaf','pineleaf','lime','tint','lilac'].includes(m.id)) {
      m.emissiveLinear=m.emissiveLinear.map((v,i)=>v*[.012,.038,.14][i])
      m.baseColor=[.095,.144,.295]
    }
    if(m.id==='Material_0') m.family='celToon'
  }
  scene.ambientColor=[.37,.427,.69]
  for(const l of scene.lights){
    l.castShadow=l.kind==='point' && treatment!=='lampOff'
    l.role=l.kind==='point'?'key':'fill'
    l.intensity=({ikindi:0,gok:.18,dolgu:.45,abajur:.001})[l.id]
    if(l.kind!=='point') l.color=[.58,.7,1]
  }
}
if (portrait) {
  // Keep the source skeleton, eye animation, key direction and original camera.
  // Remove other casters for a measurable hair shadow independent of the set.
  scene.nodes = scene.nodes.filter((n) => n.id === 'Ada' || !n.assetId)
  scene.materials = scene.materials.filter((m) => m.id === 'Material_0')
  scene.clips = scene.clips.filter((c) => c.instanceRootId === 'Ada')
  scene.assets = scene.assets.filter((a) => a.id === 'ada' || a.id === 'ada-ten')
  for (const l of scene.lights) {
    l.castShadow = l.role === 'key' && treatment !== 'fringeOff'
    l.intensity = l.role === 'key' ? 1.05 : l.id === 'dolgu' ? 0.16 : 0
  }
  scene.ambientColor = [0.826, 0.789, 0.9]
}
fs.mkdirSync(out)
fs.mkdirSync(output)
fs.mkdirSync(packageRoot)
fs.symlinkSync(p.join(R, 'node_modules'), p.join(out, 'node_modules'), 'dir')
const shared = p.join(B, ...(treatment === 'shadowRef' ? ['..', 'film'] : []), 'Before', 'scene', 'assets')
if (lamp) {
  // Share only the frozen QA copy, never hard-link back to the film.
  const sharedAssets = p.resolve(B, '..', 'lamp-assets')
  fs.mkdirSync(sharedAssets, {recursive:true})
  fs.mkdirSync(p.join(packageRoot, 'assets'))
  for (const asset of scene.assets) {
    const local = p.join(sharedAssets,p.basename(asset.path))
    if (!fs.existsSync(local)) fs.copyFileSync(p.join(D,'Sahne',asset.path),local,fs.constants.COPYFILE_FICLONE)
    fs.linkSync(local,p.join(packageRoot,asset.path))
  }
} else if (portrait) {
  fs.mkdirSync(p.join(packageRoot, 'assets'))
  for (const asset of scene.assets)
    fs.copyFileSync(
      p.join(D, 'Sahne', asset.path),
      p.join(packageRoot, asset.path),
      fs.constants.COPYFILE_FICLONE,
    )
} else if ((group === 'After' || treatment === 'shadowRef') && fs.existsSync(shared)) {
  fs.mkdirSync(p.join(packageRoot, 'assets'))
  for (const name of fs.readdirSync(shared)) {
    fs.linkSync(p.join(shared, name), p.join(packageRoot, 'assets', name))
  }
} else {
  fs.cpSync(p.join(D, 'Sahne/assets'), p.join(packageRoot, 'assets'), {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
  })
}
for (const m of scene.materials) {
  if (m.id === 'glass') m.opacity = 0
  if (m.outline.enabled) {
    m.outline.widthPx *= height / 1080
    m.toonControls = {
      version: 1,
      keyGain: 1,
      fillGain: 1,
      castShadow: true,
      receiveShadow: true,
      view: 'composite',
      region: null,
      edges: { version: 1, silhouette: true, depth: true, normal: true, depthPercent: 5, normalDegrees: 65 },
    }
  }
}
write(p.join(packageRoot, 'scene.json'), scene)
write(p.join(out, 'request.json'), {
  mode: 'render',
  settings: {
    renderer: 'gpu-webgl2',
    frameCount: frames.length,
    width: hd ? 1920 : 1280,
    height,
    fps: 24,
    startFrame: 0,
    style: 'toon',
    toonProfile: 'toon-linear-v5',
    antiAliasing: 'standard',
  },
  sourceInfo: { id: scene.id, title: 'Ada' },
  output,
  packageRoot,
})
// Both arms use the same film lighting and skinned character palette.
// The geometry engine owns all screen-space contours. Omit the film's old
// final depth-contrast stroke to prevent painting the silhouette twice.
const originalEyes = fixture(
  'Kaynak/Yuz.ts',
  '944531282c65514d49370e9958247e4ecfd9d152e141723d179cb62d85146158',
)
// Compute the blink feather before the divergent eye rectangle. Derivatives
// inside a non-uniform branch can vary at its rim across independent captures.
const eye = toon
  ? originalEyes
      .replace('    if(yerel.z>', '    float edge=fwidth((yerel.y-.999)/.044)+.002;\\n    if(yerel.z>')
      .replace('      float edge=fwidth(e.y)+.002;', '')
  : originalEyes
const source = fixture(
  'Kaynak/Yonetim.ts',
  '22e8f3bfc89d6fbf663d4c2cfe3d1063009ca924067f40250975e5c6d5c9cff1',
)
const directing = (
  lamp
    ? source.split(' if(!world.userData.motes)')[0].replace(' cizgiFilm(world,cam)', '')
        .replace('5.7,3.8,1.5','.012,.026,.097')
        .replace('.001+.66*on','Math.PI*(.001+.62*on)')+'\n}'
    : portrait
    ? source.split(" world.getObjectByName('root-pencere')")[0] + '\n}'
    : toon
      ? source
      : source.split(' if(!world.userData.motes)')[0].replace(' cizgiFilm(world,cam)', '') + '\n}'
)
  .replace(
    '__KAMERA__',
    fixture('Kaynak/Kamera.json', 'aed54083d3daf9b0371736da92e2908284f127616888a63ff94a91d85b95c099'),
  )
  .replace('__PROVA__', JSON.stringify(frames))
const attic =
  toon && !portrait && !lamp
    ? [
        'const rawItems=' +
          JSON.stringify(
            JSON.parse(
              fixture(
                'Duzeltme/Ham.json',
                '9e855b37061076f9ba979a7693be30600137033c66349c8695552789e6ca6e19',
              ),
            ),
          ),
        fixture('Kaynak/Temas.ts', '78c476999113bf4cab8dde8e25a906272fb7d479c0710c328c60391cac77100a'),
        fixture(
          'Kaynak/attic.ts',
          '31594e3e264b7fcbf7149931de9454174476a4b35a54e3ee695c89d7418382ba',
        ).replace(/  \/\/ Detect silhouette breaks[\s\S]*?(?=  c=mix\(vec3\(dot\(c,)/, ''),
      ].join('\n')
    : ''
const plugin = {
  name: 'ada-proof',
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, ({ path }) => {
      const file = p.basename(path)
      if (
        ![
          'gpu-main.ts',
          'gpu-renderer.ts',
          'viewport.ts',
          'geometry-outline.ts',
          'continuous-ink.ts',
          'ink-history.ts',
          'toon-shadow.ts',
          'gpu-toon-ramp.ts',
          'point-visibility.ts',
          'linear-toon-resolve.ts',
          'temporal-shadow-grid.ts',
          'ink-motion.ts',
        ].includes(file)
      )
        return
      let s =
        group === 'Before' &&
        (lamp ? !['gpu-main.ts','gpu-renderer.ts'].includes(file) : shadows
          ? ['viewport.ts', 'toon-shadow.ts', 'gpu-toon-ramp.ts', 'ink-motion.ts'].includes(file)
          : ['geometry-outline.ts', 'continuous-ink.ts'].includes(file) ||
            (fast && file === 'ink-history.ts'))
          ? execFileSync('git', ['-C', R, 'show', baseline + ':companion/' + file], {
              encoding: 'utf8',
            })
          : read(path)
      /** Require a unique insertion point. Fail on changed renderer sources. */
      function patch(a, x) {
        if (s.split(a).length !== 2) throw Error(file + ' ' + a)
        s = s.replace(a, () => x)
      }
      if (file === 'viewport.ts') {
        patch(
          '      this.setTime(time);',
          // The film shader was authored in ramp-v3 light units. Use the original
          // source values before applying the animated lamp. Do not re-scale v5 jobs.
          '      const pose=framesToCheck[Math.round(time*24)]/24; this.setTime(pose); ' +
            (toon && !portrait && !lamp ? 'for(const [l,power] of this.lightDefaults)l.intensity=power; ' : '') +
            'yonet(this.world,this.camera as T.PerspectiveCamera,this.renderer,pose);',
        )
        if (lamp && ['lampRef','lampEqual'].includes(treatment)) {
          const size = treatment==='lampRef' ? 3072 : 2048
          patch('light.shadow.mapSize.set(1024, 1024)', 'light.shadow.mapSize.set('+size+','+size+')')
        }
        if (portrait) {
          patch('this.setTime(pose);', 'this.setTime(pose); this.world.background=new T.Color(0xe7e2ef);')
          if (treatment === 'fringe2x')
            patch('light.shadow.mapSize.set(1024, 1024)', 'light.shadow.mapSize.set(2048, 2048)')
          if (treatment === 'fringeRef')
            patch('light.shadow.mapSize.set(1024, 1024)', 'light.shadow.mapSize.set(4096, 4096)')
        }
        if (toon && !portrait && !lamp) {
          patch(
            'c.left = c.bottom = -8; c.right = c.top = 8; c.far = 50;',
            `c.left=c.bottom=-5.75; c.right=c.top=5.75; c.far=24;
            light.shadow.mapSize.set(2048,2048);light.shadow.radius=4;light.shadow.normalBias=.002;
            light.shadow.bias=-.00015;c.updateProjectionMatrix();`,
          )
          patch('    this.renderer.dispose();', '    disposeAttic(this.renderer); this.renderer.dispose();')
          patch(
            // This Standard AA fixture supplies its original film shader.
            // Both the historical and C13 viewports must invoke it once.
            (s.includes('if (resolve) this.toonResolve.render(')
              ? '      if (resolve) this.toonResolve.render(this.renderer, this.world, this.camera);\n      else '
              : '      ') + 'this.renderer.render(this.world, this.camera);\n      ctx.imageSmoothingEnabled',
            `
            this.world.userData.motes.visible=true;
            renderAttic(this.renderer,this.world,this.camera,renderWidth,renderHeight,true);
            this.world.userData.motes.visible=false;
            ctx.imageSmoothingEnabled`,
          )
        }
        s += '\n' + eye + '\n' + directing + '\n' + attic
      }
      if (file === 'gpu-toon-ramp.ts' && treatment === 'shadowRef') {
        // Independent 64-tap equal-area disk instead of either production filter.
        patch(
          'result.onBeforeCompile = (shader) => {',
          `result.onBeforeCompile = (shader) => {
          const source=T.ShaderChunk.shadowmap_pars_fragment;
          const first=source.indexOf('float phi = interleavedGradientNoise( gl_FragCoord.xy )');
          const last=source.indexOf(') * 0.2;',first);
          if(first < 0 || last < first) throw Error('Pinned shadow disk changed');
          const reference=source.slice(0,first)+'shadow=0.; for(int tap=0;tap<64;tap++){shadow+=texture(shadowMap,vec3(shadowCoord.xy+vogelDiskSample(tap,64,0.)*radius,shadowCoord.z));} shadow/=64.;'+source.slice(last+8);
          shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',reference);`,
        )
      }
      if (file === 'geometry-outline.ts') {
        patch('    return pixels;', '    ;(window as any).__ink=pixels; return pixels;')
        patch(
          '    for (let y = 0; y < height; y++)',
          '    ;(window as any).__clean=beauty.slice();for (let y = 0; y < height; y++)',
        )
      }
      if (file === 'gpu-renderer.ts') {
        // Keep earlier spatial comparisons reproducible. Non-consecutive
        // samples of the film must never be treated as adjacent poses.
        patch(
          'settings.frameCount > 1 ? {index:settings.startFrame+index,fps:settings.fps}:undefined,',
          stable && (fast || group === 'After')
            ? `{index:${JSON.stringify(frames)}[index],fps:settings.fps},`
            : 'undefined,',
        )
        patch('...viewport.gpuInfo(),', '...viewport.gpuInfo(), frameTimingsMs:{captureMs,transferMs},')
        patch(
          'await api.writeFrame(index, data);',
          'await api.writeFrame(index, {data,ink:(window as any).__ink,clean:(window as any).__clean});',
        )
      }
      if (file === 'gpu-main.ts') {
        patch('async (event, index, dataURL) => {', 'async (event, index, {data:dataURL,ink,clean}) => {')
        patch(
          '      const file = path.join(output, frameName(index, extension));',
          String.raw`      const file = path.join(output, frameName(index, extension));
      if(!ink||!clean)throw Error("Expected geometry ink")
      const pixels=settings.width*settings.height,alpha=Buffer.alloc(pixels)
      for(let i=0;i<pixels;i++)alpha[i]=ink[4*i+3]
      await writeFile(file+'.ink',alpha)
      const gray=Buffer.alloc(pixels)
      for(let i=0;i<pixels;i++)gray[i]=Math.round(.299*clean[4*i]+.587*clean[4*i+1]+.114*clean[4*i+2])
      await writeFile(file+'.gray',gray)
      await writeFile(file+'.clean',require("node:crypto").createHash("sha256").update(clean).digest("hex"))`,
        )
        patch(
          '    window.webContents.on("render-process-gone"',
          '    window.webContents.on("console-message",(e)=>console.log(e.message)); window.webContents.on("render-process-gone"',
        )
      }
      return { contents: s, loader: 'ts' }
    })
  },
}
/** Assemble isolated Electron files next to the request, then pass the
 * readback through the existing single-use asset and ordered frame IPC. */
async function capture() {
  for (const f of ['gpu-preload.cjs', 'gpu.html']) fs.copyFileSync(p.join(R, 'cli', f), p.join(out, f))
  for (const main of [true, false]) {
    const file = main ? 'gpu-main' : 'gpu-renderer'
    await build({
      absWorkingDir: R,
      entryPoints: ['cli/' + file + '.ts'],
      outfile: p.join(out, file + (main ? '.cjs' : '.js')),
      bundle: true,
      plugins: [plugin],
      ...(main
        ? {
            platform: 'node',
            format: 'cjs',
            target: 'node24',
            external: [
              'electron',
              'ajv',
              'ajv-formats',
              'jsonc-parser',
              'yauzl',
              'fflate',
              'pngjs',
              '@3mfconsortium/lib3mf',
            ],
            define: { 'import.meta.url': '__cliUrl' },
            banner: { js: "const __cliUrl=require('node:url').pathToFileURL(__filename).href;" },
          }
        : { platform: 'browser', format: 'esm', target: 'chrome140' }),
    })
  }
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  execFileSync(
    require(p.join(R, 'node_modules/electron')),
    [p.join(out, 'gpu-main.cjs'), '--request-file', p.join(out, 'request.json')],
    { env, stdio: 'inherit' },
  )
  const backend = JSON.parse(read(p.join(output, 'gpu-backend.json')))
  if (!backend.hardware) throw Error('Expected hardware WebGL2')
}
capture().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
