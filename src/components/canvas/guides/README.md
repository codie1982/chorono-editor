# Viewport Helpers panel

`page.tsx` registers `viewportHelpers` as an optional dock panel. Tools →
Viewport Helpers opens it beside Properties. The existing dock owns tabs,
layout persistence, floating panels and native windows; the retired
`chorono.window.viewport-helpers` geometry profile is no longer read.

The dock body's callback ref supplies `SceneCanvas.viewportHelpersHost`.
`SceneCanvas` portals `ViewportHelpersPanel` into that host and keeps the single
`useViewportHelpers` controller beside canvas pointer handling. This follows
the existing Motion Keys host pattern; the panel never creates another editor,
history owner or measurement controller. Removing the host cancels unfinished
placement. Completed helpers remain scene source and survive panel closure.

The portal explicitly supplies `PanelOwnerDocument` for native numeric menus.
The controller borrows the main and native windows for Escape listeners and
removes those listeners on host changes/unmount; `useDockPanelWindows` retains
ownership of the native window itself.

Measurement calculations and scene pixel coordinates still belong to
`lib/geometry/guides/ViewportMeasurement`. Settings → Units updates this device's
2D display defaults. Explicit project calibration overrides that choice until
the user selects **Use device settings for this scene**. That action is undoable.
The device setting never changes project coordinates or the output. Headless
measurements use explicit scene calibration or the portable px/96 PPI default.
Completed annotations use `makeEditViewportHelperCmd` and the existing Undo/Redo flow.
Responsive field/tool grids use the existing desktop semantic color tokens.

## Selection, editing and snapping

`HelperSelectionProvider` shares helper IDs and the current transient
geometry across Scene Explorer, the canvas, Helpers and Properties. IDs stay
separate from layer selection. Selecting a helper does not create a layer or
a timeline track. The Helpers panel offers placement and the selected
helper's settings. Multiple selections expose the shared color control.
Use Scene Explorer to search, rename, lock or hide helpers. Lock prevents
edits and deletion. Hidden helpers keep their references and disappear from
the canvas and snap targets. Unlock and unhide from Scene Explorer.

With a Point selected, choose Move and drag an axis. Hold Cmd on macOS or
Ctrl on other platforms while dragging at least 4 CSS pixels to copy.
An interrupted drag discards its preview. A completed operation uses a
single history entry for all eligible helpers. D and Cmd/Ctrl+D duplicate
the selection. Delete skips locked or referenced helpers and reports skipped
items. Copies get fresh IDs and no incoming physics or particle bindings.
Collider copies drop the link to a layer. Points only translate. Boxes and
axis-aligned collision surfaces can scale but cannot rotate.

Snap options are local to the device. F8 toggles snapping and F9 bypasses
it while held over the canvas. Use [ and ] to cycle nearby geometric
candidates. The layer filter and one-gesture target are temporary. The
capture radius is measured in CSS pixels. Specify a start point before
using directional construction targets such as Tangent. A normal snap
changes the position once and does not create a persistent relationship.
Prepared path geometry falls back to bounds and pivots above 512 commands.
Intersection tests consider up to 128 segment references. The numerical
curve tests approximate intersections, including near-tangencies.

## Handles, measurements and explicit links

Select an unlocked helper. Drag a round handle to translate or a square
handle to change a dimension. Shift preserves the box aspect or constrains
a line heading in 15-degree steps. Double-click the measurement label or
open Properties. Enter commits a numeric edit and Escape cancels the draft.
For an area change, hold aspect, width or height. Line length lock applies
only to that line. Source points remain in composition pixels. The XY and
area fields convert through the active calibration and its square.
Scale and rotation respect each helper's geometry. Ground and Collider stay
axis-aligned. Wind and Gravity expose independent magnitude, direction and
radius controls. Each completed edit reaches the existing scene command.

Point mode offers a one-time construction. For Tangent, select a circle or
path first, arm Point, choose Tangent, click an external origin and pick
a contact. The default output is one Point. The optional line records both
the origin and contact. The old Radius, Diameter and Tangent kinds remain
readable and editable. New circles use label flags. The Line tool creates
the existing guideLine kind. Change its purpose to a measurement or an
infinite construction line as needed.

**Snap & Link** is an explicit, reversible helper-to-helper operation in
Properties. For a 600 px horizontal gap, place boxes at x=0…100 and
x=700…800 at matching heights. Create a Distance, select Measure between
boxes and choose the fixed box first. Set Gap to 200. Only the second
box moves to x=300…400. A locked or driven second box makes Gap read-only.
Unlink preserves the last position. Dragging with ordinary Snap creates
no binding. A linked copy keeps only references to helpers copied with it.

The v1 payload stores one optional link and its materialized result. Source
edits resolve dependencies in order and reject missing sources, competing
writers, cycles, missing contacts or a locked dependent before dispatch.
This leaves the previous valid result in place. Unlink before removing a
referenced helper. Contact links support a Circle and an external Point, or
two finite lines. Gap placement supports four sides. Editable measured gaps
require horizontally separated boxes with a shared height. These are static
editor measurements. No layer, segment, animated transform, IK, FX, Wire,
State Machine or Timeline channel accepts a helper driver. Rendering and
Player export omit annotations. Simulation adapters still see the updated
coordinates of helpers they already reference. Layer Properties reports
local pre-transform length and area for a single supported shape or spline
contour. Curves are approximate at 0.1 local px, limited to 512 vertices.
Open and ambiguous contours report no area.

## Physics helpers

In Flat 2D, open **Add → Helpers**. Drag a Ground or Collider across two
corners. A Collider can borrow a layer's geometry through its **Collider
geometry** field. For Gravity and Wind, drag from the field origin toward
its arrow direction and enter acceleration in m/s². A radius of 0 applies
everywhere. A positive radius applies across the closed circular region
in composition pixels. Wind uses the acceleration profile (§4, pp. 17 and 27
of the Simulation and Deformation Handbook 1.1).

Attach the same saved references in **Physics → Fields & Colliders**, or in
the Particles panel through **Add helper collider** and an acceleration
node's **Acceleration source**. The selected helper lists the families that
have bound it. Rigid linked Collider geometry follows the rigid body's
admitted profile. Particles resolve the same layer through their contour
adapter. Physics adapters use the simulation's own pixel-to-metre scale, and
keep X right and Y down. The core resolver consumes explicit stable helper
IDs and diagnoses an absent or mismatched source without substituting a
different layer. Hiding affects only editor presentation. Source guides and
references survive a portable editor round-trip, while the marks stay out of
image and runtime outputs.

Run `npm run desktop:smoke -- --viewport-helpers --screenshot` after
`npm run desktop:build` for the focused packaged check. It exercises 1440×900,
1280×800 and 820×560 layouts, placement, coordinate edits, Undo/Redo,
close/reopen cancellation, native Escape/docking and portable save/reload.
Screenshots are written under `build/desktop/viewport-helpers-*.png`.
