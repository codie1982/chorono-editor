# Game workspace

The [Game development roadmap](roadmap/README.md) follows architecture contract
v1.0. It records the repo baseline, G0–G9 delivery gates, acceptance tests and
the editor-first sequence.

The desktop Game tab edits a project-owned level. Create a game, add a
player, wall and sensor, then use Play, Pause, Step and Stop. Drag a project 2D
composition into the viewport to borrow its visuals. The Inspector opens the
original composition and can save reusable component defaults as an object
definition. The Behavior section links authored action flows, per-instance
dials, and named destination spawns. Play exposes a recent contact and
behavior trace.

## Editor authoring

The [Game Setup implementation plan](setup/README.md) details the settings,
templates and acceptance cases within the roadmap.

The first visit opens **Game Setup**. Choose **Blank 2D** or **Top Down**,
name the game, pick a design resolution, and review the configuration.
**Create Game** adds the game and its first level in one Undo step. Blank 2D
starts with no objects or spawn points. Top Down places a player and a
Start spawn. Open **Game → Game Settings…**
to edit the Game name, version, display, build target, editor startup
and runtime entry. Apply records one Game command. Save also uses the
active project's folder save. The saved level selection has priority on
reopen. The editor startup level supplies a default for projects without
a saved selection.

**New level** names a level and its initial spawn. The Explorer supports
ordinary and starter objects. It exposes Rename, Duplicate and Delete from
row context menus and keyboard commands. Dropping an object onto another
applies Keep World from the same project command used by the Inspector.
The level Inspector owns spawn and exit records. The Window menu controls
the Game dock and its separate panels. A narrow dock groups the Explorer and
Inspector behind tabs while keeping the viewport available. The lower
dock opens on **Content Library** and also holds linked composition
timelines, diagnostics, Asset Details and the latest web package result.

Select the **Content Library** tab below the viewport to browse the **Game**
and shared **Assets** folder trees. The right side supports tiles, list and
columns, a type filter and file search. Use **Add → Level** or
**Object definition** to author resources in the current Game folder.
The Production assets submenu opens the existing 2D and 3D creation
commands. Files imported into a folder project and custom directories use
the existing project broker. **Save All** uses the same project save as
the File menu. Use an asset card's **Open source** action to edit a
composition, model or Object Definition. A definition opens its shared
Inspector even before its first **Place in level** action. Stable asset IDs
keep source links valid when folders change.

**Add → UI Screen** creates a blank project asset for a HUD, Main Menu,
Pause or Result screen. Open the new card in the **UI** folder to continue
editing. Use the screen's layer list to add text or a shape. The Inspector
sets its design-pixel size, anchor, offset, visibility and appearance. The
device selector previews landscape, portrait and square layouts using the
shared display transform. Screen edits use project Undo/Redo and save
with the project. Device preview controls do not create history entries.
[UI Screen plan](roadmap/play-and-logic/README.md#2d-menü-ve-ui-screen--g3g6)
covers binding these authored screens to Game data and Flow.

**Scene** shows the whole level, including objects outside the Game Camera
frame. Select **Game Camera** in the Explorer or viewport to edit its
orthographic center and vertical coverage. Use **Frame Game Camera** to
navigate the Scene view to that rectangle. New levels have a saved Camera2D.
Existing levels can keep automatic framing or add a camera in Level properties.

**Game Preview** clips the level to the camera before applying the temporary
device selected under **Preview device**. **Game Settings → Display & Window**
sets the saved design resolution and Fit, Fill, Stretch or Integer scaling.
**Viewport Settings** controls the local 2D or 2.5D Scene view, grid, collision
guides, Game Frame overlay and measured presentation FPS. Play uses the
fixed 60 Hz simulation clock. 3D requires the future spatial Game renderer.

**Game Settings → Startup & Flow** shows the workspace's editor startup level
alongside the saved Start → Load Level route. **Play Flow** opens that route
through the same entry resolver as **Play Game** and the standalone player.
The separate **Play** button opens the current editor level.

Open **Component View** in the Inspector to select an Actor's component.
**Add Component** searches the registered Visual, Physics and Input roles.
The picker explains unavailable choices and previews required providers.
Adding **Player motion** and its missing **Box collider** makes one Undo entry.
The selected role's fields use the registry's units, bounds, steps and defaults.
Unknown component data stays visible with a read-only scope.

Use **Create** above the Scene to place a Rectangle, Ellipse, Polygon, or
Line with a fitted static Box collider in one Undo step. The **2D shape**
component stores the kind, width, height and RGB color in Game source. Shapes
are centered in Actor-local design units. Polygon starts as a regular hexagon.
For Line, height sets the stroke thickness. The collider has its own width
and height controls, so edits to the artwork preserve the authored collision
geometry. Remove the Box collider in Component View to make the Actor decorative.
Game reads the effective component into the frame and uses the
[shared planar drawing adapter](render/gameShape2D.ts) in Scene and Play.

Select an Actor and open **Inspector → Collision → Edit Collision**. Choose
**Scene instance** to edit the placed Actor or **Object definition** to edit a
linked source revision. The left list selects a Box or Sensor, the center
shows saved and draft outlines on the level's XY plane, and the properties
edit local width, height and Sensor priority. Click a draft outline to select
its shape. **Fit to Bounds** previews dimensions from Shape2D or the linked
composition frame. **Use Fit** accepts those dimensions into the draft.
**Apply** publishes one Undo entry. **Cancel** or Escape discards the draft.

For example, create a Rectangle, open Collision Editor, add a Sensor wider
than the Box and choose **Test Sweep**. The read-only 16 × 16 design-unit
probe reports Sensor enter and a blocked path. Remove the draft Box and the
same sweep reports entry and exit along a clear path. The
[preview](collisionPreview.ts) uses the Play sweep and contact functions in
Actor-relative world XY. Player-controlled colliders show their resolved
geometry. The sweep tool applies to fixed shapes. The
[collision authoring command](collisionAuthoring.ts) validates the source,
linked poses and registered dependencies before it publishes either scope.

**Create definition from object** moves the object's owned components into a
shared definition. **Edit definition components** updates that shared source
under its current revision. **Back to scene instance** restores the Actor's
component selection. Local differences display the source and effective values.
**Revert** restores inheritance for one field. **Apply to source** previews
the two values and the number of linked Actors. Its command updates the
definition and keeps other Actors' overrides. **Unpack** turns the current
effective components into an independent Actor in one command.

The [component authoring owner](componentAuthoring.ts) resolves every edit
against the latest Game workspace. Revision-checked commands keep the
definition, active instance and inherited values consistent. Existing full
component overrides and unknown payloads survive opening and editing.

From a shared definition's Inspector choose **Open Object Workshop**.
Use **Structure** to add and name each member, select its parent, and set a
local pose and visual. In **Parameters**, bind a hinge to a specific member
and set its local pivot and full open angle. **Construction** previews the
Closed or Ajar initial pose. Ajar uses half the authored open angle and keeps
the hinge point fixed in the parent's coordinates. Review additions,
removals and field changes in **Setup Plan** before applying.

[Assembly authoring](assembly/index.ts) writes one definition revision and
one Game command. Using **Place in level** instantiates ordinary Actors.
Each child stores its stable member ID and the ID of its placed root.
On a source update, each placed member keeps its scene identity and local
field differences. A root clone gets fresh scene identities against the same
definition. Unpack preserves the current transforms, components and internal
Actor links, then releases their assembly ownership. Scene, Play and game
packages consume the same placed hierarchy and linked visual sources.

Drag a 2D composition from the Project organizer or Content Library into the
viewport to create a visual instance. **Open composition** opens its original
2D source. Save a folder project through **File**. If another editor saved a
new revision, the current draft stays open with **Reload Project from Disk**
and **Save as Folder Project** available.

The editor slice follows the technical contract v2 pp. 12–13, 15–16 and
18–22, plus the §27 cases below. The packaged macOS ARM64 cases passed
against the v0.6.0 Game worktree.

| Cases | A profile evidence |
| --- | --- |
| UX-001, CORE-001 | The Inspector identifies definition and scene instance edits. The viewport labels the isolated running instance. |
| UX-003, CORE-013 | The component authoring fixture adds Player motion and Box collider with one Undo record. A duplicate generated ID aborts the entire operation. |
| CORE-004, CORE-017, CORE-020 | Workspace fixtures round-trip opaque source and sparse overrides. The shared definition edit rejects a stale revision, and a height change leaves a local width intact. |
| CORE-005, CORE-007 | Authoring fixtures remap internal entity, spawn and exit references while preserving external references. Keep World retains the original pose, and the shear case aborts deletion. |
| WORLD-001, OPS-012 | The packaged editor leaves the 2D gallery, drags a stable composition reference from the Game Project organizer and opens its original 2D composition. |
| UX-011 | The native project fixtures let exactly one opened revision save. A late conflict preserves the current source, its scene mirror and previous checkpoint. |
| UX-008, UX-012 | The packaged editor smoke exercises keyboard authoring and recovery at 820 × 560 content size and 200% UI zoom. |

The Game Setup smoke also checks the portrait wizard value in the saved
history, landscape defaults after Apply, a square preview with measured
FPS, and the separate fixed-step clock. Content Library coverage includes
its own full-width lower tab on wide and compact workbenches, folder
navigation, list settings, creation of a definition in its chosen folder,
a decoded PNG preview after native import, and reopening the same Game
source from the ordinary folder project.

Run `node packages/desktop/game/smoke.mjs editor <application.app>` against
the production macOS editor to exercise the normal folder, portable project
and viewport commands in isolated native profiles.
The desktop display boundary reads the actual Electron page zoom through
preload. Layout still uses the CSS viewport, so the compact Game dock and
keyboard controls work at the native 820 × 560 minimum and 200% scale.

Run `node packages/desktop/game/smoke.mjs editor-g1 <application.app>`
to verify the playerless Blank 2D entry. The smoke opens the empty level in
Play, authors a linked composition through the editor, and exports the
saved project. It checks the same packaged content over static HTTP and
in a macOS ARM64 player. The run writes screenshots and content integrity
hashes under `build/desktop/game-qa/g1-same-source-*`.

## Source and lifecycle

- `types.ts`, `validation.ts` and `project.ts` own source and its conversion
  to detached world poses. 2D coordinates are design units with x right and
  y down, clockwise degrees and unitless scale. Parent matrices use the
  existing geometry convention. Keep World checks reconstructed linear terms
  within relative 1e-8, independent of world translation.
- Project session envelope v3 carries a stable 2D scene index and Game
  workspace history. The workspace reuses the current editor command and
  snapshot machinery. `setup/gameSettings.ts` owns versioned Game defaults.
  `libraryFolders.ts` links saved folder paths to stable source identities.
  The native project broker creates the Game folder tree under the active
  project root and continues to manage shared asset files. Viewport preferences
  belong to the editor profile. Native project writes compare the opened source
  revision under the project's filesystem lock. The existing local recovery
  store carries Game source and its undo/redo when present.
- `runtime/createGameLevelSession.ts` resolves a source level and optional
  spawn, then admits its collision and behavior dependencies. The host
  publishes a candidate at a committed tick boundary. Gameplay mutates only
  the runtime session. Stop drops the session rather than undoing the source.
- The viewport's **Play** starts the selected level at its authored poses.
  **Play Game** and the standalone player's **Start** use
  `createGameLevelEntrySession(project, levelId)` at the saved runtime entry.
  The resolved player's first spawn supplies its initial position and
  checkpoint identity. Playerless scenes start at their authored poses with
  or without an unused legacy spawn. A transition or checkpoint restore that
  specifies a spawn still requires its valid destination and player.
- The current profile supports one moving player, fixed axis-aligned colliders,
  continuous sensors and attached visuals. The game clock uses 60 Hz fixed
  steps, clamps the interactive frame interval, and reports dropped time.
  The replay API consumes tick-stamped edges directly with every tick present.
  A simple example is `createGameLevelSession(project, levelId).step()`.
- The existing 2D Player and Canvas renderer sample each linked composition
  under an instance-local clock. Bodies, visuals, authored behaviors, and
  platform input have separate owners. A browser host owns stage canvas,
  input, audio voice and checkpoint lifetimes.
- Camera2D follow is an optional Level camera record. Bind a Player Actor ID
  in the Camera2D Inspector and set Dead Zone X/Y, Smoothing and Camera
  Bounds. Dead-zone values are projected half extents. A Camera Zone is a
  smaller XY world rectangle inside the Level. Smoothing is a 60 Hz
  exponential time constant in seconds. Zero applies the reachable pose on
  the current tick. The session checks the target after definition resolution
  and samples its post-collision position before animation. Both render hosts
  sample the previous and committed camera centers at the actor interpolation
  alpha.
- Play and the standalone GameRun admit the selected Game's authored display
  size. Session creation, spawn and checkpoint restore set both camera
  endpoints immediately. Preview device dimensions scale the admitted screen.
  A direct example is
  `createGameLevelSession(project, levelId, {}, undefined, undefined, { width: 1920, height: 1080 }).step()`.
  With an omitted design, an isolated session uses the Level dimensions.
  Scene's authored camera and editor navigation remain separately selectable.

### Standalone lifecycle

`runtime/index.ts` exposes `GameRun` and its port types. `load()` stages a
paused world from the saved entry or a verified checkpoint. `step()` consumes
one 60 Hz tick while paused. `resume()` admits the host's elapsed milliseconds
through `advance()`. `stop()` returns to ready and releases visuals, voices
and input. `dispose()` closes the run. Invalid commands carry typed operation
and state information. The browser entry binds the concrete canvas and audio
ports and owns its animation-frame and DOM subscriptions.

```ts
const run = new GameRun(project, gameId, {
  renderer: { load() {}, draw() {}, clear() {} },
  createAudio: () => ({ async unlock() {}, async play() {}, dispose() {} }),
  report: console.info,
})
run.load()
run.step()
run.stop()
run.dispose()
```

[Lifecycle tests](runtime/GameRun.test.ts) verify the headless sequence,
render and audio ordering at world replacement and cleanup after failed
staging. The [build-graph tests](runtime/GameRuntimeBoundary.test.ts) enforce
an acyclic core value-import graph and check browser package boundaries.

## Web and macOS

**Export Web Game…** selects the game containing the current editor level
and packages the game's saved runtime entry and its connected destinations.
The standalone canvas applies the game design size and scaling to the device
area. Older Game sources without display settings keep their level aspect.
The package embeds reachable visual and sound sources, uses the generated
player from `npm run build:game`, and pins the runtime and JSON content with
SHA-256. Extract the four files into a static HTTP directory and open
`index.html`. Use HTTPS or localhost for checkpoint storage. Optional
insecure HTTP hosts can run the game with checkpoint controls disabled.
The browser build precompiles the existing renderer schemas at build time so
its Content Security Policy can keep dynamic JavaScript compilation disabled.

On macOS ARM64, run
`npm run desktop:build:game -- <extracted-web-package> <output-root>`.
The standalone game uses the same package bytes, an isolated player origin,
and the Chromium checkpoint adapter. The local build is ad-hoc signed.
`npm run game:smoke:web` uses the local generated runtime and puts its
fixture, ZIP and browser screenshots under `build/desktop/game-qa`. It plays
the same two-level fixture with keyboard input and with Chromium touch input
in a mobile viewport. The macOS player smoke is
`node packages/desktop/game/smoke.mjs player <application.app>`.

## Scope and checks

The Game technical plan pp. 2, 4–9 and the Game contract v2 §§03–06, 08,
14.3–14.4 and 15.1 informed this slice. The independent collision fixture
places a moving box of half width 1 on a 20-unit path across a sensor
at x=[8,9]. The expected interval is [0.35,0.50]. A wall before the sensor
prevents an event. The 600-tick Valley Gate trace reaches the west spawn
with one transition and leaves the second gate closed.
Linked visual modules and atomic level variants are described in
[the presentation contracts](presentation/README.md).

The production editor's Chromium smoke creates a player, two walls and a
sensor, checks Undo/Redo and one-tick Step, then reopens the saved recovery
session with those objects. The standalone macOS and web smokes exercise the
fixture's gate transition and checkpoint restore. Product acceptance also
requires a two-level game authored through the editor, animation graphs driven
by resolved velocity, a timestamp input bridge, native file checkpoints,
AI, presentation export, advanced physics/Bake, streaming, replication, XR
and distributed jobs. Device performance and cross-platform parity require
their own measurements.
