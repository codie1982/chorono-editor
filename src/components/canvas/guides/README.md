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
No source schema, calculation, renderer, player or export contract changes.
Responsive field/tool grids use the existing desktop semantic color tokens.

Run `npm run desktop:smoke -- --viewport-helpers --screenshot` after
`npm run desktop:build` for the focused packaged check. It exercises 1440×900,
1280×800 and 820×560 layouts, placement, coordinate edits, Undo/Redo,
close/reopen cancellation, native Escape/docking and portable save/reload.
Screenshots are written under `build/desktop/viewport-helpers-*.png`.
