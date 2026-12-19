'use client'

import { useEffect, useRef, useState } from 'react'
import { documentationPages, documentationUrl, type DocumentationTopic } from '@/components/help/documentation'
import { release060PlanHelp } from '@/components/help/release060PlanHelp'
import { docsQueryLimit, isDocumentationPath } from '@/lib/editor/docs/search'
import { usePublishedGuides } from './usePublishedGuides'
import { makeRegistry } from '@/components/dock/registry'
import { DockPanelWindowPortals, useDockPanelWindows } from './DockPanelWindows'

const guides: Partial<Record<DocumentationTopic, string>> = {
  'editor/projects': 'Open a portable Chorono JSON project from File. Use Save Scene JSON to save a shareable copy. Local recovery restores your current editing session and a bounded Undo history.',
  'editor/canvas/tools': 'Use the right tool rail or the Tools menu to select a tool. In 2D Graphics, Layers and Properties stay beside the canvas while the timeline is available from Window.',
  'editor/timeline': 'Open the Timeline in 2D Graphics. Select a layer and place the playhead at the time you want before adding a key. The active timeline determines where keys are added.',
  'editor/state-machines/wires': 'Choose Wires → + New Wire or right-click an eligible Timeline channel and choose Wire This Parameter…. Pick a source and a layer target. Try source * 3 for a numeric input or source for a color. Check the preview and choose Create Wire.',
  'editor/state-machines/wires#find-supported-channels': 'Switch to Perspective for spatial Wires. Pick 2.5D Z, spline point or Bézier handle coordinates, modifier and UV Map settings, or effect slot numbers and colors. The picker uses the IDs of existing points, handles and slots.',
  'editor/state-machines/wires#drive-a-visual-wire-from-a-state-machine': 'Use a scene parameter as the source and a layer property as the target. In the State Machine, use a guard to route the transition and a setParam action to change the source. Run the event in Preview and check the target.',
  'editor/state-machines/wires#wire-a-2d-particle-graph': 'Choose an unconnected numeric node input such as emission rate. Wire it from a saved scene parameter default or an independent numeric Timeline channel. Preview, seek and Bake sample at fixed steps. Re-bake after a source or Wire change.',
  'editor/state-machines/wires#discover-channels-with-mcp-and-sceneapi': 'Use MCP list_wire_parameters or QuickJS scene.wireParameters() to discover the same typed paths. Pass the returned IDs and property paths to add_parameter_wire or scene.wire(). For MCP edits, read get_scene for the current revision and read token.',
  'editor/state-machines/wires#save-and-export-wired-scenes': 'Save editable Scene JSON to keep the Wire. Raster output evaluates it as preview does. Lean Runtime JSON rejects live modifier Wires. For typed Web Player JSON Wires, check player support for typed-wire-properties-v1.',
  'editor/preview': 'Use the viewport preview in 2D Graphics to test the active composition.',
  'editor/desktop': 'Open Home for recent projects. Use File to open a folder, save the project or record a version. Open independent 3D scenes from the Project panel.',
  'editor/desktop#render-a-2d-composition': 'In 2D Graphics, open File → Export… and select Render to choose an image or video. Use the PNG sequence fallback if integrated MP4 encoding is unavailable.',
  'editor/3d': 'Open 3D Modeling & Animation and choose File → New 3D Viewport…, or open a GLB or embedded glTF. Apply edits and save the project from File.',
  'editor/3d#use-3d-inside-a-2d-composition': 'Select a 3D layer in 2D Graphics and open Window → 3D Preview. Choose a camera, image or video to lock the box to its source resolution. Choose Perspective or a face view to restore the free size. Double-click the box to edit the 3D scene.',
  'editor/3d/modeling': 'Add a primitive, then select it in Scene Explorer or the viewport. Use Inspector for exact transforms and Viewport settings to split the view.',
  'editor/3d/modeling#select-mesh-components': 'In Edit Mesh, use Grow Selection, Shrink Selection or Invert Selection. In Vertex mode, select edges or faces by vertex with Any or All matching. In Face mode, select faces by angle. Toggle Ignore Backfacing independently of X-Ray selection.',
  'editor/3d/modeling#set-up-cameras-and-lights': 'Add a Camera or Light from the viewport. Use Viewport settings → Use view for output to frame the shot, or choose a camera in Render.',
  'editor/3d/uv': 'Open UVW Map → UV Layout. Select a primitive or imported mesh and choose a UV channel. Select faces, preview a projection or unwrap, then apply it in UV Layout.',
  'editor/3d/uv#check-and-pack-the-layout': 'Check overlap, stretch and texel density in UV Quality. In Pack UV Islands, choose tiles and padding, then preview the pack before applying it.',
  'editor/3d/texture': 'In UVW Map, expand Texture Set and bake tools. Choose a material assignment and create a Texture Set. Pick a UV channel, map and tile. Add a Paint Layer and paint in Texture Preview or on the model.',
  'editor/3d/texture#reproject-a-texture-to-another-uv-channel': 'Choose Base Color or a normal map on the base tile, select a destination UV channel and preview the reprojected copy before applying it.',
  'editor/3d/texture#bake-normal-and-ao-maps': 'Select the low-mesh assignment and destination tile. Choose a high mesh under Texture Bake, check the cage, then preview and apply a normal or AO map.',
  'editor/3d/material': 'Select an object or material slot and choose Add Node in Material Graph. Connect compatible ports and edit the selected node in Node Properties. Use Assign Material to apply a material to selected objects.',
  'editor/3d/animation': 'Open Animation and choose + Clip. Select a channel and set keys at two times, then inspect the move in Timeline, Dope Sheet or Curve Editor.',
  'editor/3d/animation#draw-and-bind-a-3d-skeleton': 'Open IK / Rig and choose Add Bone in Manual skeleton. Place the joints in the viewport and press Enter. Use Link Model to pick an editable mesh, then try Bend active bone in Native rig.',
  'editor/3d/animation#test-an-imported-rig': 'Open IK / Rig and choose a bone in Skeleton to test FK or IK. Use Face Rig for imported blend shapes and Reset test pose to clear the preview.',
  'editor/3d/render': 'Choose a camera, frame size and range. Pick a model in Scene Explorer and choose Selected model · transparent with CPU · Embree to render a cutout.',
  'editor/3d/render#set-a-render-camera': 'In Render → Scene View, choose a Render camera and frame size. Click its thumbnail to restore the saved framing. With the viewport focused, C opens the selected camera or camera list and Shift+C creates a camera from the view. Change the bindings in Settings → Shortcuts.',
  'editor/3d/render#preview-and-render-a-camera-sequence': 'In Range → Source range, choose Camera sequence. Set each shot camera and source frame range, then Play sequence or use the preview slider. Choose Exit preview to return to the previous view, or Render camera sequence to queue the shots as one job.',
  'editor/3d/render#manage-render-output-and-temporary-files': 'Read the images total for the selected jobs and Temporary files for the queue. Use a tile’s Trash button or Move selected to Trash. Finish or cancel active jobs and remove any Export timeline clips that use the output first.',
  'editor/3d/render#review-render-jobs-and-export': 'Open Render View → Render Queue. Shift-click or use Shift+Arrow for a range, or Command/Ctrl-click for individual jobs. Compare the first completed frames side by side. Select one job and choose Open Export to deliver it.',
  'editor/3d/render#render-a-3d-layer-through-mcp': 'From a connected editor, start a 3D render job for a layer and time. Use the returned job ID to read progress or cancel on the same connection.',
  'editor/3d/helpers': 'Find quick starts for 3D particle systems, emitters, colliders, exact particle IDs and Jobs & Bake.',
  'editor/3d/helpers#create-and-switch-particle-systems': 'Open 3D Modeling, open a scene and choose Simulation. Select Create Particle System in Particle Graph. Each system has its own tab, graph and Inspector settings.',
  'editor/3d/helpers#place-a-3d-particle-emitter': 'Choose Add Source in Particle Graph to add Continuous Emission or Burst Emission. In Node Settings, choose Point, Object, Surface or Volume. Select the viewport marker and move it along X, Y or Z.',
  'editor/3d/helpers#set-up-3d-particle-collisions': 'Add a native box, sphere or plane. Enable it in Simulation → System Settings → Colliders and connect Query Collision and Resolve Collision in Particle Graph. A plane is infinite.',
  'editor/3d/helpers#inspect-a-particle-and-its-contacts': 'Pause on a tick, open Inspect Particles and enter the Exact ID as displayed. Record a tick range with Record & Export to inspect earlier hits or export JSON or CSV.',
  'editor/3d/helpers#bake-and-render-3d-particle-playback': 'Select Bake in the Simulation Inspector, set the first and last ticks, then choose Prepare Bake. Preview the candidate in Jobs & Bake, choose Apply playback, and save the project. Bake the physics ticks used by the source range of each camera shot.',
  'editor/3d/simulation': 'Open Simulation. Choose Create Particle System in Particle Graph, then select its tab. Use Add Source to add another emitter to that system.',
  'editor/3d/simulation#place-an-emitter-in-the-viewport': 'In Node Settings, choose Point, Object, Surface or Volume. Pick in the viewport, then select the emitter marker to move it.',
  'editor/3d/simulation#inspect-a-particle-and-its-contacts': 'Pause, open Inspect Particles and enter the exact decimal ID. Record a tick range to read a particle’s hit history.',
  'editor/3d/simulation#record-a-tick-range-and-export-data': 'In Record & Export, start recording and play or step through the desired tick range. Stop, then view recorded ticks or export JSON or CSV.',
  'editor/layers/particles/graph': 'Select a Particle Emitter and choose Open Particle Graph. Create and activate a graph or activate a saved graph. Connect emission, motion and output, then preview and apply the bake for Timeline playback.',
  'editor/layers/particles/graph#build-a-grid-that-responds-to-a-target': 'Use Grid on a 2D Emit Burst node. Add Distance to Point before Particle Output, then bind a Point Helper or 2D Target and set the visual scale range.',
  'editor/layers/particles/nodes': 'Find emission, state, forces, selection, collision, event, data and output nodes. Use Inputs and Outputs to check a port’s type, unit and space.',
  'editor/canvas/viewport-helpers': 'Open Tools → Viewport Helpers…. Pick Point, Distance, Ground, Wind or another tool, follow the viewport prompts, and adjust saved helpers in the dock.',
  'editor/desktop/2d-authoring': 'Open 2D Graphics. Use Window for dock panels, the view menu for Perspective, and Timeline for Manual, Auto and REC.',
  'editor/desktop/2d-authoring#edit-a-spline-and-its-modifier-stack': 'Open Edit & Modifiers. Edit Spline · Source changes the underlying points. Select a modifier to adjust its result and use Collapse stack to commit the geometry.',
  'editor/canvas/mesh2d#skin-the-mesh-and-add-a-dynamic-mask': 'Map the image to the rest mesh, set bones and weights in Mesh Skin, then use Dynamic Mesh for a UV mask driven by an object or recorded particles.',
  'editor/physics': 'In Physics → Rigid, create a Physics Scene. Use Add Body to assign dynamic, static or kinematic roles, then preview and apply a bake.',
  'editor/physics/calculations': 'Use Pixels per metre to set scene scale, Solver step for the calculation interval and Bake samples for playback. In Bodies, use Density or Mass and check both collision masks.',
  'editor/physics/liquid': 'In Physics → Liquid, add a source and put the emitter and optional drain inside the container. Set spacing, density and iterations. Preview the counts and use Apply Liquid Bake.',
  'editor/physics/liquid#turn-particles-into-a-metaball-surface': 'In Liquid → Appearance, enable Metaball surface after applying a bake. Adjust Surface radius and Iso threshold, then set Viewport cell and Final cell for different drawing quality.',
  'editor/layers/particles/graph#tune-particle-physics-and-limits': 'Open Physics settings and seed and set scale, stepHz and solver capacity. In Node properties, set velocity, lifetime and collision radius, then validate the graph.',
  'editor/layers/particles/graph#inspect-and-measure-a-particle': 'Pause and enter an Exact ID. Pick a Measurement target for clearance and intersection. Record completed ticks for event and contact export.',
  'editor/canvas/viewport-helpers#add-a-field-or-collider': 'Place a Ground box or link a Collider to a layer. Draw a Gravity or Wind arrow and set magnitude, direction and influence radius. Enable the helper under Fields & Colliders.',
  'editor/physics#simulate-rope-and-cloth': 'Open Physics. Draw Rope endpoints in the viewport or add a selected Mesh2D in Cloth. Set pins and shared environment, then preview and apply a bake.',
  'editor/physics#simulate-liquid-and-metaballs': 'In Physics → Liquid, set up the emitter and container. Preview the solve, then adjust the Metaball surface threshold and quality.',
  'editor/physics#simulate-smoke-and-flame': 'In Physics → Smoke, define the domain and emitter. Set density and temperature, or enable combustion and set fuel and ignition. Preview before applying a bake.',
  'editor/destruction': 'Choose a source and pattern in Destruction, preview the fragments, then apply them. Use Fracture Physics for timed or impact-driven playback.',
  'editor/desktop/texture-edit': 'Open a linked image in Texture Edit. Add a paint or fill layer, set opacity and blend mode, and use Apply & return to update the project asset.',
  'editor/3d/export': 'Choose File → Export 3D file… and check the GLB material report for the current pose. Resolve blockers and choose Export GLB. Keep the project for editable source data.',
  'editor/3d/export#edit-rendered-clips-in-the-export-timeline': 'Add a completed still from Render Outputs to the timeline. It starts at 2 seconds, or 60 frames at 30 fps. Drag either edge or set Still duration (frames). Preview the result and choose Export composition….',
  'editor/3d/export#video-editor-roadmap': 'The standalone Video Editor is planned for v0.10.0. In v0.6.0, use the 3D Export timeline to assemble rendered images and sequences.',
  'export/editable-animation#exchange-lottie-json-and-dotlottie': 'Import Lottie JSON or .lottie through File → From File…. To export, choose a timeline in the matching format dialog and check the result in the receiving player.',
  'export/editable-animation#transfer-an-after-effects-composition': 'Select After Effects Project in File → Export… for the bridge and transfer package. Run the bridge in After Effects to import or export an editable composition.',
  'editor/layers/particles': 'Select a Particle Emitter layer and use Particle to set its preset, emission, lifetime and appearance.',
  'releases/0.6.0': 'Review the v0.6.0 desktop, 2D editing, particle, physics, 3D and export workflows and their acceptance status.',
}
const catalog = [
  ...(Object.keys(documentationPages) as DocumentationTopic[]).map(guide => ({
    id: guide, title: documentationPages[guide], quickStart: guides[guide], guide,
  })),
  ...release060PlanHelp.map(({ id, title, guide, quickStart }) => ({
    id, title: `v0.6.0 ${id} · ${title}`, quickStart, guide,
  })),
]

/** Search the published handbook alongside immediate local matches. A
 * manual selection wins over late results, even in a detached panel. */
export function DesktopHelperDocs({ open, onClose }: { open: boolean; onClose(): void }) {
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('editor/projects')
  const field = useRef<HTMLInputElement>(null)
  const windows = useDockPanelWindows('help', open)
  const detached = windows.openWindows.length > 0
  const search = usePublishedGuides(open, query)
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    return () => { if (previous?.isConnected) previous.focus() }
  }, [open])
  useEffect(() => { if (open) field.current?.focus() }, [open, detached])
  const keywords = query.trim().toLowerCase().split(/\s+/)
  const matches = catalog.filter(({ id, title, guide, quickStart }) => {
    const searchable = `${title} ${id} ${guide} ${quickStart ?? ''}`.toLowerCase()
    return keywords.every(term => searchable.includes(term))
  })
  const published = search.guides.filter(item => isDocumentationPath(item.href))
  const remote = published.find(item => item.href === selectedId)
  const local = matches.find(item => item.id === selectedId)
  const guide = remote ?? (local ? undefined : published[0])
  const topic = local ?? matches[0]
  const selected = guide?.href ?? topic?.id
  const status = search.loading ? 'Searching published guides…' : search.unavailable ? 'Online search unavailable. Showing local topics.'
    : published.length ? 'Published guides · ' + published.length : ''
  /** Keep Escape available to attached and detached panels. */
  const escape = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.stopPropagation(); onClose() }
  }
  const content = <div className="desktop-helper-content" onKeyDown={detached ? escape : undefined}>
    <label className="sr-only" htmlFor="helper-docs-search">Search Helper Docs</label>
    <input ref={field} id="helper-docs-search" type="search" value={query} maxLength={docsQueryLimit}
      onChange={event => { setQuery(event.target.value); setSelectedId('') }}
      placeholder="Search Helper Docs" className="desktop-helper-search" />
    {(guide || topic) && <div className="desktop-helper-article" key={selected}>
      {guide && <span className="desktop-helper-category">{guide.group}{guide.section && ' · ' + guide.title}</span>}
      <h3>{guide ? guide.section || guide.title : topic.title}</h3>
      {guide ? guide.text && <p>{guide.text}</p> : topic.quickStart && <p>{topic.quickStart}</p>}
      <a target="_blank" rel="noopener noreferrer" href={documentationUrl(guide?.href ?? topic.guide)}>Read full guide on chorono.com ↗</a>
    </div>}
    {(status || published.length || matches.length) ? <ul aria-label="Help topics">
      {status && <li className="desktop-helper-category" role="status">{status}</li>}
      {published.map(item => <li key={item.href}>
        <button type="button" aria-pressed={selected === item.href} onClick={() => setSelectedId(item.href)}>
          <span>{item.section || item.title}</span>
          <small>{item.section ? item.title : item.group}</small>
        </button>
      </li>)}
      {matches.length > 0 && query.trim() && <li className="desktop-helper-category">Local topics · {matches.length}</li>}
      {matches.map(({ id, title }) => <li key={id}>
        <button type="button" aria-pressed={selected === id} onClick={() => setSelectedId(id)}>{title}</button>
      </li>)}
      {!published.length && !matches.length && !search.loading && <li className="desktop-muted text-sm">No matching local topics.</li>}
    </ul> : <p role="status" className="desktop-muted text-sm">No matching guides.</p>}
  </div>
  const panel = { id: 'documentation', title: 'Helper Docs', render: () => content }

  if (!open) return null
  return <>
    {!detached && <aside className="desktop-helper-panel desktop-surface" aria-label="Helper Docs" onKeyDown={escape}>
      <header className="flex items-center justify-between gap-2 border-b border-[var(--desktop-line)] px-3 py-1">
        <h2 className="text-sm font-semibold">Helper Docs</h2>
        <div className="flex items-center">
          <button type="button" className="desktop-menu-trigger" onClick={() => windows.openWindow(panel)}>Open in Window</button>
          <button type="button" className="desktop-menu-trigger" aria-label="Close Helper Docs" onClick={onClose}>×</button>
        </div>
      </header>
      {content}
    </aside>}
    <DockPanelWindowPortals panels={windows} registry={makeRegistry([panel])} onDock={() => undefined} />
  </>
}
