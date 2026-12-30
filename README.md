# Chorono

**Create animations with your AI agent. Refine every layer and keyframe visually.**

Chorono is a local-first desktop editor for 2D animation, motion graphics, and 3D scenes. Create and refine editable layers, keyframes, and timelines in the Electron app. You can also connect Codex or Claude through MCP to work on the same project.

**0.6.4 preview** improves moving Toon outlines, local shadows and CPU reflections. Build weighted face controls on existing meshes and use one target to animate both eyes. [Changelog](CHANGELOG.md) · [Türkçe sürüm notları](docs/tr/releases/v0.6.4.md) · [Yayın planı](docs/tr/plans/v0.6.4-yayin-plani.md)

## Download the desktop app

Find published builds and available platforms on the [desktop download page](https://www.chorono.com/download). The 0.6.4 preview here covers the source checkout.

- **macOS (Apple silicon or Intel)** — Extract the matching ZIP and move **Chorono Editor.app** to **Applications**. The app is distributed without an Apple Developer ID signature or notarization, so macOS may require you to approve the first launch in **System Settings → Privacy & Security**.
- **Windows x64** — Extract the entire ZIP and open **Chorono Editor.exe** from the extracted folder.
- **Ubuntu x64** — Install the downloaded package with `sudo apt install ./Chorono-Editor-0.6.0-ubuntu-x64.deb`.

The desktop packages include the editor runtime and Chorono Render. Start a new project or open an editable project from the Project Hub.

## Try an editable example

Open the [first-animation example](examples/first-animation/README.md) to inspect a four-second scene with eight named layers and 51 editable keyframes. Change its headline or a circle's color, save the scene, and reopen it to continue editing.

![An editable Chorono scene with a headline and three colored circles](examples/first-animation/preview.png)

## Install the agent skills

From your animation project directory, install the Chorono skills for Codex or Claude Code with the [skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add codie1982/chorono-editor --skill chorono-setup --skill chorono -a claude-code -a codex --copy
```

Ask your agent to use **chorono-setup** to open an existing desktop app or build it from source. For MCP, use a matching source checkout to build the local bridge, then choose **MCP → Connect this editor** inside Chorono Editor. The skills install the agent instructions. The app and local bridge have their own setup steps. [Desktop setup and MCP configuration](skills/chorono-setup/SKILL.md#launch-the-desktop-editor)

After connecting, ask your agent to use **chorono** to create a scene, inspect preview frames, and save the editable project.

## Build the desktop app from source

For the 0.6.4 preview, the [desktop workflow](.github/workflows/desktop-release.yml) pins Chorono Render to `4f550ba1b2411d19ea3b6373a217de04e46080ee`. This requires access to that exact revision. Check availability before building.

### Earlier v0.6.0 source example

Use an Apple silicon Mac with Git, Node.js 22, npm, and the Xcode Command Line Tools. The desktop build also requires a clean, built Chorono Render checkout at `13b0368`, Blender, and FFmpeg. See the [integrated render build requirements](packages/desktop/render/README.md) for paths and native dependencies.

```sh
git clone --branch v0.6.0 https://github.com/codie1982/chorono-editor.git
cd chorono-editor
npm ci
NODE_OPTIONS=--max-old-space-size=6144 npm run desktop:build
open "build/desktop/mac-arm64/Chorono Editor.app"
```

Set `CHORONO_RENDER_CHECKOUT` if Chorono Render is outside the sibling `chorono-render` directory. On a supported native host, set `CHORONO_DESKTOP_OUTPUT_ROOT` and use `npm run desktop:build -- --release` to create a distribution file. Stop the source checkout’s Next process before building.

Since v0.6.3, a fresh desktop launch starts on Home. **Open editor** starts with an empty 2D project. If a local draft exists, choose **Resume last session** to restore it with its undo history. Reloading the same window retains its own draft. Desktop timelines start paused in all three cases. **Play** starts the preview and the saved `autoplay` setting still applies to exported playback.

## ⚡ Headline Feature: GPU-Accelerated Rendering

**WebGL2-accelerated rendering** (`feature/gpu-particle-renderer-v1`):

- **Particles via WebGL instanced quads** — every particle in an emitter draws in a single GPU draw call
- **9 SDF particle shapes** — Circle, Soft Circle, Rectangle, Rounded Rectangle, Line, Triangle, Star, Smoke Puff, Flame Blob — all anti-aliased in-shader (fwidth)
- **GPU post-effects** — separable Gaussian blur shared by blur, glow, and shadow
- **After Effects-quality motion blur** — accumulation of many equal-weight sub-frame samples (smooth smear, not discrete ghosts)
- **Automatic CPU fallback** — graceful degradation to Canvas 2D when WebGL is unavailable
- **Smart GPU compositor** — correct source-over / additive / screen / multiply blending against the scene below
- **Hardened** — event system on every class, error handling, SSR-safe GPU capability probing, WebGL context-loss recovery

### Performance (particle render, Apple M2, real measurement)
GPU offloads the **render**; particle simulation (spawn/evaluate) stays on CPU.
```
Particles   CPU render   GPU render   speedup
   1,000      1.9 ms       0.01 ms      ~140×
  10,000      4.9 ms       0.12 ms       ~42×
  50,000     49.5 ms       0.6 ms        ~84×
```
At ~50k particles the CPU draw alone (49.5 ms) blows the 16.6 ms/60 FPS budget; the GPU draw stays sub-millisecond.

---

## ✨ Complete Feature Set

### 🤖 AI-Powered Animation Studio

#### Agent Loop & Intelligent Planning
- **Natural language animation creation** — Describe your animation: _"Mavi daire ekle, soldan sağa kay, fade in yap"_ → instant keyframes
- **Multi-turn agent loop** — AI reasons → mutates scene → verifies → continues (max 5 turns, 30 tools)
- **Context-aware AI** — Scene state, layer visibility, timeline position fed to every agent turn
- **Read & Mutate tools** — Separate action types; AI can inspect before deciding next steps
- **Intent classification** — Zero-cost system prompt analysis (no LLM round-trip)
- **Quality scoring** — Automatic overlap detection, off-screen layers, composition balance check
- **High-level animation actions** — `create_stagger_animation`, `center_layer`, `align_layers`, `fit_to_canvas`, `create_loop_animation`

#### Flexible AI Backends
- **Anthropic Claude** — Native tool-use with caching support
- **OpenAI GPT-4o** — tool_use_id round-trip compatible
- **Custom providers** — Ollama, Groq, Together, Azure, local models
- **Fallback rendering** — Graceful degradation if API unavailable

### 🎨 Advanced Editing Tools

#### Spline Object System (3ds Max-style)
- **Editable paths** — Circle, Rectangle, Line, Ellipse, Arc, Donut, N-gon, Star
- **Point editing** — Corner, smooth, bezier, bezier-corner types
- **Segment operations** — Insert anchors (De Casteljau), delete, reverse, open/close
- **Text-to-spline** — Convert text outlines to editable splines via OpenType.js
- **Hit-testing** — Point, handle, segment, and contour selection with visual feedback

#### Smart Selection Engine
- **Select Similar** — Match by scale, rotation, edge distance, type, opacity
- **Select by Transform** — Rule-based selection (AND/OR/NOT logic)
- **Canvas regions** — Box (default), Lasso, Circle and Paint preferences; empty-space drags select with Select/Move/Rotate/Scale/Anchor, object drags move the object
- **Inside vs Touching** — 3ds Max Window/Crossing containment toggle
- **Non-intrusive** — Selection state lives in UI layer, doesn't mutate scene

#### Clone & Array System
- **Clone tool** — Live instances; source edits propagate automatically
- **Array patterns** — Linear, Grid, Radial, Path, and Repeater (non-destructive)
- **Path array** — Arc-length distribution along Bézier paths
- **Instance resolver** — Render & hit-test aware of instancing hierarchy
- **Bake support** — Convert instance to independent copy

#### Transform Tools
- **Gizmos** — Move, rotate, scale with live visual feedback
- **Multi-select rotation/scale** — Shared pivot (centroid) for multiple layers
- **Snap guides** — Vertex, angle, scale, smart guides with numeric display
- **Transform history** — Every gizmo operation undoable

### ⏱️ Professional Timeline & Animation

#### Advanced Timeline Features
- **Out-of-range modes** — Constant, Cycle, Loop, Ping-pong, Linear interpolation
- **Work area & markers** — Playback regions, navigation markers (Cmd+click to create)
- **Keyframe tools** — Slide by frame, range select, stagger dialog, spreadsheet editor
- **Ruler interactions** — Shift+drag for range selection, visual feedback

#### Parameter Wiring (17+ Preset Formulas)
- **Drive any property** — Link layers via expressions and scene parameters
- **Formula categories** — Clamp, Remap, Range, Curve, Phase, Modulo
- **Live preview** — Real-time feedback of wired values
- **Broken-wire detection** — Visual warnings for invalid references
- **Dock panel** — Dedicated wiring panel with enable/edit/delete controls
- **Track header indicators** — Show which parameters are wired

#### State Machines (FSM)
- **Node-graph editor** — Visual state/transition design (SVG-based)
- **Per-state timelines** — Each state references its own Timeline (Rive/Unity Animator model)
- **Guard conditions** — Parameter-based transition rules (no explicit trigger needed)
- **Blend support** — Smooth animation blending between states
- **Runtime player** — ChronoPlayer with multi-state playhead
- **Export ready** — Full .json serialization for headless playback
- **Sub-mode toggle** — [● Animation] [○ State Machine] within single canvas

### 🎬 Scripting & Automation

#### JavaScript-Based Scripting (No Custom DSL)
- **Full undo/redo** — Scripts operate through command system (automatic undo)
- **Scene API** — Add layers, update properties, delete, group
- **Timeline API** — Create tracks, keyframes, modifiers and independent animations
- **Event definitions** — Author triggers, bindings, wires and state-machine transitions
- **Expression evaluator** — Runtime property calculation with parameter context

#### Authoring Scripts (Editor-Time)
- **JavaScript handles** — `const card = scene.add('rect')`
- **Command wrapping** — Every script mutation wrapped in undoable command
- **Game engine foundation** — Extensible for future engine workflows

#### Interactive Runtime & Console
- **Headless ChronoPlayer** — Standalone animation playback (no UI)
- **Manual Script Console** — Run trusted local authoring code; agents use isolated MCP scripts
- **Trigger system** — Time-based, event-based, and manual triggers

### ✨ Animation Effects & Modifiers

#### Signal Modifiers (Procedural Animation)
- **Arithmetic** — Sine, Pulse, Quantize, Offset, Scale, Clamp
- **Noise** — Fractal, Jitter, Perlin noise-driven variation
- **Time manipulation** — TimeWarp (slow/fast), EaseCurve, Multiplier

#### Physics Simulation
- **Spring** — Oscillation with damping (frequency, damping ratio)
- **Decay** — Exponential falloff
- **Elastic** — Overshoot oscillation
- **Bounce** — Elastic collision simulation
- **Overshoot** — Anticipation + follow-through

#### GPU Post-Effects
- **Separable Gaussian blur** — Shared by blur, glow, and shadow
- **Motion blur** — After Effects-style accumulation (smooth smear)
- **CSS filter fallback** — Graceful degradation on non-GPU browsers
- **Real-time preview** — Effect strength and quality adjustable

### 🎭 Particle Effects (GPU-Powered)

#### Polymorphic Emitter System
- **6 emission shapes** — Point, Line, Circle, Rectangle, Path, Source Layer
- **9 particle types** — Circle, Soft Circle, Rectangle, Rounded Rectangle, Line, Triangle, Star, Smoke Puff, Flame Blob
- **Scene-layer emission** — Emit from any layer's geometry (live motion)
- **Dedicated dock tab** — Separate particle controls from main properties

#### Real-Time Controls
- **Density, speed, lifetime** — All animatable via keyframes
- **Rotation, scale, color** — Per-particle parameters
- **Blend modes** — Normal, Screen, Additive, Multiply
- **Particle preview** — In-modal SVG ghost preview with preset browser

#### Advanced Features (V2+)
- **LifeGradient editor** — Animate color/opacity over particle lifetime
- **Preset browser** — Curated particle effect library
- **Multi-source emitter** — Emit from multiple layer geometries
- **Custom shapes** — Polygon, N-gon, spiral, helix
- **Spawn velocity fields** — Direction and speed variation
- **Tangent-follow orientation** — Particles align to motion

### 📁 Asset Management & Import

#### Universal Import Pipeline
- **File formats** — Images (JPG, PNG, WebP, etc.), video (MP4, WebM), audio (MP3, WAV), SVG, Lottie, dotLottie, Chorono scenes
- **Clipboard support** — Paste images directly from clipboard
- **Asset registry** — Centralized collection, inventory, orphan cleanup
- **Preview & preflight** — Single-file modal preview before import
- **Atomic transactions** — All-or-nothing import (undo fully supported)

#### Security
- **SVG sanitization** — Strip scripts, XXE protection, external-ref blocking
- **HTTPS-only validation** — No mixed-content imports
- **URL validator** — Prevent data: and javascript: URIs

### 🔄 Composition & Layout Tools

#### Align & Distribute
- **6 align operations** — Left, Right, Top, Bottom, Center H/V
- **3 reference modes** — Selection bounds, Canvas bounds, Key Object
- **Distribute centers/spacing** — Equal distribution with gap control
- **Pack & tidy** — Auto-arrange with configurable spacing
- **Smart guides** — Live center, edge, spacing overlays (CSS-filter fallback)
- **Auto-key** — Automatically add keyframes when aligning animated layers

#### Context-Aware Menus
- **Right-click actions** — LayerPanel, SceneCanvas, AssetsPanel, ParametersPanel, EventsPanel
- **Quick access** — Add Layer, Fit/Zoom, Delete, Duplicate workflows

---

## 🌐 SDKs & Integrations

### Web SDK (`@chorono/web-sdk`)

**Embed animations in any website:**

```html
<script src="https://cdn.chorono.io/web-sdk/latest.js"></script>

<div id="animation-container"></div>

<script>
  const player = new ChronoPlayer({
    container: '#animation-container',
    sceneUrl: 'https://cdn.example.com/my-animation.json',
    autoplay: true,
    loop: true
  });
</script>
```

**Features:**
- **Lightweight bundle** — ~45KB (gzipped), lazy-loaded WebGL/Canvas
- **Event system** — `play`, `pause`, `seek`, `complete` events
- **Property binding** — Drive DOM attributes with animation values
- **Headless playback** — ChronoPlayer with zero UI
- **Responsive** — Auto-scale to container
- **Browser support** — Chrome, Firefox, Safari 12+, Edge, mobile browsers

**API:**
```javascript
player.play();
player.pause();
player.seek(timeMs);
player.setPlaybackRate(1.5);
player.setProperty('layer.id', { opacity: 0.5 });
player.on('complete', () => console.log('Done!'));
```

### Runtime (`@chorono/runtime`)

**Headless playback for Node.js and CLI:**

```bash
npm install @chorono/runtime
```

See [npm package](https://www.npmjs.com/package/@chorono/runtime) for latest version.

**Features:**
- **Headless ChronoPlayer** — Standalone animation playback (no UI)
- **Server-side rendering** — Render frames to PNG/WebP for video generation
- **CLI tool** — Export scenes to MP4, GIF, or frame sequences
- **Full Scene API** — Manipulate scenes programmatically
- **Event system** — Listen to animation events

### Android SDK (`chorono-android`)

**Native animation playback on Android:**

```kotlin
// Gradle
dependencies {
    implementation 'io.chorono:chorono-android:1.0.0'
}

// Usage
val player = ChronoPlayer(context)
player.loadScene(uri)  // File, Uri, or Stream
player.play()

// Listen to events
player.onEvent { event ->
    when(event) {
        is PlayEvent -> Log.d("Chorono", "Playing")
        is CompleteEvent -> Log.d("Chorono", "Finished")
    }
}

// Control playback
player.pause()
player.seek(2000)  // ms
player.setPlaybackRate(1.5)
```

**Features:**
- **Native Canvas rendering** — Android Canvas API (CPU) + OpenGL ES 3.0 (GPU particles optional)
- **Efficient** — Frame-skipping on low-end devices, adaptive quality
- **Kotlin-first API** — Coroutines support, lifecycle-aware
- **File & Network** — Load from assets, Uri, InputStream
- **Scene composition** — Merge multiple scenes, layer visibility control
- **Event forwarding** — Animation events to app logic

### More Platforms (Coming Soon)

| Repository | Platform | Language/Framework |
|------------|----------|--------------------|
| [`chorono-ios-sdk`](https://github.com/codie1982/chorono-ios-sdk) | iOS / macOS | Swift |
| [`chorono-macos`](https://github.com/codie1982/chorono-macos) | macOS native | Swift |
| [`chorono-flutter`](https://github.com/codie1982/chorono-flutter) | iOS + Android | Flutter/Dart |
| [`chorono-react-native`](https://github.com/codie1982/chorono-react-native) | iOS + Android | React Native |
| [`chorono-kmp`](https://github.com/codie1982/chorono-kmp) | iOS + Android | Kotlin Multiplatform |
| [`chorono-desktop`](https://github.com/codie1982/chorono-desktop) | Desktop player prototype | C++ / SDL2 |
| [Chorono Editor v0.6.0 desktop plan](docs/tr/plans/v0.6.0-master-plan.md) | Desktop editor (planned) | Electron |
| [`chorono-qt`](https://github.com/codie1982/chorono-qt) | Embedded / Desktop | Qt / C++ |
| [`chorono-python`](https://github.com/codie1982/chorono-python) | Server / scripting | Python |
| [`chorono-node`](https://github.com/codie1982/chorono-node) | Server / CLI | Node.js |
| [`chorono-embed`](https://github.com/codie1982/chorono-embed) | Lightweight embed | Vanilla JS |
| [`chorono-wechat`](https://github.com/codie1982/chorono-wechat) | WeChat Mini Program | JS |
| [`chorono-tizen`](https://github.com/codie1982/chorono-tizen) | Samsung Smart TV | Tizen JS |
| [`chorono-webos`](https://github.com/codie1982/chorono-webos) | LG Smart TV | webOS JS |
| [`chorono-harmony`](https://github.com/codie1982/chorono-harmony) | Huawei devices | HarmonyOS |
| [`chorono-core`](https://github.com/codie1982/chorono-core) | Cross-platform engine | C++ |
| [`chorono-gpu`](https://github.com/codie1982/chorono-gpu) | GPU rendering module | WGSL / GLSL |
| [`chorono-runtime`](https://github.com/codie1982/chorono-runtime) | Headless playback | TypeScript |

### MCP Server (`chorono-mcp`)

Run `npm run desktop:build` to package the macOS editor. Local build retention keeps the newest successful Electron app across worktrees. A failed build keeps the last successful app available. Project files, test profiles, and smoke reports stay in place, including files next to the app under `CHORONO_DESKTOP_OUTPUT_ROOT`.

From v0.6.3, MCP runs exclusively in Chorono Desktop. The browser editor has no MCP controls and returns HTTP 404 for `/api/mcp`. To connect, use **MCP → Connect this editor** in Electron and configure the local STDIO client for port `47640` and the app profile. See [desktop MCP setup](skills/chorono-setup/SKILL.md#connect-a-local-mcp-client-to-electron) for the client settings.

The local MCP server is implemented in this repository. It connects Claude Desktop, Claude Code and Codex to the actual editor, with isolated QuickJS scripting, multi-timeline control, PNG previews, portable project persistence and the native ActionRegistry tools.

Build the local bridge with `npm run mcp:build` and connect it to Electron using the [desktop MCP setup](skills/chorono-setup/SKILL.md#connect-a-local-mcp-client-to-electron). The [CLI](packages/cli/README.md) creates one `chorono-desktop` entry for a fresh client and reports conflicting entries for review. Check `list_sessions` after pairing. For each scene request, use `get_scene` to see the current document and selection. See [collaborative editing](skills/chorono/references/collaborative-editing.md) for detecting changes across reads.

For isolated testing, set `CHORONO_DESKTOP_OUTPUT_ROOT` to a new absolute directory, then run `npm run desktop:build -- --preserve-other-builds` and `npm run desktop:smoke -- --mcp` with that same environment. The smoke test pairs an isolated profile and checks a disposable scene. Run `node scripts/mcp/web-disabled.mjs` after a web production build or use `--dev` for development. Keep these Next processes and builds sequential.

**Claude Desktop, Cursor, VS Code Copilot integration:**

- **Native tools** — Layer, keyframe, path, spline, particle, parameter and state-machine actions
- **Live scene** — Tools read and mutate a connected editor session with revision checks and undo/redo
- **Isolated scripting** — QuickJS memory/time limits, atomic edits and commit-without-replay plans
- **Multiple animations** — Explicit timelines, modifiers, controllers, preview isolation and runtime controls
- **Persistence** — Portable scene JSON with embedded local media, runtime JSON, SVG and image sequence exports

For code-driven scene design, scripts can read a complete detached `scene.snapshot()`, inspect `layer.data` / `layer.get(path)`, and preserve nested settings with `layer.patch(...)`. Script-selected timelines also govern clone/array animation copies. Existing state machines, parameters, bindings, triggers and wires can be edited without rebuilding the scene. Native audio clip helpers share the editor's trim/split/gain commands. Animated layer data is applied before rendering, including particles, repeaters, shape geometry, typography, effects and masks. The MCP catalog also exposes native 3D Model and Animation commands for supported project, object, mesh, rig and clip operations. See the [scripting guide](docs/en/scripting.md) ([Türkçe](docs/tr/scripting.md)) for actual APIs, typed values, limits and the dry-run/commit workflow.

---

### Environment Setup (Optional — AI Features)

Provider keys are for the editor's built-in AI panel. The external Claude/Codex MCP workflow above uses the model client and needs no provider key in the editor.

```env
ANTHROPIC_API_KEY=sk-...
OPENAI_API_KEY=sk-...
```

## 📖 Architecture

### Core Data Model
```
ChronoScene → Layer → Timeline → Track → Keyframe
```

### GPU Subsystem
```
src/lib/render/gpu/
├── GPUCapabilities.ts                  # WebGL2/WebGL1 + extension detection (SSR-safe)
├── GPUCompositor.ts                    # Identity-transform blend & blit to 2D canvas
├── GPUEvents.ts                        # Shared typed event emitter base
├── particles/
│   ├── ParticleGPUBackend.ts           # Abstract backend
│   ├── WebGLInstancedQuadBackend.ts    # Instanced-quad particle renderer
│   ├── WebGLParticleShader.ts          # 9-shape SDF shaders (WebGL2/1)
│   └── ParticleBufferPacker.ts         # Per-frame instance staging buffer
└── effects/
    ├── GPUEffectShaders.ts             # Blur + motion-blur GLSL
    ├── GPUImageEffects.ts              # Separable Gaussian blur engine
    └── GPUMotionBlur.ts                # Accumulation motion-blur engine

src/lib/render/renderMotionBlurAccumulated.ts   # Motion-blur orchestration
```

### Key Modules
- **`src/lib/core/`** — Data model (Layer, Timeline, ChronoScene)
- **`src/lib/editor/`** — Commands and state management
- **`src/lib/ai/`** — AI integration (ActionRegistry, AgentLoop)
- **`src/lib/render/`** — Canvas + GPU rendering pipeline
- **`src/components/`** — UI panels and canvas

## 🧪 Testing

```bash
npm test                 # Vitest suites under src/
npm run test:coverage    # Vitest with V8 coverage for selected editor modules
npm run coverage:check   # Compare coverage/coverage-summary.json with the measured baseline
node scripts/qa/editor-sensitivity.mjs  # Inject three regressions in isolated Vitest processes
npm run test:watch       # Rerun affected Vitest suites on changes
npm run desktop:test     # Node tests for desktop services and project storage
npm run branch:test      # Git branch guard
npm run cli:build        # Prepare the bundled CLI skills
npm run cli:test         # CLI and skill installation
```

The desktop service tests use temporary files and a loopback callback. To test a packaged macOS ARM64 editor, build the MCP server and keep the same `CHORONO_DESKTOP_OUTPUT_ROOT` used for the desktop build. Run `npm run desktop:regression -- 01 02` for legacy curves, `npm run desktop:regression -- 30 31 32` for startup and recovery, or `npm run desktop:regression` for all 32 workflows. Each case opens its own disposable profile. Reports go to `build/regression` or `CHORONO_QA_REPORT`. The [test plan and acceptance criteria (Turkish)](docs/tr/plans/v0.6.3-editor-test-plan.md) describe the fixture, CI schedule and coverage limits. The CI-only Render adapter supports editor startup and reports no offline formats. Use the full Render build for release validation.

## 🛠️ Development

Follow the [desktop build instructions](#build-the-desktop-app-from-source) to package Electron. Run `npm test`, `npm run mcp:build` and `npm run build` before integrating changes.

### Code Style
- OOP with abstract base classes
- Private properties + getter/setters
- Event emission for all new classes
- Self-documenting code (minimal comments)

---

## 📚 Documentation

Browse the [documentation index](docs/README.md) for the full guide list.

| Guide | English | Türkçe |
| --- | --- | --- |
| Desktop installation and MCP connection | [Desktop setup](skills/chorono-setup/SKILL.md#launch-the-desktop-editor) | [Sürüm ve kurulum](docs/tr/releases/v0.6.0.md) |
| Skill structure, installation and updates | [Agent skills](docs/en/agent-skills.md) | [Ajan skill'leri](docs/tr/agent-skills.md) |
| Connection and installation problems | [Troubleshooting](docs/en/troubleshooting.md) | [Sorun giderme](docs/tr/troubleshooting.md) |
| First animation in the editor | [Getting started](docs/en/getting-started.md) | [Başlangıç](docs/tr/getting-started.md) |
| JavaScript scene authoring | [Scripting](docs/en/scripting.md) | [Betik yazımı](docs/tr/scripting.md) |

Technical references: [MCP tools and limits](docs/tr/mcp.md), [CLI and skill distribution](docs/tr/skills.md), and [CLI package](packages/cli/README.md).

## Development plans

See the [3D production roadmap](docs/tr/production-3d-roadmap.md) for modeling, animation and output, and the [v0.6.0 Simulation Studio plan](docs/tr/plans/v0.6.0-simulation-studio-build-plan.md) for particle Bake and Render.

## Support

- **Install and connect:** See [desktop setup](skills/chorono-setup/SKILL.md#launch-the-desktop-editor) and the [Turkish release notes](docs/tr/releases/v0.6.0.md).
- **Resolve setup or MCP problems:** Check [troubleshooting](docs/en/troubleshooting.md) ([Türkçe](docs/tr/troubleshooting.md)).
- **Ask a question, report a bug or suggest a feature:** [Search existing issues](https://github.com/codie1982/chorono-editor/issues) or [open a new issue](https://github.com/codie1982/chorono-editor/issues/new).
- **Share your first-run experience:** Use the [first-animation feedback form](https://github.com/codie1982/chorono-editor/issues/new?template=first-animation-feedback.yml).
- **Share your work or discuss workflows:** Visit [Chorono Discussions](https://github.com/codie1982/chorono-editor/discussions).
- **Report a security issue privately:** Follow the [security policy](SECURITY.md).

For installation or animation problems, include your operating system, Node.js version, agent client, steps to reproduce, and the expected and actual behavior. If relevant, include the output of `npm run chorono -- doctor`. Remove API keys, tokens and other private information before sharing logs or project files.

## 🤝 Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, validation commands and the PR process. Please follow our [Code of Conduct](CODE_OF_CONDUCT.md).

Use the [bug report](https://github.com/codie1982/chorono-editor/issues/new?template=bug_report.yml), [feature request](https://github.com/codie1982/chorono-editor/issues/new?template=feature_request.yml) or [first animation feedback](https://github.com/codie1982/chorono-editor/issues/new?template=first-animation-feedback.yml) form. The required **Tests and builds** check must pass before changes can merge into `main`.

## 📄 License

MIT License

---

**Made with ❤️ by the Chorono team**  
**One platform. Every screen. Every creative tool.**
