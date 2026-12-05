# Standalone macOS game

On Apple silicon macOS, export a Game web package from the editor, extract the ZIP, then run:

```sh
npm run desktop:build:game -- /path/to/extracted-game /path/to/output
```

The input folder contains `index.html`, `manifest.json`, `game.js` and `game.json`. Player 3 through Player 21 packages include `behavior.wasm` as the fifth file. The packager verifies the web manifest's SHA-256 values, the entry's pinned module script and the behavior versions before copying the verified bytes into the repository's pinned Electron distribution. The command prints the `.app` path after publication. Each completed artifact gets a distinct output directory. These local builds are ad-hoc signed and distribution or notarization is a separate step.

The app uses its own profile keyed by the stable game ID. A sandboxed renderer loads the package from the secure `chorono-game://player` origin. The native process serves the prevalidated manifest file set and enforces the offline resource policy. Player 3 through Player 21 permit WebAssembly compilation and serve the module as `application/wasm`. The game runtime retains normal browser storage in that private profile. Passing Electron a separate `--user-data-dir` selects a distinct profile for testing.

The packaged runtime resolves the Game's recorded Start → Load Level route and the level's Camera2D using the same source as editor Play Game. Player 2 also draws Shape2D geometry and saved 2.5D levels using the editor's planar projection. Player 3 adds the shared behavior interpreter and carries its compiled program catalog. Player 4 adds typed data pins and Assembly hinge playback through the ABI 2 module. Player 5 supports fixed-tick Animation Controller. Player 6 adds Side Scroller, Jump input and Grounded animation. Player 7 applies per-Game keyboard, gamepad and touch bindings. Player 8 adds post-collision Camera2D follow. Player 9 draws the configured screen-space Health HUD with its optional 2D composition. Player 10 admits linked analytical Particle Emitter Actors. Player 11 renders authored planar point lights in the world pass. Player 12 draws the UI Screen selected in Game Settings and resolves authored health bindings plus linked numeric 2D parameters. Player 13 opens an authored Pause screen with an independent presentation clock and native focusable actions. Player 14 lets a bound Visual Code graph request Pause at a committed tick. Player 15 can render a directly linked 2D Motion Graphics composition as the HUD. Player 16 renders linked 2D Motion layers and groups as world Actors. Player 17 samples continuous Speed Blend and a shared 2D gait phase. Player 18 adds 2D IK goal selection and Visual Code goal commands with behavior registry 4. Player 19 addresses multiple IK chains on one Actor with behavior registry 5. Player 20 adds versioned Actor parameters, parameter-driven Construction and Code Components with behavior registry 6. Player 21 adds reusable Setup Flow assets and typed parameter data pins with behavior registry 7. The macOS shell accepts Player 1 through Player 21 packages and serves each manifest's pinned script. Scene JSON clients have separate support entries in [the playback matrix](../../../compatibility/playback.json).

Use `node --test packages/desktop/game/package.test.cjs` to check package integrity, the file allowlist and the protocol response policy without launching an app.

Run `node packages/desktop/game/smoke.mjs editor-camera-follow '/path/to/Chorono Editor.app'` to author the camera, two off-frame markers and a collision wall through editor controls. The test verifies camera damping, the persisted 16:9 and 9:16 design widths, saved linkage, source history, and cropped pixels over static HTTP and in the ARM64 game shell. Results go to `build/desktop/game-qa/camera-follow-*`.

Run `node packages/desktop/game/smoke.mjs editor-hud '/path/to/Chorono Editor.app'` to author the HUD through Game Settings, link editable 2D artwork and verify saved placement, Undo and the live 85 → 100 heal. The test samples the HUD and moving world in Chromium and the ARM64 game shell. Results go to `build/desktop/game-qa/screen-hud-*`.

Run `node packages/desktop/game/smoke.mjs editor-emitter '/path/to/Chorono Editor.app'` for keyboard Create, Content Library placement, Scene-only guides, Undo, portable reopen and paused Game frame sampling at fixed ticks. The same two Actors play from one packaged composition in Chromium and the ARM64 game shell. Results go to `build/desktop/game-qa/particle-emitter-*`.

Run `node packages/desktop/game/smoke.mjs editor-light2d '/path/to/Chorono Editor.app'` to author and persist a light, verify Scene overlay selection and independent visibility, and compare a known radial gradient in the editor, Chromium, and the ARM64 player. Results go to `build/desktop/game-qa/light-2d-*`.

Run `node packages/desktop/game/smoke.mjs editor-ui-screen '/path/to/Chorono Editor.app'` to build a HUD from blank through Content Library. The smoke checks text and shape anchoring against the visible safe area, the portrait device preview and authored portrait preset, keyboard editing at 200% zoom, and Undo/Redo. It saves both portable JSON and a native folder project and reopens each in its own fresh profile. Captures and measured bounds go to `build/desktop/game-qa/ui-screen-authoring-*`.

Run `node packages/desktop/game/smoke.mjs editor-ui-screen-hud '/path/to/Chorono Editor.app'` to create an empty HUD, bind its layers and an animated 2D source, then assign it in Game Settings. The fixture starts health at 85 and uses a sensor to reach 100 as the camera follows the player. The smoke checks painted text, fixed right-aligned fill geometry, animated source pixels, Undo/Redo, reopening, and source preservation through test data and Play. It loads the exact exported package in Chromium and in the ARM64 player. Captures and measured values go to `build/desktop/game-qa/bound-ui-screen-*`.

## Visual Code editor acceptance

Run `node packages/desktop/game/smoke.mjs editor-visual-code '/path/to/Chorono Editor.app'`. The test opens a graph from Content Library and another from an Actor, edits execution wires, validates IR, tests Undo and reopens a saved folder in a clean profile. It runs the authored graph in editor Play and in the exported package over static HTTP. Screenshots and the saved graph, program and module identities go to `build/desktop/game-qa/visual-code-*`.

The same test arms a Level-scoped breakpoint, checks the completed tick and its instruction trace, and reads Watch at 200% while the dock resizes. It steps once, rejects an unsupported collider reload, verifies the pinned effect is unchanged until explicit Reload, and checks that the accepted revision produces the edited hint. The original export runs in static Chromium and an ARM64 app from the same package bytes.

Run `node packages/desktop/game/smoke.mjs editor-typed-grip '/path/to/Chorono Editor.app'` to wire a typed Hand Point, Grip Point and distance check to a Construction hinge. The test checks actual Trace values, committed angles in Watch and the open hinge's rendered position in Chromium and a macOS ARM64 app packaged from the same ZIP. Screenshots and measured results go to `build/desktop/game-qa/typed-grip-*`.

Run `node packages/desktop/game/smoke.mjs editor-animation-controller '/path/to/Chorono Editor.app'` to bind an Actor to its 2D State Machine, observe a fixed-step crossfade and clip finish, follow the source to the 2D editor, and reopen the binding from portable JSON. The exported ZIP is tested in static Chromium and the standalone ARM64 app. The captures separate Actor movement from the local animation pose and compare a second stationary Actor using the same source. Evidence is written to `build/desktop/game-qa/animation-controller-*`.

Run `node packages/desktop/game/smoke.mjs editor-side-scroller '/path/to/Chorono Editor.app'` to create a Side Scroller in the Setup wizard, bind a shared Jump clip in the Controller, and inspect landing in State Trace. The ZIP is exercised through keyboard, the Jump control and a simulated standard gamepad report in static Chromium and the standalone ARM64 app. Evidence is written to `build/desktop/game-qa/side-scroller-*`.

Run `node packages/desktop/game/smoke.mjs editor-input-map '/path/to/Chorono Editor.app'` to remap Interact in the native editor and reopen the source with its active Game. Test Input observes the unsaved remap, standard gamepad calibration and the transport trace. Preview verifies the 9:16 frame with an independent input filter and tests Auto device switching. The same export drives the authored action with the keyboard, a standard gamepad report and the touch HUD in Chromium and the ARM64 app. Screenshots and measured results go to `build/desktop/game-qa/input-map-*`.

## Scene tools editor acceptance

Run `node packages/desktop/game/smoke.mjs editor-tools '/path/to/Chorono Editor.app'` with a packaged editor. The test authors a linked Actor and a child collider through the editor, exercises the right rail and keyboard at 200% zoom, checks draft and committed coordinates, tests Undo/Redo, and reopens the saved project in a clean profile. Screenshots and the observed source IDs go to `build/desktop/game-qa/scene-tools-*`.

Run `node packages/desktop/game/smoke.mjs editor-transform '/path/to/Chorono Editor.app'` for the captured Move, Rotate, Scale and Pivot gestures. It also exercises isometric picking, keyboard Apply at 200%, Escape, pointer-capture loss, linked visual identity, collider diagnostics, and saved pivot data in a clean profile. Results and native window images go to `build/desktop/game-qa/scene-transform-*`.

Run `node packages/desktop/game/smoke.mjs editor-multiselect '/path/to/Chorono Editor.app'` to exercise shared Explorer and viewport selection, a parent and child selected together, group Move and Mirror, atomic collider rejection, and a keyboard edit in a mixed Inspector field at 200%. Native captures and observed poses go to `build/desktop/game-qa/scene-multiselect-*`.

Run `node packages/desktop/game/smoke.mjs editor-profiles '/path/to/Chorono Editor.app'` to create all four shapes with fitted colliders, cancel and apply a profile change, test Undo/Redo and create a level from the Game Settings default. The smoke reopens the project in a clean editor profile and compares Scene, Play and static Chromium output. Native and web captures go to `build/desktop/game-qa/scene-profiles-*`.

Run `node packages/desktop/game/smoke.mjs profile-player /path/to/level-profile.chorono-game.zip` to package that exact fixture on macOS ARM64, compare its bundled files byte for byte, and verify the projection and shapes in the standalone app.

Run `node packages/desktop/game/smoke.mjs editor-collision '/path/to/Chorono Editor.app'` to exercise the real Collision Editor. It compares saved and draft XY geometry, checks keyboard focus at 200%, verifies linked scope and one-step Undo, tests fixed Boxes and Sensors in Test Sweep and Play, and opens the saved folder under a clean editor profile. Photos of the native viewport and measured values go to `build/desktop/game-qa/scene-collision-*`.

Run `node packages/desktop/game/smoke.mjs editor-workshop '/path/to/Chorono Editor.app'` to build an assembly from an empty Object Definition, preview a fixed hinge and its child pose, and apply the draft at 200% zoom. It places two linked copies, edits their shared source, checks override and ID preservation in Undo/Redo, and compares the reopened Scene and Play with the static package. Native and Chromium captures go to `build/desktop/game-qa/object-workshop-*`.

Run `node packages/desktop/game/smoke.mjs workshop-player /path/to/object-workshop.chorono-game.zip` to repackage that editor output byte for byte as a standalone macOS ARM64 game. The target checks the same member colors and posed geometry in the native player.

## Pause screen acceptance

Run `node packages/desktop/game/smoke.mjs editor-ui-screen-pause '/path/to/Chorono Editor.app'` to create and assign HUD and Pause screens in the built editor, verify Undo and portable reopen, and exercise the same ZIP in Chromium and the standalone ARM64 player. Visual Code connects **On Enter** to **Branch** with a Boolean condition, then connects **True** to **Pause Game**. The editor smoke inspects the committed request and the same-tick breakpoint before releasing it into the authored Pause screen. All three hosts check a frozen world over 120 presentation frames, the running Pause artwork and Resume. Input checks include keyboard and pointer, Chromium touchscreen emulation, standard gamepad reports and focus restoration. Screenshots and measured results go to `build/desktop/game-qa/pause-screen-*`.

Run `node packages/desktop/game/smoke.mjs editor-composition-hud '/path/to/Chorono Editor.app'` to select a complete 2D Motion Graphics HUD from Game Settings and bind a numeric parameter. It verifies one Undo step, portable reopen, **Open 2D Source**, and the same source-only HUD in the editor, static Chromium and standalone ARM64 Player 15. Captures and measured health-dependent pixels go to `build/desktop/game-qa/composition-hud-*`.

## G1 browser workload

Build the current player with `npm run build:game`. With other builds and tests idle, run `npm run game:smoke:web -- --baseline` for a 60-second warm-up and 120-second sample. The benchmark opens a genuine static package containing 100 linked 64 × 64 animated compositions. The report, package and checked frame are written to `build/desktop/game-qa/g1-sprite-baseline-*`.

The defaults use headless Chromium, a 1280 × 720 CSS viewport and DPR 1. Set `CHORONO_GAME_BASELINE_HEADED=1` for desktop Chromium. `CHORONO_SMOKE_CHROME` can select an installed Chromium executable. Add `--dry-run` after `--baseline` for the one-second functional check. Window frame intervals measure browser scheduling cadence. The report lists simulation, compositor and resource counters that the packaged host does not expose.
