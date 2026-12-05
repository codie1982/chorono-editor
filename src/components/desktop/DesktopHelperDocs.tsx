'use client'

import { useEffect, useRef, useState } from 'react'
import { documentationPages, documentationUrl, type DocumentationTopic } from '@/components/help/documentation'
import { makeRegistry } from '@/components/dock/registry'
import { DockPanelWindowPortals, useDockPanelWindows } from './DockPanelWindows'

const guides: Partial<Record<DocumentationTopic, string>> = {
  'editor/projects': 'Open a portable Chorono JSON project from File. Use Save Scene JSON to save a shareable copy. Local recovery restores your current editing session and a bounded Undo history.',
  'editor/canvas/tools': 'Use the right tool rail or the Tools menu to select a tool. In 2D Graphics, Layers and Properties stay beside the canvas while the timeline is available from Window.',
  'editor/timeline': 'Open the Timeline in 2D Graphics. Select a layer and place the playhead at the time you want before adding a key. The active timeline determines where keys are added.',
  'editor/preview': 'Use the viewport preview in 2D Graphics to test the active composition.',
  'editor/desktop': 'Open Home for recent projects. Use File to open a folder, save the project or record a version. Open independent 3D scenes from the Project panel.',
  'editor/desktop#render-a-2d-composition': 'In 2D Graphics, open File → Render… and choose an image or video. Use the PNG sequence fallback if integrated MP4 encoding is unavailable.',
  'editor/3d': 'Choose 3D Modeling → New 3D viewport, or open a GLB or embedded glTF. Apply edits and save the project from File.',
  'editor/3d#use-3d-inside-a-2d-composition': 'Import new 3D content in 3D Modeling. To edit an existing boxed 3D layer, double-click it in 2D Graphics. Use Properties → 3D box picture to select a camera, image or video.',
  'editor/3d/modeling': 'Add a primitive, then select it in Scene Explorer or the viewport. Use Inspector for exact transforms and Viewport settings to split the view.',
  'editor/3d/modeling#select-mesh-components': 'In Edit Mesh, use Grow Selection, Shrink Selection or Invert Selection. In Vertex mode, select edges or faces by vertex with Any or All matching. In Face mode, select faces by angle. Toggle Ignore Backfacing independently of X-Ray selection.',
  'editor/3d/modeling#set-up-cameras-and-lights': 'Add a Camera or Light from the viewport. Use Viewport settings → Use view for output to frame the shot, or choose a camera in Render.',
  'editor/3d/uv': 'Select a primitive or imported mesh and choose a UV channel. Select faces, preview a projection or unwrap, then apply it in UV Layout.',
  'editor/3d/uv#check-and-pack-the-layout': 'Check overlap, stretch and texel density in UV Quality. In Pack UV Islands, choose tiles and padding, then preview the pack before applying it.',
  'editor/3d/texture': 'Choose a material assignment and create a Texture Set. Pick a UV channel, map and tile. Add a Paint Layer and paint in Texture Preview or on the model.',
  'editor/3d/texture#reproject-a-texture-to-another-uv-channel': 'Choose Base Color or a normal map on the base tile, select a destination UV channel and preview the reprojected copy before applying it.',
  'editor/3d/texture#bake-normal-and-ao-maps': 'Select the low-mesh assignment and destination tile. Choose a high mesh under Texture Bake, check the cage, then preview and apply a normal or AO map.',
  'editor/3d/material': 'Select an object or material slot and choose Add Node in Material Graph. Connect compatible ports and edit the selected node in Node Properties. Use Assign Material to apply a material to selected objects.',
  'editor/3d/animation': 'Open Animation and choose + Clip. Select a channel and set keys at two times, then inspect the move in Timeline, Dope Sheet or Curve Editor.',
  'editor/3d/animation#test-an-imported-rig': 'Open Animation and choose a bone in Skeleton to test FK or IK. Use Face Rig for imported blend shapes and Reset test pose to clear the preview.',
  'editor/3d/render': 'Choose Image Render and select an output camera. When the local renderer is ready, set the image size and format and choose Render frame.',
  'editor/3d/render#render-a-3d-layer-through-mcp': 'From a connected editor, start a 3D render job for a layer and time. Use the returned job ID to read progress or cancel on the same connection.',
  'editor/3d/export': 'In Export, check the GLB material report for the current pose. Resolve blockers and choose Export GLB. Keep the project for editable source data.',
  'export/editable-animation#exchange-lottie-json-and-dotlottie': 'Import Lottie JSON or .lottie through File → From File…. To export, choose a timeline in the matching format dialog and check the result in the receiving player.',
  'export/editable-animation#transfer-an-after-effects-composition': 'Use File → After Effects Project… for the bridge and transfer package. Run the bridge in After Effects to import or export an editable composition.',
  'releases/0.6.0': 'Find the desktop, 3D and editable animation workflows implemented in the v0.6.0 development build, along with their release acceptance status.',
}
const catalog = Object.entries(documentationPages) as [DocumentationTopic, string][]

/** Search a bundled title/path index. Expanded topics show an offline quick
 * start when available and link to their canonical Chorono web guide. */
export function DesktopHelperDocs({ open, onClose }: { open: boolean; onClose(): void }) {
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState<DocumentationTopic>('editor/projects')
  const field = useRef<HTMLInputElement>(null)
  const windows = useDockPanelWindows('help', open)
  const detached = windows.openWindows.length > 0
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    return () => { if (previous?.isConnected) previous.focus() }
  }, [open])
  useEffect(() => { if (open && !detached) field.current?.focus() }, [open, detached])
  const keywords = query.trim().toLowerCase().split(/\s+/)
  const matches = catalog.filter(([id, title]) => {
    const searchable = `${title} ${id} ${guides[id] ?? ''}`.toLowerCase()
    return keywords.every(term => searchable.includes(term))
  })
  const content = <div className="desktop-helper-content">
    <label className="sr-only" htmlFor="helper-docs-search">Search Helper Docs</label>
    <input ref={field} id="helper-docs-search" type="search" value={query} onChange={event => setQuery(event.target.value)}
      placeholder="Search Helper Docs" className="desktop-helper-search" />
    <div className="desktop-helper-article">
      <h3>{documentationPages[topic]}</h3>
      {guides[topic] && <p>{guides[topic]}</p>}
      <a target="_blank" rel="noopener noreferrer" href={documentationUrl(topic)}>Read full guide on chorono.com ↗</a>
    </div>
    {matches.length ? <ul aria-label="Help topics">
      {matches.map(([id, title]) => <li key={id}>
        <button type="button" aria-pressed={topic === id} onClick={() => setTopic(id)}>{title}</button>
      </li>)}
    </ul> : <p role="status" className="desktop-muted text-sm">No matching guides.</p>}
  </div>
  const panel = { id: 'documentation', title: 'Helper Docs', render: () => content }

  if (!open) return null
  return <>
    {!detached && <aside className="desktop-helper-panel desktop-surface" aria-label="Helper Docs"
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose() } }}>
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
