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
**Create Game** adds the game and its first level in one Undo step. The
Top Down template also places a player. Open **Game → Game Settings…**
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
composition or model, or **Place in level** for a 2D composition or
Object Definition. Saved viewport captures supply card previews. Stable
asset IDs keep source links valid when folders change.

Open **Viewport Settings** to select 2D or an isometric 2.5D inspection
view and set a temporary 16:9, 9:16, 1:1 or custom preview frame. Set the
project's design resolution and Fit, Fill, Stretch or Integer scaling in
**Game Settings → Display & Window**. The viewport transforms level
positions into this frame and converts drops back into level coordinates.
With Realtime enabled, the viewport shows measured presentation FPS.
Play uses the fixed 60 Hz simulation clock, including on slower displays.
3D view requires the future spatial Game renderer.

Open **Object workshop** on a selected object and add **Player motion**.
The registry requires a box collider and creates the missing provider in the
same command. A static object's collider and trigger can coexist. The
registry reports a moving trigger conflict and prevents removal of a provider
still required by player motion. Each object has its intrinsic Transform2D
in its single parent-local source pose. Registered numeric fields share their
unit, bounds, step and defaults with the Inspector and source validation.

**Create definition from object** moves the object's owned components into a
shared definition. **Edit definition components** updates that shared source
under its current revision. The displayed definition value remains visible
when a linked scene instance differs. Use the field reset to resume inherited
values. Older full component overrides retain their IDs and ownership.
Their field reset copies the definition's current value. The component reset
resumes inheritance for the whole role.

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
- The current profile supports one moving player, fixed axis-aligned colliders,
  continuous sensors and attached visuals. The game clock uses 60 Hz fixed
  steps, clamps the interactive frame interval, and reports dropped time.
  The replay API consumes tick-stamped edges directly with every tick present.
  A simple example is `createGameLevelSession(project, levelId).step()`.
- The existing 2D Player and Canvas renderer sample each linked composition
  under an instance-local clock. Bodies, visuals, authored behaviors, and
  platform input have separate owners. A browser host owns stage canvas,
  input, audio voice and checkpoint lifetimes.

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
