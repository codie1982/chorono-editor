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
`lib/geometry/guides/ViewportMeasurement`; unit calibration and completed
annotations use `makeEditViewportHelperCmd` and the existing Undo/Redo flow.
Responsive field/tool grids use the existing desktop semantic color tokens.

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
node's **Acceleration source**. Each saved helper lists the families that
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
