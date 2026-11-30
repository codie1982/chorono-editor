# Runtime scene compilation

`RuntimeSceneCompiler` is the authoritative source-to-player field boundary.
Both `RuntimeOptimizer`/`RuntimeExporter` and the legacy `exportToRuntime`
adapter call it before applying their target-specific track policies.

Data flow:

1. An immutable `ChronoScene` snapshot enters `RuntimeSceneCompiler.compile`.
2. Player-visible composition, media assets, layers, timelines, parameters,
   bindings, parameter wires, state machines and initial state are retained.
3. Authoring provenance, editor guides/collections and physics ownership or
   recipe records are removed. Committed physics remains playable because its
   ordinary transform/opacity tracks stay in the timeline.
4. Audio is excluded by default and delivered by the separate WAV mixer. The
   explicit `includeAudio` option is for callers that own an audio-capable
   runtime contract.
5. A target optimizer may sort/deduplicate keys or bake supported signal
   tracks without creating another scene-field allowlist.

The compiler is stateless, owns no resources and does not mutate or clone the
source deeply. It preserves composition-pixel coordinates, millisecond times,
key identities and unwrapped degree values. Layer `hidden` is visual state and
is retained; locks, selection/solo/frozen affordances and editor-only input
expressions are removed.

For a 3D layer, the compiler retains the active camera ID and the camera’s
world position, aim point, roll and projection. It drops the editor's free
or targeted mode selector and Area Light coverage records. Punctual lights
remain in the player scene. Portable editor saves retain these authoring
fields and Area coverage dimensions.

Minimal use:

```ts
import { defaultRuntimeSceneCompiler } from './RuntimeSceneCompiler'

const runtimeScene = defaultRuntimeSceneCompiler.compile(sourceScene)
player.load(runtimeScene)
```

File, JSON Inspector and MCP call `runtimePackageInScope`. It validates and
compiles the same runtime package, then embeds only retained local media.
The package records embedded/external dependencies and the separate audio
policy. `fetchPlaybackScene` accepts the v1.0 package and bare legacy scenes,
and resolves external asset URLs against the final response URL.
