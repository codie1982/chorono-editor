# Changelog

## [0.6.4] — 2026-12-30

- Reduce contour shimmer on moving hair, shoulders and soft surfaces in Linear Toon. Stabilize face shadows and local lighting between frames.
- Use HDR environment lighting and glossy indirect reflections in Desktop CPU PBR. Adjust adaptive sampling, allocate extra samples to glossy surfaces and inspect light contributions separately.
- Reduce isolated bright pixels and filter the full frame with Open Image Denoise on supported builds. Temporal denoising reuses frames within a shot at up to 2048 pixels per axis.
- Bind weighted face helpers to existing mesh vertices. Connect your own sliders and buttons through Wire Parameters.
- Aim both eyes at one Point with Look At. Adjust rotation limits, preserve individual offsets and animate link weights.
- Edit skin weights on an imported skeleton, ease into foot contacts and transfer a joint attachment between two bones.

[Turkish release notes](docs/tr/releases/v0.6.4.md) · [Scope and verification](docs/tr/plans/v0.6.4-yayin-plani.md)

## [0.6.3] — 2026-12-19

- Start on Home with playback paused. Resume the previous workspace explicitly or open a recent folder.
- Browse news and featured examples as a guest. Sign in to see Hub quota, projects, assets and saved examples.
- Create image, 2D and 3D documents in one folder project. Close the active project from Home, the header or File. Save, discard or cancel when changes are pending.
- Save edits to the same image asset, use Save As for a copy and preserve independent image drafts when switching modes.
- Record document kind, editor version and opening target in editable Chorono JSON. Route older files by their contents.
- Open 2D editing on Scene Explorer, keep gradient controls within the panel and access Mesh2D conversion from the context menu.
- Pair MCP with Chorono Desktop and read the current scene before editing. Recover missing key IDs in legacy curve projects.
- Skip unnecessary Hub vault checks during guest startup. Verify ZIP delivery support in packaged Render resources.
- Review Hub downloads by file, size and destination before approving them. Track progress in the background or sign in with a different account.
- Verify temporary project and scene files before replacing the saved copy on desktop. Compare recovered drafts with disk or save them to a separate folder.
- Navigate Home with breadcrumbs and a Back button. Find Clone, Array and Mirror under Tools. Search Settings and customize menu icons and graphics preferences.
- Scale and rotate selections around individual pivots with Local axes. Animate gradient stops, identify keys on the current frame and edit formulas with searchable FX examples.
- Adjust particle scale and emission area separately. Open Particle Graph in its own window and switch back to the analytical emitter without losing the graph.
- Draw corner and Bézier points, edit Path Stroke from either appearance panel and follow an existing path with independent X and Y offsets. Convert text to a spline in place.
- Manage helpers in Scene Explorer, edit dimensions on the canvas and snap to geometry. Tangent construction now recognizes Circle layers in the editor, MCP and scripts.
- Add Mesh2D vertices and connect edges with a specified number of cuts. Edit UV Map and FFD settings below the modifier list.
- Select a scene camera in 3D Preview to lock the 2D box to render dimensions. Run Quick Render on desktop or reuse a saved frame. Perspective restores the free size.
- Report `EMPTY_SCENE` for documents with no layers, including helper-only projects. The warning allows saving and exporting.
- Use a transparent 3D render sequence with alpha coverage inside a 2D scene. Adjust Toon materials, render passes and the output layer stack in Desktop.
- Export PNG sequences or choose MP4 and MOV with H.264 or H.265, or WebM with VP9. Mix a selected audio range and transfer large desktop movies one frame at a time.
- Use the same delivery profiles with the Desktop MCP server. Script edits remain separate from file output.
- Search owned Hub projects, assets and Help topics. Respect account changes, cloud deletions, sync quotas and separate usage preferences.
- Manage 3D scenes, project dependencies and collections. Edit timing, markers, motion blur and reviewed expression bakes.
- Dock the 2D and 3D export windows independently. Save frames for repair or stream a 2D movie directly to the encoder.
- Choose render passes before capture, refocus retained depth, send color and masks to Image Editor and deliver separate layer files with a manifest.
- Paint image and texture masks, edit sprite timing, inspect UVs, bake texture maps and simplify meshes with source and UV checks.
- Mix character clips, edit skin weights and pose controls, project joints onto 2D layers and exchange character packages through Desktop MCP.
- Combine five editable 2D film effects with CPU Toon contours, directional face shadows, temporal stabilization, denoised diffuse light and animated point lights. WebGL2 Geometry Toon has a smaller feature set.
- Submit authenticated CPU render jobs from Web and Desktop, monitor progress and retrieve results from a compatible render server.
- Adapt desktop model budgets to RAM and available storage. Keep folder-backed models and render sequences with the complete project directory.
- Organize Desktop MCP discovery across common, motion, model and image tools. Game tools remain out of scope.
- Save a project copy with folder-backed meshes and sequence frames. Unchanged frame references are checked in batches. Missing or modified files block the save.
- Keep authored directional light IDs in frozen character poses. Use Rig → Pose to open a character package or duplicate a character.
- Restore the parent and order when undoing legacy layer moves. Prevent those moves from parenting a 2.5D camera.
- Open Help → What’s New for the release notes. On Desktop, the editor starts on Home.
- Include the remote media folder when synchronizing verified render frames from a project without a local Other folder. Restore the native frame path on a reviewed download.
- Use local WebGL2 Linear Toon for per-slot ramps, cast and receive permissions, directional face masks, paint and regional ink. Use CPU for diagnostic views and Diffuse GI planes.

Desktop builds use the tested Render source with a Windows SDK header fix. WebGL2 Toon can capture transparent backgrounds through the native viewport. CPU and GPU share a texture budget based on RAM.

Fine contour stability, CPU/GPU lighting differences and dense hand geometry still need visual review. Multi-bounce WebGPU lighting remains experimental.

[Türkçe sürüm notları](docs/tr/releases/v0.6.3.md)

## [0.6.2] — 2026-12-13

- Browse example collections on Home, save a private copy of an editable example, and open it from My library.
- Sign in through Chorono Web and sync project asset folders and files with Hub.
- Open published examples from a web link. Usage events respect your analytics preference.
- Windows x64 ZIP and Ubuntu x64 DEB.

[Release notes](https://www.chorono.com/blog/chorono-editor-0-6-2-release-notes) · [Türkçe](docs/tr/releases/v0.6.2.md)

## [0.6.0]

- Electron desktop editor for macOS on Apple silicon, with local project files and bundled Chorono Render.
- Native 3D Model and Animation workspaces, 3D particle Bake, camera sequences, render jobs, and export.
- Native 3D model and animation authoring through MCP.

[Release notes](docs/releases/v0.6.0.md) · [Türkçe](docs/tr/releases/v0.6.0.md)

## [0.4.0] — 2026-11-17

Added editable spline modeling and restored 2D precision workflows.

- Offset/Outline creates independent parallel contours and bands; Chamfer/Fillet trims selected corners. A Spline Modeling panel provides Preview, Apply and Cancel with one-step Undo, stale-source checks and animation conflict rejection.
- Matching `layer.spline` scripting/MCP calls reuse the modeling geometry and return a sibling layer ID for Offset/Outline.
- Selection-based Agent handoff copies a short-lived MCP focus prompt without changing scene authorization.
- Unified Snap/Grid controls, independent Rotate/Scale settings, Shortcuts window, Motion Keys dock and corrected 2D move/resize/rotate feedback.
- Existing editable spline storage/render paths are reused. Curved edges are sampled; curved Fillet uses a tangent cubic approximation. Other reported Point/Edge/Object, Boolean and topology workflows are outside this release claim.

[Release notes](docs/releases/v0.4.0.md) · [Türkçe](docs/tr/releases/v0.4.0.md) · [Validation and limitations](docs/releases/v0.4.0-validation.md)

## [0.3.0] — 2026-11-12

Completed pre-3D editing and agent collaboration workflows.

- Pivot/selection/pointer-release fixes, viewport motion-key editing, safe animated
  subtree drag-copy and multi-selection Array with preview/Apply/Cancel/one undo.
- Editable neighbor gaps, persistent ruler guides, off-artboard outlines and
  synchronized Pan controls; grouped toolbar and contextual spline tools.
- Shared hierarchy, explicit Timeline reveal/isolation, Set Key, batch key editing,
  transport navigation and procedural curve preview/bake.
- Typed live property expressions, saved formulas, Calculate once and explicit
  fallback/convert/bake flows with shared evaluation/output contracts.
- Local autosave/session recovery and bounded persisted Undo/Redo by session ID;
  updated startup demo and 58 contextual documentation targets.
- Mandatory fresh scene reads and revision/read-token authorization for MCP edits,
  human/agent field provenance, compatible aliases and typed tool documentation.
- Consented anonymous diagnostic summaries, receiver/storage/version checks and
  grouped issue management with status and repeat counts.
- Preserved current main MCP metadata while retaining newer typed-key/source-guard
  semantics; documented capabilities and deferred 3D/export/CFX work explicitly.

[Release notes](docs/releases/v0.3.0.md) ·
[Türkçe](docs/tr/releases/v0.3.0.md) ·
[Validation and limitations](docs/releases/v0.3.0-validation.md)

## [0.2.0] — 2026-11-08

Chorono's large-scene optimization and resource-lifecycle release. Includes the
editor, scripting/audio/spline improvements and technical documentation developed
since the initial source release.

- Indexed scene relationships and tracks; dependency-safe viewport culling,
  bounded static-group LOD, reused scratch surfaces and mask/effect ROI.
- Shared resource budgets, bounded preparation queues, demand-driven image/video/
  audio/font residency, source URL ownership and explicit cleanup/cancellation.
- Bounded import, decode and output pipelines, including actual-consumption
  ownership for downloads, clipboard, persistence and MCP responses.
- Virtualized layer/timeline/dope-sheet/asset views and dense keyframe glyphs.
- Fixed Solo-parent descendant visibility in Timeline and Scene Explorer;
  added recursive expand/collapse/show/hide commands with atomic visibility undo.
- English Resources & Performance panel and an event-driven Last draw/Heap
  viewport indicator; fixed paused monitors retaining previous project graphs.
- Expanded editable scripting handles, native audio controls, spline editing,
  independent timeline behavior and rendering/runtime regression coverage.
- Updated onboarding, editable examples, agent skills, roadmap and maintainer docs.

Read the [full release notes](docs/releases/v0.2.0.md),
[Türkçe sürüm notları](docs/tr/releases/v0.2.0.md) and
[validation report](docs/releases/v0.2.0-validation.md) for scope and limitations.

## [0.1.0] — 2026-11-08

Initial GitHub source pre-release: local-first 2D editor, MCP authoring workflow,
CLI lifecycle, bundled skills, editable example and English/Turkish setup guides.

[0.2.0]: https://github.com/codie1982/chorono-editor/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/codie1982/chorono-editor/releases/tag/v0.1.0

[0.3.0]: https://github.com/codie1982/chorono-editor/compare/v0.2.0...v0.3.0
[0.4.0]: https://github.com/codie1982/chorono-editor/compare/v0.3.0...v0.4.0
