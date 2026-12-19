# Geometry Edit dock

`geometryEdit` is the **Edit & Modifiers** dock for the source, geometry stack
and effects of the selected layer. **Properties** owns layer transforms and
paint. The viewport menu exposes **Convert → Spline / 2D Mesh**. Saved layouts
map the former Modifiers tab to this dock.

Open **Rig** from the 2D toolbar or the selected layer's Properties to work on
rigging. **Bones** holds pivot links, two-bone IK setup and joint limits,
strands, and foot-contact controls. **Pose** holds IK/FK weight, pose matching,
bend direction, and reach diagnostics. For a selected 2D Mesh, **Skin** binds,
rebinds, or removes skin and **Weights** edits and paints it. Vertex, Edge, and
Face in Weights select targets at their displayed positions in Flat view.
Geometry gestures belong to Edit. The Rig dock uses the existing scene,
timeline, and commands, including Undo and the MCP/SceneAPI authoring paths.
[Rig dock integration](../rig2d/RigPanel.tsx)

In **Bones**, **Add Bone** takes a start and an end click in Flat Canvas. After
each commit, the next segment starts at the new tip. Re-arm the tool and pick
an existing tip to start a branch. Shift-select two linked bone layers and use
**Add IK** to place and select their target in the same Undo step as the
constraint. The viewport draws the evaluated segment as an editor overlay.
Bone lengths are static source data. The existing transform and IK channels
own pose animation.

```tsx
<GeometryEditPanel view="combined" layer={selectedLayer} selectedIds={[selectedLayer.id]}
  selectedPointId={splineEdit.mode === 'point' ? splineEdit.ids[0] ?? null : null}
  selectedPointIds={splineEdit.mode === 'point' ? splineEdit.bank.point : []}
  selectedSegmentIds={splineEdit.mode === 'edge' ? splineEdit.bank.edge : []}
  selectedContourIds={selectedContourIds}
  selectedObjectIds={splineEdit.mode === 'object' ? splineEdit.bank.object : []}
  getScene={editor.getScene} getRevision={editor.getRevision}
  getDocumentSignal={editor.getDocumentSignal}
  isTransactionActive={editor.isTransactionActive}
  dispatchCommand={dispatchCommand} onSelectLayer={selectLayer}
  onClearPoint={splineEdit.clear} onLayerChange={updateLayer}
  conversionDisabled={isPlaying || manualPreview || !!detail.session}
  splineModeControls={<SplineModeControls controller={splineEdit}
    disabled={modifierOutputReadOnly(selectedLayer)} />}
  splineSourceSettings={pointInspector}
/>
```

`ModifierStackPanel` owns the selected row and local validation drafts.
`ModifierSettingsForm` maps registered settings to shared inputs and Timeline
controls. The **Edit Spline · Source** row exposes Point, Edge and Object controls.
A modifier row selects one settings form beneath the entire ordered list.
Source controls occupy the same slot and keep their geometry shortcuts.
The dock owns scrolling. Long stacks can switch between six rows and the full
list without changing the scene. Effect rows open the same settings adapter
as Quick Appearance, including while a source component is selected. The dock
shows the active form, followed by effects and **Result**. Result
leaves source editing and shows the evaluated layer, including on effect-only
layers.

Adding a modifier and committing a valid setting update the viewport through
native Undo commands. Invalid candidates stay local and keep the last validated
geometry visible. Each row has its own name, ID, settings and enable flag.
**Collapse stack** materializes the complete result into editable geometry in
one Undo. **Collapse stack at playhead** freezes the displayed frame of an
animated stack and removes its modifier tracks. Undo restores the recipe and
its keys. Callers outside the interactive editor supply an evaluated frame to
collapse an animated stack.

Outside source editing, add uses the eligible stage input. Inside source editing,
the picker filters by mode and captures the selected component IDs. Edge-scoped
Zig Zag and Noise preserve unselected curves and adjacent endpoints. Object
targets are listed from the selected stage's input. Source settings on converted
Shapes preserve their authored component changes where compatible. **Rebuild
from source** clears those changes and reruns the existing recipe. Mesh-wide
modifiers are available in Object or layer mode.

The page owns native selection, topology tools, the temporary source edit
session and host warnings. Inline tool options and Quick/context commands share
the registered native actions. Mode-specific Edit controls remain in the source
row. A viewport/layer context action or 1/2/3 selects that row. Escape or the
current mode button exits that session.
Exit, mode-toggle exit, selection change and document replacement restore layer
tools without writing source/history. Normal geometry-driven frames use the shared
transform resize gesture, preserving source points, topology and modifier recipes.
During frame resize, the origin/selection-center marker follows the live preview
transform. The opposite-handle pivot used by resize math does not replace that
marker; fixed rotation/axis-scale tool pivots retain their existing behavior.
Inside Edit mode, whole-mesh drags use the native pointer transaction with a
`meshGeometry` adapter and one persisted **Edit Mesh** stage.
`useMeshEditSession` retains the same instance across tools, gestures and Undo;
each movement composes its local affine into that stage in a separate Undo step.
The entry ghost stays fixed through modifier edits, Undo/Redo and seeking;
temporary preview/playback hiding keeps its snapshot until the session exits.
Re-entering Edit reuses the existing enabled tail Edit Mesh instance and captures
the current evaluated geometry as a new ghost baseline. Enter/exit adds no Undo
step; the next movement has its own Undo/Redo and leaves that new ghost unchanged.
Spline sub-object gestures keep their existing source-point commands. Both preserve object TRS and
anchor; mesh arrow nudges use local geometry commands as well. Generated Spline
results never fall through to root transforms. `GeometryEditGhost` retains one
boundary string, world matrix and origin from entry, releases on exit, and draws
only viewport chrome. Mesh live boundaries are orange, the initial silhouette is
dashed/translucent, and the original origin remains visible.
Spline Fill/Stroke controls belong only to Properties; the Edit inspector has
no Appearance section. New open/closed spline defaults are stroke-only, while
Properties can explicitly enable Color/Gradient/Image Fill. Existing paint is
preserved on load and imported/derived callers may supply explicit appearance.
**Add Spline** uses an accessible `+` toggle to pick existing scene splines in
the viewport or Scene Explorer. The shared selection controller owns this
transient, layer/document scoped mode; `useSplineAttachPicking` routes both
surfaces through shared native Attach or Boolean commands.
`useSplineViewportEditing` consumes canvas picks before regions/transforms;
Scene Explorer's optional `onPickLayer` consumes click/Enter/Space before its
normal single/range/additive selection, so the active target stays selected.
With picking off, the existing list selection contract is unchanged. Each successful
pick is one Undo/Redo. Attach consumes the source into the target's geometry;
Boolean retains original layers under its recipe group and derives A's paint.
Both preserve world geometry/contours. Static/unreferenced-source guards
remain authoritative; rejected or empty picks preserve the target and history.
Consecutive picks stay armed; `+`, Escape, right-click, mode exit, selection or
document replacement end picking. The **Draw geometry** row starts a new Line
in the current spline. Continue is available from a selected open endpoint.
The host leaves its drawing tool before enabling Attach.
For the isolated native acceptance, stop Next and run
`node scripts/perf/spline-topology.mjs /tmp/spline-attach-qa attach`, serve that
directory with `scripts/perf/serve.mjs`, open `spline-attach.html` and run its
checks. It verifies consecutive and mixed viewport/Explorer picks, Shift/Cmd
and keyboard activation, holes, transformed parents, target paint, individual
history, empty/invalid picks, cancellation and restored normal list selection
through production UI. Explorer failures use the host's existing warning surface
(the page uses a toast) and preserve the target rather than falling through.
The operation toggle buttons default to Union and also offer Subtract, Intersect
and XOR. Clicking applies the current Object bank immediately (first selected
Object is A); fewer than two Objects only changes the next-pick preference.
+ enables picks of other Objects in this compound spline or whole splines/shapes
from the viewport/Scene Explorer, extending the same recipe. Unselected Objects
remain visible and original sources remain retained. All routes use the
existing persisted Boolean plan/backend rather than a second
clipping algorithm. `useSplineAttachPicking` routes these to
`editor/boolean/pickOperation.ts`; the old transfer action remains explicitly
available as Attach for open/closed contours. The shared operation action hook
serves both Add Spline and Boolean Preview: Merge Paths materializes just that
recipe to editable, tolerance-sampled line segments; Separate Inputs restores
original components. Exact original Bézier controls remain in retained inputs
until Merge (and in its Undo). Same-parent/stacking/static-source guards remain.
Line drawing uses `SplineLineDraft` as its private placed-anchor owner in
composition pixels. Explicit return to the start/opposite endpoint closes at
the shared 10 CSS px tolerance when Auto Close is enabled (the default). A snapped
anchor in the edited spline finishes the path while Auto Close is on: open endpoints reuse native Join,
closed circle/curve anchors are positional and preserve their original Béziers.
Enter, Escape and right-click finish the draft. Auto Close connects the first
and last anchors of a fresh Line with at least four distinct points. Shorter
drafts with two or three points finish open. With Auto Close off, returning to
the start or snapping to another anchor keeps drawing and completion stays open.
Each finish is one native command and one Undo. One anchor creates no source. Backspace affects
only the current draft; stale/document/mode teardown and box cancellation never
overwrite source. `scripts/perf/spline-connections.mjs` exercises real context-menu
drawing, circle closure, both exit surfaces, existing arc joins, history and raster.
Changing mode/tool/pan cancels in-flight gestures. Native Delete uses the shared
mode-aware topology owner. The editable source stays selectable with modifiers enabled.

## Spline editing surfaces

- The inspector shows the current mode's operation icons directly. Edge mode
  shows segment type, sampled length, point insertion type and Split/Refine/Divide
  options. Split cuts the contour, Add Point inserts into an intact edge, and
  Divide subdivides it into equal parameter intervals. Preserve curve uses the
  native Bézier subdivision. Selection actions add one source Undo.
- The viewport footer shows frequently used actions for the current mode and
  stays outside the spline handle hit area. The context menu groups operations,
  preview tools and mode switches. Add Point Here uses the clicked edge
  parameter. Panel and viewport commands use `useSplineTopologyActions`.
- Spline uses Point, Edge and Object. Mesh uses Vertex, Edge and Face. Buttons
  share keyboard focus and hover tooltips. Preview settings appear after their
  operation is opened. Illustrator documents direct point selection, path
  insertion and on-canvas corner widgets. [Illustrator path points](https://helpx.adobe.com/illustrator/desktop/draw-shapes-and-paths/modify-paths/add-or-remove-anchor-points.html),
  [Illustrator corner widgets](https://helpx.adobe.com/illustrator/desktop/draw-shapes-and-paths/modify-live-shapes/create-and-modify-live-shapes.html).

See the [modifier architecture](../../lib/modifiers/README.md),
[conversion contract](../../../docs/tr/geometry-conversion.md) and
[Spline editing](../../../docs/tr/spline-subobject-editing.md).

Spline Edit reuses MoveAxisGizmo at the selected Point/Edge/Object anchor center.
Axis arrows constrain the captured Scene/Local X/Y frame before the complete
world-to-local inverse; Shift uses the same frame and shared applyAxisLock math.
Geometry changes keep Layer TRS/origin and the session ghost fixed. On a
keyed Point, Manual transforms stage a pose for Set Key, Auto keys at the
playhead and REC samples the gesture. In and Out handles have their own Set Key
actions. Manual handle edits on animated geometry stage the visible local pose,
including the unlocked counterpart for Smooth and Bézier points. Auto and REC
author the same coordinates in the active Timeline. Unanimated Manual handle
edits still edit source geometry. Handles with native keys keep stable IDs
through edits. Converting a Point to Corner or deleting it removes only the
native tracks of discarded coordinates in the same Undo command. Existing
whole-vector tracks retain their serialized shape. Object tools reveal their parameters
next to the selected action icon. The dock owns the keyboard focus for form
controls and list scrolling.
New spline paint is Fill None and solid black Stroke 3 px, with opt-in fill only
in Properties. Conversion supplies the same fallback when no visible authored
stroke exists; saved/user paint stays authoritative.

The main toolbox's **Axes · Scene / Local** selector belongs to `useToolMode`,
not scene JSON or Undo. It survives selection and tool changes, defaulting to
Scene on editor startup. `lib/canvas/math/transformAxes.ts` normalizes the active
root's evaluated world-matrix columns (parents, reflection and inherited shear
included). Scene uses identity. One captured frame drives both constant-size
Move/Scale arrow hit bands and native layer/Edit drag constraints; changing
space cancels a live gesture through the existing context guard. Multi-selection
uses the active root's common axes and the existing independent-root preparation;
children are not transformed twice. Edit gestures keep layer TRS/keys/ghost fixed.

Scale uses the same basis on each root through `scaleTransformTargets`; it
rejects world/local combinations that require unrepresentable TRS shear instead
of approximating geometry. Selection-frame resizing, numeric fields explicitly
labelled local, rotation rings and keyboard navigation keep their own documented
contracts. `scripts/perf/spline-edit.mjs` verifies both spaces under an animated,
nonuniform parent; `scripts/perf/spline-attach.mjs` verifies the Boolean buttons,
interior-edge removal, same-layer + picks, Explorer picks, Undo and raster output.

Native **Outline · Live** creates/updates a `liveOutline` recipe while retaining
source points. The all-mode Edit controls expose Outline enabled, Show source
line (UI-only). Collapse stack materializes the band and other geometry stages.
Native Edge scope requires all contours of each touched Object. The Outline
modifier is available outside Edit. Paint targets
use stable source Object IDs without tagging source geometry. See
[live contract](../../../docs/tr/spline-live-outline.md).

## v0.6.0 verification

On 2 December 2026 the `codex/editor-v0.6.0` worktree based on
`efa230c2` passed 5,242 Vitest tests in 735 files, the production Next.js build
and the MCP build. Chrome passed 56 acceptance groups across the modifier,
Outline, point animation, topology and component tools fixtures. The fixtures
use the native canvas, history and raster paths in disposable scenes.

## Mesh component editing

The dock exposes Vertex (1), Edge (2), Face (3), Border (4), and Object (5)
with transient selection counts and the persisted modifier stack. Spline
uses 3 for Object. The grid's logical Face owns both renderer triangles.
Authored and Delaunay triangles count as individual faces. Vertices show at
every mesh component level. Unselected edge guides are white and selected
edges and faces are red.

Ctrl/Cmd+A selects the active level. Edge and Face Shift-click use logical
quad connectivity for Ring, Loop, or face strips. When there is no route or
several shortest routes, the current selection stays in place and the viewport
explains the issue. Ctrl/Cmd-click toggles individual components. Border picks
one complete outer or inner boundary. Split Edge uses the Edit dock's percentage
from the dock and the viewport tools. The right-click action splits at the
pointer's projected location on the chosen edge.

Dock topology actions preview the candidate mesh before **Apply**. Cancel
or Escape dismisses the preview without changing the scene. Apply commits
the same validated candidate in one Undo step. A changed selection or document
invalidates the candidate. Target Weld keeps its two-pick workflow. Quick and
context commands use the same validation and commit directly.

**Flip Edge** replaces the diagonal shared by two convex triangle faces. For
**Fill**, select a hole's complete boundary in Edge or Border, or select all
faces adjacent to exactly one hole in Face. Face Fill uses the same persisted
boundary operation. Outer boundaries, partial rings and ambiguous Face
selections leave the mesh unchanged.

In component mode, the picker offers **Smooth**, planar deformations and
**FFD / Lattice** for selected vertices. Edges, borders and faces contribute their shared vertices, so
neighboring faces attached to those vertices also deform. The selection is
captured when the row is added. Object mode exposes whole-mesh modifiers.

Soft Selection uses the mesh handbook's quartic profile (p. 10). At distance
`d < R`, the neutral weight is `(1 - (d/R)^2)^2`; at or past `R` it is zero.
The graph and viewport share the same Pinch and Bubble settings. A drag holds
the source-local weights from its first sample and applies them through Edit
Mesh. Whole-mesh and component transform gestures each use a single Undo step.

Vertex **Weld** groups selected vertices within the local-pixel radius and
averages each connected group's position and UV. **Target Weld** keeps the
second pick's ID, position and UV. Escape cancels a pending pick. Incompatible
per-vertex UVs across a seam prevent both operations. **Extrude** and
**Chamfer** require a boundary vertex. Extrude extends the silhouette and its
UVs from the adjacent edges. Chamfer clips a convex corner and interpolates
the UVs along the cut. Both use the editable distance in local pixels and
preserve the operation through the Edit Mesh stack and Undo.

UV Map exposes its planar gizmo through **Edit UV** and the Texture shortcut
**T**. The frame follows the evaluated modifier at the playhead. Drag inside
to move, drag a side to scale one texture axis, drag a corner to scale both,
or drag the outside handle to rotate. Arrow keys move in local pixels. The
gizmo operates on the rest-local UV affine and leaves vertex positions and
connectivity intact (Mesh2D technical reference §6.7). Manual movement on
an animated channel previews the pending value until **Set Key**. Escape
cancels a drag or discards that pending placement before exiting. Paused
Auto writes on the current Timeline. Playback hides the gizmo.

Dynamic Mesh uses the same dock for its contact targets,
BakeService controls, and A/B image assignments. See the
[Mesh2D editing and modifier workflows](../../../docs/tr/mesh-skin2d.md#v060-mesh2d-düzenleme-ve-modifier-akışları).

The Mesh2D worktree at base `efa230c2` passed 5,260 tests in 738 files on
2 December 2026. TypeScript, Next.js production build, MCP build, and the
sibling playback compatibility check passed. The native browser fixtures
verified the five mesh edit levels, Target Weld and Undo, selection guides,
textured hole Fill, UV gizmo drag/Undo/Escape, and a two-target contact map
with its portable A/B texture result.


### Editing an FFD cage

The ordered list and the active form share the dock scroll area. Search by
category or label, then press Enter. Select **FFD / Lattice** in Flat view.
Choose a control count, then use **Edit Lattice** to drag a handle. Shift
toggles membership in the selection. Alt temporarily bypasses Snap. Numeric
offsets, the canvas overlay and the preview share one row-scoped draft.
Apply commits once. Cancel discards the draft. Reset and apply before
changing resolution. Add another cage if a Timeline or Wire uses a control.

The geometrical rules and output limits are in the
[Mesh2D implementation guide](../../../docs/tr/mesh-skin2d.md#ffd-kafesi-ve-modifier-listesi).
