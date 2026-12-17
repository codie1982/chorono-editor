import { helperCategories, helperLabels } from '@/lib/geometry/guides/ViewportMeasurement'

/**
 * The 41 user-facing tasks in the v0.6.0 2D plan (A1–G6).
 * IDs follow the plan and acceptance record. Each entry owns an offline
 * quick start and a canonical Chorono handbook route with a task heading.
 */
export const release060PlanHelp = [
  {
    id: 'A1',
    title: 'Dock layout, File menu and Toolbox',
    guide: 'editor/desktop/2d-authoring#manage-the-viewport-and-dock',
    quickStart: 'Drag a dock tab or the Toolbox handle to change the layout. Open Tools → Viewport Helpers… to restore the helper dock. Use File → Save Project or Export… and Timeline → + Layer. Drag inside an input to select its text.',
  },
  {
    id: 'A2',
    title: 'Quick Appearance, context menus and notifications',
    guide: 'editor/desktop/2d-authoring#move-and-reset-quick-appearance',
    quickStart: 'Drag the Quick Appearance header. Click X to close, or right-click X or press Home to return it to the layer. Reopen it from Show Quick Appearance. Use Esc or an outside click to dismiss viewport menus. Check application notifications when a command reports an error.',
  },
  {
    id: 'A3',
    title: 'Flat view, 2.5D depth and Perspective Output',
    guide: 'editor/desktop/2d-authoring#set-a-25d-view-and-output-camera',
    quickStart: 'Set Perspective in the viewport view menu to see Z and depth controls. Use Vertex depth · 2.5D on an eligible mesh. Set the scene camera and Perspective Output when the rendered composition should use the same perspective.',
  },
  {
    id: 'A4',
    title: 'Text resizing, property inputs and Fx',
    guide: 'editor/layers/text#resize-text-and-use-fx',
    quickStart: 'Drag a text resize handle to change its font size, or enter the size in Properties or Quick Appearance. Enter text in the content field. Select Fx beside an eligible numeric field to see its expression or calculation options.',
  },
  {
    id: 'A5',
    title: 'Timeline playhead, minimap and retiming',
    guide: 'editor/desktop/2d-authoring#navigate-the-ruler-and-minimap',
    quickStart: 'Drag the minimap\'s centre to pan or an edge to zoom. Cmd/Ctrl-scroll zooms around the pointer and Shift-scroll pans. Zoom to 2× to see frame labels. Drag keys or the body of a selection to move them, or drag an end to retime the range.',
  },
  {
    id: 'A6',
    title: 'Manual, Auto, REC and property diamonds',
    guide: 'editor/desktop/2d-authoring#record-and-edit-keys',
    quickStart: 'Pick the active Timeline. Use Set Key or Motion Path → Add Key to record an explicit key. Manual viewport movement can offset the existing position path. Auto writes eligible changes and REC records supported motion during playback. Click a property\'s diamond to add or remove its key at the playhead.',
  },
  {
    id: 'A7',
    title: 'Point, shape and measurement helpers',
    guide: 'editor/canvas/viewport-helpers#choose-a-measurement-tool',
    quickStart: 'Open Create → Helpers or Tools → Viewport Helpers…. ' +
      helperCategories.map(group => group.title + ' (' + group.kinds.map(kind => helperLabels[kind]).join(', ') + ')').join(' · ') +
      '. Choose display units in Settings → Units. Saved scene calibration takes precedence.',
  },
  {
    id: 'B1',
    title: 'Pen, Draw Line, Auto Close and spline measurements',
    guide: 'editor/desktop/2d-authoring#draw-and-finish-a-spline',
    quickStart: 'Use Pen or Draw Line, then set fill and stroke. Continue a selected open end or start a new contour. With Auto Close on, Esc can close a new line with at least four distinct points. Turn on Measurement Helpers to see dimensions in normal selection.',
  },
  {
    id: 'B2',
    title: 'Spline Point, Edge and Object edit tools',
    guide: 'editor/desktop/2d-authoring#choose-spline-component-tools',
    quickStart: 'Open Edit Spline · Source and choose Point, Edge or Object. In Edge mode, change Segment Type or use Split, Add Point, Refine or Divide edges. The Quick controls and viewport context menu follow the active mode.',
  },
  {
    id: 'B3',
    title: 'Spline topology, Fillet, Weld, Trim and Extend',
    guide: 'editor/desktop/2d-authoring#change-spline-topology',
    quickStart: 'Drag a Corner handle to fillet it or start the drag with Cmd/Ctrl to chamfer it. Use Weld, Target Weld, Break and Fuse in Point mode. In Edge mode use Trim or Extend with a second target, or use Connect edges on two selected edges. Esc exits the active tool.',
  },
  {
    id: 'B4',
    title: 'Spline point and tangent keyframes',
    guide: 'editor/desktop/2d-authoring#animate-spline-points-and-handles',
    quickStart: 'Select spline points in Point mode and key their local X/Y positions at two times. Use Manual and Set Key for explicit poses or Auto/REC for eligible drags. Edit Bézier tangents on supported channels. Undo can restore a deleted point with its keys.',
  },
  {
    id: 'B5',
    title: 'Source Edit, Modifiers, Effects and Result',
    guide: 'editor/desktop/2d-authoring#edit-the-source-and-result',
    quickStart: 'Open Edit & Modifiers. Choose the Source entry to edit geometry or select a modifier or effect row to open that row\'s controls. Inspect the Result in the viewport. When an effect exposes Quick controls, they edit the same slot.',
  },
  {
    id: 'B6',
    title: 'Live modifier stack, scoped Noise and Collapse',
    guide: 'editor/desktop/2d-authoring#adjust-and-collapse-the-stack',
    quickStart: 'Select the intended edge before adding a scoped Zig Zag or Noise. Use a fixed seed to compare the result. Changes to valid parameters and order update the live result. Use Collapse stack to commit editable geometry, after resolving any modifier keys the editor reports.',
  },
  {
    id: 'C1',
    title: 'Draw and convert a Structured Grid mesh',
    guide: 'editor/canvas/mesh2d#create-or-convert-a-2d-mesh',
    quickStart: 'Choose Add → Mesh & Surface → Structured Grid. Drag opposite corners, hold Shift for a square or press Esc to cancel. Set Horizontal and Vertical Segments before adding bindings. Convert an eligible closed Shape or Spline when you need to retain its contour and holes.',
  },
  {
    id: 'C2',
    title: 'Mesh Vertex, Edge, Face, Border and Soft Selection',
    guide: 'editor/canvas/mesh2d#select-vertices-edges-and-faces',
    quickStart: 'In Edit Mesh, choose the component mode before selecting an operation. Shift-select a Ring, Loop or face strip. Select a Border for applicable Fill or use Vertex Weld, Target Weld, Extrude or Chamfer. Adjust Soft Selection radius, falloff, Pinch and Bubble before moving the mesh.',
  },
  {
    id: 'C3',
    title: 'UV Map gizmo, Checker and Tile',
    guide: 'editor/canvas/mesh2d#map-a-texture-to-the-mesh',
    quickStart: 'Add UV Map from Edit & Modifiers. Select the UV gizmo to adjust offset, rotation, pivot and scale in the viewport. Check the same mapping with the checker and an assigned image. Use Tile to repeat and key eligible UV parameters from the active Timeline.',
  },
  {
    id: 'C4',
    title: 'Bones, IK, Mesh Skin, weights and pins',
    guide: 'editor/canvas/mesh2d#bind-bones-and-paint-skin-weights',
    quickStart: 'Draw a Bone chain and select the mesh. In Mesh Skin, use Bind Bones, Weight Paint and Pins to set the rest binding and verify deformation. Set an eligible two-bone IK chain and a target, then test pose and joint limits before keying.',
  },
  {
    id: 'C5',
    title: 'Dynamic Mesh contact map and texture reveal',
    guide: 'editor/canvas/mesh2d#bake-a-dynamic-mesh-contact-mask',
    quickStart: 'On the source mesh, add Dynamic Mesh and choose an Object or Particle System target. Preview and bake its overlap to a UV mask, then use the mask with base and reveal textures. Re-bake stale particle playback before using it as an input.',
  },
  {
    id: 'C6',
    title: '2D scene Blend Mode and Texture Edit layer blending',
    guide: 'editor/desktop/texture-edit#check-scene-and-texture-blend-modes',
    quickStart: 'Overlap two 2D layers, set a blend mode on the upper layer and compare the canvas and exported PNG. In Texture Edit, use the image layer\'s blend and opacity controls, then apply the texture revision. The texture-layer layout changes are tracked in the Texture Mode plan.',
  },
  {
    id: 'D1',
    title: 'Physics Scene and explicit body membership',
    guide: 'editor/physics#create-a-physics-scene',
    quickStart: 'Open Physics → Rigid → Create Physics Scene. Use Add Body for each eligible layer and choose Ground / Static, Dynamic or Kinematic. Use the Bodies list to change or remove membership.',
  },
  {
    id: 'D2',
    title: 'Rigid body mass, material, collisions and activation',
    guide: 'editor/physics/calculations#set-rigid-body-material-and-activation',
    quickStart: 'Open Edit for a body. Set mass or density, friction, restitution, initial velocity and collision masks. Test a Kinematic obstacle and a Dynamic body, and use On Impact when motion should wait for an eligible contact.',
  },
  {
    id: 'D3',
    title: 'Ground, Collider, Gravity and Wind helpers',
    guide: 'editor/canvas/viewport-helpers#add-a-field-or-collider',
    quickStart: 'Place Ground, Collider, Gravity or Wind in Add → Helpers. Set the size or linked geometry of a collider, or the arrow, strength and influence of a field. Enable the helper in Physics → Fields & Colliders or select it on a compatible Particle Graph node.',
  },
  {
    id: 'D4',
    title: 'Physics Preview, Bake, playback and inspection',
    guide: 'editor/physics#preview-bake-and-replay',
    quickStart: 'Check Timeline range, solver Hz and bake FPS in World & Sampling. Preview and inspect contacts, then choose Apply bake. Read Inspect Bake to see if the result is current or needs a replacement. Save, reopen and replay the Timeline.',
  },
  {
    id: 'E1',
    title: 'Particle sources, Surface Emission and Follow Surface',
    guide: 'editor/layers/particles/graph#choose-an-emission-source',
    quickStart: 'Choose a preset emitter or select Open Particle Graph and activate a graph for source nodes. Pick a shape, scene geometry, Point Helper or recorded particle or event. Set Surface emission to Boundary or Interior where available. Enable Follow Surface to keep eligible births attached to the sampled geometry.',
  },
  {
    id: 'E2',
    title: 'Particle appearance, draw limits and Distance to Point',
    guide: 'editor/layers/particles/graph#set-appearance-and-draw-limits',
    quickStart: 'Set the particle appearance to an emitter shape, scene vector or image. Set viewport and final draw limits independently. Route through Distance to Point to scale the drawing from a Point Helper or 2D Target. The bake retains the physical count and IDs.',
  },
  {
    id: 'E3',
    title: 'Exact Particle ID, Hit, intersection and clearance',
    guide: 'editor/layers/particles/graph#inspect-and-measure-a-particle',
    quickStart: 'Pause at a fixed tick, enter an Exact ID and choose a Measurement target. Review Center to boundary, Surface clearance and Intersection. Open Events / hits or capture a range to inspect the earlier swept Hit separately.',
  },
  {
    id: 'E4',
    title: 'Particle Timeline channels and playback bake',
    guide: 'editor/layers/particles/graph#key-and-bake-the-simulation',
    quickStart: 'Use the active Timeline and a numeric field\'s diamond to key an eligible rate, lifetime, force or appearance value. Choose Prepare / Re-bake, check the tick range, then Apply playback. Prepare a replacement after edits to physical inputs.',
  },
  {
    id: 'F1',
    title: 'Destruction Preview and Apply Fracture',
    guide: 'editor/destruction#preview-and-apply-a-fracture',
    quickStart: 'In Destruction → Geometry, pick a compatible layer and pattern. Preview and adjust the result, then choose Apply Fracture to create an editable group in one Undo step.',
  },
  {
    id: 'F2',
    title: 'Fragment Colors, Topology and Scene Explorer',
    guide: 'editor/destruction#inspect-fragment-colours-and-topology',
    quickStart: 'Turn on Fragment Colors or Fragment Topology in View options. Select a fragment in the viewport or under its source group in Scene Explorer. Inspect the selected fragment and any enabled physics overlays.',
  },
  {
    id: 'F3',
    title: 'Variable fragment size and multiple Point guides',
    guide: 'editor/destruction#guide-where-fragments-get-smaller',
    quickStart: 'Set the fragment distribution to Variable. Use Add Point and set its radius, sizing direction and density. Place a second guide and move their centres to compare the preview before applying.',
  },
  {
    id: 'F4',
    title: 'Spline fracture guide, Noise and cut mode',
    guide: 'editor/destruction#guide-a-fracture-with-a-spline',
    quickStart: 'Choose or draw an open spline. Set the influence width, start and end size and optional Noise. Use Density Guide for spacing or Cut for an eligible line that divides the source, then preview.',
  },
  {
    id: 'F5',
    title: 'Voronoi, Grid, Brick, Angled, Wood and Glass patterns',
    guide: 'editor/destruction#choose-a-fracture-pattern',
    quickStart: 'Choose Voronoi for irregular cells, Grid or Brick for rows, Angled for slanted cuts, Wood for long fibres or Glass for a radial pattern. Set the pattern-specific controls and preview coverage before applying.',
  },
  {
    id: 'F6',
    title: 'Fracture a fragment again',
    guide: 'editor/destruction#fracture-a-fragment-again',
    quickStart: 'Select an applied fragment and use it as the source. Choose a new pattern or seed and run Preview → Apply Fracture. Check its UVs, unaffected siblings and one-step Undo before saving.',
  },
  {
    id: 'F7',
    title: 'Fracture Mask Map and texture revision',
    guide: 'editor/destruction#cut-with-a-mask-map',
    quickStart: 'Set the pattern to Mask Map and choose an image or Texture Edit asset. Use white fracture lines on black. Set the UV placement, threshold and gap tolerance, then preview the lines before applying.',
  },
  {
    id: 'F8',
    title: 'Fracture Physics, Impact, Explosion and Bonds',
    guide: 'editor/destruction#trigger-the-fragments-with-physics',
    quickStart: 'Open Fracture Physics after applying geometry. Choose Time or Impact, then tune threshold, Explosion radius and falloff or Bonds. Preview the frames around the trigger and apply the physics bake for Timeline playback.',
  },
  {
    id: 'G1',
    title: 'Rope endpoints, compliance and playback',
    guide: 'editor/physics#create-and-bake-a-rope',
    quickStart: 'Use Physics → Rope → Add Rope and place two endpoints. Choose fixed, free or target-driven endpoints, then set segments, rest length, compliance and damping. Run Rope Preview and Apply Rope Bake after checking anchors and ground contact.',
  },
  {
    id: 'G2',
    title: 'Cloth mesh, pins, stiffness and playback',
    guide: 'editor/physics#pin-and-bake-a-cloth-mesh',
    quickStart: 'Select a fixed-topology Mesh2D and choose Cloth → Add Selected Mesh. Set pins, density, stretch, shear, bend and damping. Preview with shared wind and collision, then apply the bake and check UV placement during playback.',
  },
  {
    id: 'G3',
    title: 'PBF Liquid container, emitter, drain and bake',
    guide: 'editor/physics/liquid#create-the-container-emitter-and-drain',
    quickStart: 'Add Liquid in the Physics Scene. Keep the emitter and drain inside the container, then set spacing, density and iterations. Preview and compare active, emitted and drained counts before applying the Liquid bake.',
  },
  {
    id: 'G4',
    title: 'Metaball field, radius, threshold and quality',
    guide: 'editor/physics/liquid#turn-particles-into-a-metaball-surface',
    quickStart: 'Enable Metaball surface after applying a Liquid bake. Tune Surface radius, Iso threshold, and separate Viewport and Final cells. Compare joined and separate droplets at the same saved particle sample.',
  },
  {
    id: 'G5',
    title: 'Smoke domain, emissions, pressure and playback',
    guide: 'editor/physics#simulate-and-bake-smoke',
    quickStart: 'Use Physics → Smoke → Add Smoke. Set bounds and emitter, then adjust Cell size, Smoke emission, Heat emission and Thermal lift. Preview density and temperature and check the pressure residual and divergence before applying the bake.',
  },
  {
    id: 'G6',
    title: 'Flame fuel, ignition, heat and emissive appearance',
    guide: 'editor/physics#add-fuel-and-flame',
    quickStart: 'In the Smoke panel, enable flame. Set Fuel emission, Ignition temperature, Burn rate, Heat release and Smoke yield. Preview fuel, temperature and flame emission, then apply the bake and set appearance for the output.',
  },
] as const

export type Release060PlanGuide = typeof release060PlanHelp[number]['guide']
