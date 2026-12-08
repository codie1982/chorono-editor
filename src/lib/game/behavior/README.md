# Game 2D behavior and preview

## Actor parameters and Code Components

Open a shared Object Definition in **Object Workshop → Parameters**. Add a
Number, Boolean, Option or Actor reference, then expose it in the Actor
Inspector. The Inspector can keep the definition default, enter an instance
value or bind to an exposed parameter or compatible numeric component field
in the same Level. Instance values and source links participate in Project
Undo and re-open by ID. The authoring resolver validates type, unit, bounds,
and reference cycles. Play pins the resulting values when it admits the Level.

Create a reusable recipe in **Content Library → Add → Setup Flow**. In
**Structure**, add a `Deck` member and a child `Trim`. In **Parameters**, add a
Number named `Span` in design units. In **Construction**, bind `Span` to the
Deck's Shape width, Collider width, Trigger width or parent-local Y. Then
choose the asset in **Object Workshop → Construction → Reusable Setup Flow**
and map `Span` to the definition's `Width`. Unmapped inputs use the asset
default. Preview shows the generated hierarchy. Apply stores stable generated
member keys and updates all placed Actors in one Project command. Updating
the asset reconciles linked definitions atomically and keeps local differences.
Existing inline Construction bindings still work.

**Visual Code → Parameters → Parameter Value** exposes a Number, Boolean,
Option or Actor reference pin. A design-unit Number connects to existing
Distance pins. Other numbers carry their declared unit. Connect two matching
outputs to **Compare Values**, connect a Boolean to **Branch**, or connect a
value to a compatible **Set Parameter** input. **Set Parameter** uses its
literal if the pin is unconnected. **Read Parameter** remains a shortcut for
comparison with a literal. Writes require **Writable during Play** and a
local input. An incompatible value discards that invocation. Successful
writes belong to the current Level session.

**Content Library → Add → Code Component** opens the TypeScript editor.
Compile using **Validate** or **Apply**, then choose the component in the
Actor Inspector and map its named inputs to fields. For example, map
`enabled` to a writable Boolean parameter initially set to true.

```typescript
function onInteract() {
  if (game.parameter("enabled") === true) {
    game.setParameter("enabled", false)
    game.showHint("Activated")
  }
}
```

The first text profile supports `onEnter` and `onInteract`, literal operands,
`if/else`, comparisons `===`, `<=` and `>=`, and the allowlisted host calls
shown in the editor. The TypeScript parser is an editor dependency. The
compiler lowers text to the same graph source and IR used by Visual Code.
Standalone Player 21 resolves Construction from the pinned project source and
runs the validated behavior program through the same C++/WASM module. A
rejected draft leaves the saved program intact. During paused Play,
explicit **Reload** validates the candidate against the admitted Actor schema
before replacing it. Component inputs, source fields and a running Actor's
state have separate lifetimes.

Duplicating a Level or an Actor subtree maps Actor literals to copied targets
through the concrete behavior binding. The Code Component source and the
shared Visual Code graph retain their original identities.

The first Game 2D profile runs editable switch, door, and pickup graphs. The project owns definitions, levels, graph operations, and entity bindings. The editor resolves component defaults and parent transforms before constructing a Play session. The session owns player and actor state, contact pairs, switch values, door progress, pending level requests, and pickup consumption.

`createGameLevelSession(source, levelId, { spawnId, health, consumed })` validates the selected Level and returns a paused session. The host supplies elapsed milliseconds to `advance` during Play. `step` makes one 60 Hz step while paused. `replayGameTicks` applies ordered keyboard edges to exactly numbered ticks and requires a callback at each level request. The callback creates a paused and validated candidate before replay disposes the previous world. Interactive hosts read requests with `takeLevelRequest` and manage asset loading, activation, and recovery.

~~~ts
const session = createGameLevelSession(project, 'courtyard')
session.input.press('KeyD')
const moved = session.step()
session.input.release('KeyD')
session.stop()
~~~

The controller moves in Level design units, with +x to the right and +y down. Actor velocity is the actual achieved displacement divided by one tick. Solid boxes use a continuous segment interval after expanding by the player's half extents. Triggers sample all accepted path segments. A wall at x = 8 and player half-width 1 produces contact at x = 7. With a 20-unit step from zero this is 35% of the step. A sensor with x extent `[8,9]` reports entry and exit at 35% and 50%, respectively, when the actor is unobstructed.

Graphs admit acyclic v1 or v2 operations. `compileGameBehaviorProgram` checks the source and lowers execution links to zero-based addresses sorted by node ID. V2 has an independent typed data table with Point, Distance and Boolean pins. Unbound or incomplete source can reopen for repair. Play/Build admits only reachable data operands and identifies an invalid Concrete Actor or source at its node and pin. Execution wires, data wires and properties use the same project history.

Runtime evaluation follows previous tick's door completions, current trigger crossings, continuing overlap in stable Actor order, then interaction edges. `GameBehaviorRuntime` stages state changes and host cues. The C++ kernel independently follows numeric addresses and branches. Its single `chorono.visit(pc)` import calls the typed host dispatcher, so a later predicate reads prior staged state within the same invocation. Data reads are memoized within an invocation and share the 4,096-instruction graph budget per tick. The Level bounds dispatch to 256 invocations per tick. A rejected command, exhausted budget or engine fault discards the invocation's staged effects. A pending door request remains at its committed tick until the host acknowledges it. A pickup applies a positive heal once, becomes hidden, and leaves the contact set on the subsequent tick. A checkpoint copies consumed pickup identities by Level.

Editor Play loads the pinned `public/game/chorono-behavior.wasm` before a session starts. Player 4 exports the same bytes as `behavior.wasm` with IR support, registry and ABI at version 2. V1 graphs retain their program encoding. The browser checks module integrity and that the cooked instructions match the pinned source. The native ARM64 shell serves the same files and checks all manifest digests before start. The TypeScript interpreter is the reference engine for replay and headless checks. `replayGameTicks.test.ts` compares all 600 trace entries between the reference and actual C++ module.

Visual Code can arm a breakpoint for every binding of a node or one Actor in a Level. The shared instruction host records the first matching visit and the completed invocation's outcome. `GameSession` pauses after the whole tick commits, retains its contacts and behavior events, and holds a pending level request until Step or Resume. Watch reads the committed Actor frame. The optional trace retains the most recent 256 visits of the current world with a count of overwritten rows. Stop or a successful Level change releases those observations. Breakpoint settings belong to the editor document's live workspace.

While Play is paused, Graph edits publish normal source commands. An explicit Reload compiles the authored candidate and validates it against the active world's pinned Actor and exit bindings, solid geometry, audio dependencies and running state. A successful swap preserves its current tick, Actor IDs and gameplay state. Rejected candidates leave the running revision available and report the related node. Reload applies to the paused world; future worlds continue to resolve from the source pinned at Play start. Opening Visual Code from Inspector or Content Library creates one workspace-owned dialog that survives wide and compact dock layouts.

`npm run build:game:behavior` uses the activated Emscripten 4.0.23 toolchain to rebuild the freestanding module and its metadata. The verified development artifact uses the script's explicit Clang 19.1.7 and LLD 18.1.7 route. `CHORONO_GAME_BEHAVIOR_CXX` and `CHORONO_GAME_BEHAVIOR_WASM_LD` select those executables. The normal Game build checks the binary SHA-256 and C++ source hash recorded in `wasm/behaviorWasmBuild.json`. [WASM linker documentation](https://lld.llvm.org/WebAssembly.html)

## Author a grip-triggered hinge

In Object Workshop add Frame, Leaf and Handle, parent Handle to Leaf, then set the Leaf pivot, starting pose and target angle in Construction. Place the definition in a Level and give its root a Trigger 2D. Link the Player to a 2D composition with a hand layer. In Visual Code choose that layer in **Hand point** and the Handle member in **Grip point**. Wire both points into **Distance 2D**. Feed the result and a 24-du constant into **At most**, then wire the Boolean output into **Branch**. Connect **While Overlapping → Branch → Move hinge**. Choose **When it becomes true**, then **Open once** or **Reverse direction** and a duration such as 48 ticks. **Trace** displays sampled operands and **Watch** displays the root hinge angle.

The host injects `createHandSampler` with the pinned `compositionSources` into `createGameLevelSession`. The sampler reuses ChronoPlayer, timeline and IK evaluation with fixed-tick time. Hand Point supports continuously sampled compositions. State Machine or Trigger-controlled composition poses require the shared Game Animation Controller. Each hand offset is transformed from layer space to centered composition design units, then to the post-physics Player pose. Grip offsets use the concrete member's world pose at invocation start, including a prior invocation's committed instant hinge change. An invocation memoizes its first read of each typed operand. The hinge sweeps the Leaf subtree around the authored parent-space pivot using smoothstep. Reversal starts from the current absolute angle. The frame carries sweep information so interpolation preserves the pivot. Static colliders remain attached to their fixed owners. Play preflight rejects solid boxes or sensors on swept descendants. Reload can use existing admitted sources and hinges. Restart Play to activate newly required sampling or hinge geometry.

## Set and clear an Actor's IK goal

In the Actor Inspector open **Edit IK**, choose a source-authored two-bone chain, and apply a goal. **Actor** and **Attachment Point** use design-unit offsets in the selected target's local axes. An attachment can be an ordinary placed child Actor or an Assembly member. **World Position** uses fixed Level coordinates, with +x right and +y down. The binding and source revisions are admitted at Play start. Named links use IDs through save and Reimport.

In Visual Code, add **Animation → Set IK Target**. Pick the graph's Actor or an explicit configured rig Actor. Choose **Saved Goal** to use its IK Controller target, or select a target for this command. For example, wire a shelf sensor's **On Enter** to reach a moving item with an arm chain and **On Exit → Clear IK Target** to release it. The same operations support a leg chain targeting a step. When an Actor has several configured bindings, choose an **IK Chain** on each Set or Clear node. The upper joint’s stable layer ID identifies the chain. A node with no chain selection resolves when its Actor has one configured chain. Runtime goals belong to their Actor and chain in the current Level session. A fault discards the invocation's goal changes. The last successful command for each Actor-chain pair in fixed dispatch order wins. Its pose changes on the next completed tick and uses the authored Blend In or Blend Out duration. The pose returns to the source animation after release.

Player 19 pins behavior registry 5 and reads multi-chain Actor bindings. Player 18 ships the original single-chain contract. The compiler retains distinct IK operations. ABI 2 executes their bounded action paths and the host handles the checked operands by instruction address. Both render hosts receive the same sampled pose. [Runtime tests](../runtime/GameIKSession.test.ts)

### Read a solved chain from Visual Code

In **Animation**, add **IK Tip Position**, **IK Target Distance** or **IK
Target Active**. Choose the graph's Actor or a named rig Actor in your Level,
then select its **IK Chain**. The **World tip** output is a 2D point in Level
design units after the committed tick's physics, animation and IK solve. It
also follows the source animation when the Game target is inactive. **Distance**
is the actual distance from that tip to the active, unblended Game goal. During
a blend or on an unreachable target it can remain above zero. **Active** stays
true during blend-out until the release envelope reaches zero.

Connect **Active** to a Branch. On its **True** path, use **At most** with
**Distance** and your design-unit threshold. Reading **Distance** without an
active goal produces a diagnostic at that node and discards the invocation.
Connect **World tip** to **Distance 2D** to compare it with another world point.
**Trace** shows each evaluated point, distance and Boolean. Commands from the
current tick change what the next tick solves and reports.

TypeScript Code Components use the same reads on their bound Actor. Use
the upper joint's source layer ID, or omit the argument on a single-chain
Actor. To compare two tips use
`game.distance2d(game.ikTipPosition("arm-upper"), game.ikTipPosition("leg-upper"))`.
The active test guards the distance in a nested condition.

```typescript
function onInteract() {
  if (game.ikTargetActive("arm-upper")) {
    if (game.ikTargetDistance("arm-upper") <= 5) {
      game.clearIKTarget("arm-upper")
    }
  }
}
```

## Pause from a Visual Code graph

Bind Visual Code to an Actor with a trigger. In the palette, **Game Flow → Pause Game** adds a v2 instruction. Wire **On Enter → Branch → Pause Game**, connecting a Boolean value to **Condition** and the **True** execution pin to Pause Game. Assign a Pause UI Screen in **Game Settings → Gameplay** with a button bound to **Resume**. Play and Player 14 use the same command. The edited graph, its roles and optional menus belong to the project source.

The TypeScript compiler emits opcode 12, and the C++/WASM kernel runs the same host instruction as the reference engine. A successful invocation stages one request with its source and completed tick. A later failure in that invocation discards the request. Stable event order chooses the first successful request per tick. A debugger hit retains that tick for inspection. Resume from the debugger releases the request, then the authored UI's Resume releases the simulation. Explicit debugger Step acknowledges the pending Flow request and advances one tick while the debugger remains paused. A level request held by authored Pause waits for Resume. Offline replay records the request and executes the following tick without a wall-clock Pause.

**Trace → Committed Game Flow requests** shows the admitted request and links to the source node. The shared Flow transport clears held gameplay input on Pause and Resume. The Pause screen's independent presentation clock continues while simulation waits. Standalone Player 14 pins registry 3 and ABI 2. The macOS shell continues to serve older packages with their pinned scripts and modules.

## Finish Game and Result

Add **Game Flow → Finish Game** in Visual Code, set **Game outcome** to Won or Lost, and connect an event such as **On Enter**. TypeScript Code Components can call `game.finishGame("won")` or `game.finishGame("lost")`. Player 23 uses behavior registry 8. The compiler emits opcode 16 and the ABI 2 action adapter runs the checked operand through the same bounded C++/WASM control path as other host actions.

The first committed Flow request at a tick owns transport. Finish holds the terminal tick and discards a pending exit at that boundary. The independent Result screen clock continues. Retry prepares a fresh entry at the authored spawn and keeps the terminal world when preparation fails. [GameRun lifecycle checks](../runtime/GameRun.test.ts)

This profile supports fixed axis-aligned solid boxes, sensors, one moving player, and bounded synchronous graph operations. Keyboard and touch state are sampled in host delivery order. Timestamp remapping, dynamic rigid bodies, general graph functions and async continuations require additional profiles. See the Game technical plan pp. 4–7 and Technical Contract v2 §§ 7–8, 14.4, 15.1 and 25.1–25.2.

### Game Data

The **Set Game Data** node writes a Game Settings field by stable ID. A Number supports Set and Add. Boolean and Text support Set. Code Components expose `game.setGameData(fieldId, value)` and `game.addGameData(fieldId, amount)` for literal IDs and operands. The compiler validates the field against the selected Game. The invocation leaves its staged writes unpublished on failure. Player 26 introduced opcode 17 through the ABI 2 host-action control path. [HUD authoring and lifecycle](../ui-screen/README.md#hud-ve-veri-bağları)

### HUD events and commands

**Send HUD Event** stages one pulse by composition and published Motion event input ID. **On HUD Command** runs on the local Player's graph at the next simulation tick. **Match HUD Command** branches by composition and published output ID. The action recorder carries the ordered command addresses with that tick. Player 27 uses the existing WASM host action and branch shapes. A Code Component can send a pulse through `game.emitHudEvent(compositionId, portId)` and handle an activation through `onHudCommand()`. [HUD authoring](../ui-screen/README.md#motion-game-interface)
