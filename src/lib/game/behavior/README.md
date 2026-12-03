# Game 2D behavior and preview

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

Graphs admit acyclic version-1 operations. The compiler validates node links, operation arguments and per-entity references. Runtime evaluation follows previous tick's door completions, current trigger crossings, then interaction edges. A graph invocation first stages state changes and host cues. An invalid collider command discards the staged changes and emits a diagnostic containing entity, graph and node IDs. A door request remains pending at its committed tick until the host acknowledges it. A pickup applies a positive heal once, becomes hidden, and leaves the contact set on the subsequent tick. A checkpoint copies consumed pickup identities by level.

Door motion uses integer ticks and smoothstep. A 48-tick door at 24 ticks shows half its open angle. A toggle can reverse from that pose, while an open-once gate ignores additional presses after opening starts. The frame exposes only presentation progress and angle. Collider state changes are explicit graph operations at the tick boundary.

This profile supports fixed axis-aligned solid boxes, sensors, one moving player, and bounded synchronous graph operations. Keyboard and touch state are sampled in host delivery order. Timestamp remapping, dynamic rigid bodies, general graph functions and async continuations require additional profiles. See the Game technical plan pp. 4–7 and Technical Contract v2 §§ 7–8, 14.4, 15.1 and 25.1–25.2.
