# Chorono repository instructions

## Mandatory branch and worktree preflight

- The active integration branch is recorded in [`.development-branch`](.development-branch), currently `codex/v0.6.3/hub-sync-consent`. An ordinary implementation, fix, documentation or refactor request inherits this target.
- Before editing, installing, starting a server, building or committing, inspect `git branch --show-current`, `git status --short --branch` and `git worktree list --porcelain`. Use the existing target checkout if present. Never reset another worktree, move its local changes or duplicate a checkout.
- **Use the primary working directory for v0.6.3. Do not create a linked worktree for this version.** For ordinary development, if the target branch is not checked out and the primary checkout is clean on `main`, run `git switch --no-overwrite-ignore codex/v0.6.3/hub-sync-consent` there. When the version branch is an ancestor of local `main`, run `git merge --ff-only main` to pick up the integrated changes. Preserve any divergent commits. For an authorized local integration, switch the clean primary checkout back to `main` before merging and leave it on `main` afterwards.
- In the chosen checkout, run `npm run branch:check`. Run `npm run branch:setup` once per clone, and again after relocating the version worktree. The installed pre-commit hook applies to all linked worktrees and rejects accidental commits on other branches.
- Preserve unrelated local changes. A dirty target worktree is not a reason to fall back to `main`. If the target branch is missing, inspect the repository history and remote before creating it from the agreed version base; do not silently restart version development from `main`.
- Sync direction is `main` into the active version branch. Version development goes back to `main` only as part of a user-authorized integration/release. An earlier merge or cleanup request does not authorize future development on `main`.
- For an already authorized release, integration or temporary feature branch, use `CHORONO_ALLOW_BRANCH=<exact-current-branch>` for that command only, after verifying the intended branch/base. This is an explicit exception, not a persistent setting; do not disable hooks. Existing authorization is sufficient and must not trigger a redundant approval question.
- Finish by reporting the actual branch and commit. When the next version becomes active, update `.development-branch` deliberately and reinstall the hook from its checkout.

## Primary checkout and worktree lifecycle

- **“Main’e al”, “main dalına al”, and “main’e merge et” mean the local `main` branch in the primary working directory. Perform the local integration from that directory.** Verify the primary checkout from the first record of `git worktree list --porcelain` and confirm that `main` is checked out there before integrating. Push, PR creation and merging GitHub's `main` require explicit authorization for those actions.
- Use named branches other than `main` in linked worktrees. Reserve `main` for the primary checkout. If a linked checkout already holds `main`, verify and preserve any local work there before releasing the checkout, then open `main` in the primary directory. Keep Git's checkout protection enabled.
- After verified integration into the primary `main`, inspect the source worktree's branch, commit, local changes, untracked files and ignored content. Exclude unused, reproducible dependencies and caches such as `node_modules`, `.next`, and confirmed build-cache subdirectories from its archive. Inspect `build` selectively. Preserve projects, scenes, source assets, requested packages and renders, and files required by active processes.
- Preserve the source branch name, exact commit, local edits and required artifacts in a restorable archive. Verify the archive before removing the integrated worktree's registration. Verify the remaining worktrees and report the local `main` commit and archive path.

## Version branches and release flow

- Keep one integration branch per editor version, named `codex/editor-vX.Y.Z` by default. Work on the target version's branch by default. The explicitly selected v0.6.3 branch is `codex/v0.6.3/hub-sync-consent`.
- Create temporary feature or fix branches from the target version branch when isolation is useful. Merge completed work into that version branch after its checks pass. Use the same version branch as the base for feature PRs.
- Run the combined regression suite on the integrated version branch and record the acceptance results against its commit. Apply release fixes there and rerun the affected checks on the updated candidate.
- During an explicitly authorized GitHub release, merge the accepted version branch into GitHub's `main` through the release PR. If the target changes the combined result, validate the updated release candidate before merging. Tagging and publishing follow the release instructions.

## Software engineering standards

These are the repository's canonical coding rules, agreed on 6 November 2026. They apply to new work and relevant changes to existing code. Keep Claude/Codex instructions and technical documentation consistent with this section. A future maintainer must be able to understand the implementation from the repository without private chat history or agent memory.

### SOLID and responsibility boundaries

- **Single responsibility:** Give each class, function and module one cohesive reason to change. Separate domain calculations, conversion, persistence, rendering, UI interaction and job orchestration.
- **Open/closed:** Put genuinely variable algorithms and backends behind small contracts and strategies. Add an implementation through that contract; avoid duplicating the caller's workflow for each algorithm.
- **Liskov substitution:** Implementations preserve the contract's input/output meaning, units, ownership, mutation, ordering and failure behavior. A backend that cannot satisfy a capability reports that explicitly.
- **Interface segregation:** Consumers depend on the operations they use. Keep geometry queries, rendering, asset loading and solver control distinct rather than requiring every implementation to support all operations.
- **Dependency inversion:** Domain services depend on contracts; composition/bootstrap supplies storage, renderer and platform implementations. Keep React, browser/GPU handles, transport and filesystem details out of reusable numerical code.
- Use purposeful class hierarchies with an abstract base for shared behavior. Prefer composition for interchangeable policies. Stateless mathematical helpers and immutable data records may remain functions/types; do not add a class hierarchy without a real responsibility.
- Encapsulate mutable class state with private fields and meaningful accessors/operations. Expose readonly data where appropriate. Accessors must preserve invariants; avoid unrestricted setters that bypass validation or ownership.

### Module, package and directory ownership

- Each feature or package owns its implementation in a cohesive directory, including its types, algorithms, adapters, converters and tests where needed. Add subdirectories as responsibilities emerge; do not scatter a feature across unrelated utility folders.
- Extend existing feature roots first, such as `src/lib/geometry`, `spline`, `animation`, `render`, `asset`, `export`, `player` and `editor`. Feature-specific UI stays in the corresponding component/hook area.
- Use `core` for foundational contracts and lifecycle abstractions. Shared mathematics belongs in the geometry/math domain; feature business rules, React panels and concrete renderer/solver implementations do not belong in core.
- Put reusable utilities in focused utility classes/modules within their owning domain. Use an application-wide utility location only for genuinely domain-independent behavior. Keep responsibilities such as geometry, sorting, identifiers and collections separate; do not create a single catch-all utility class.
- Put representation conversion in named converter classes/modules near the owning domain, such as shape-to-path, contour-to-mesh or versioned scene conversion. Keep file/network loading, UI commands and simulation orchestration separate. Document conversion loss, coordinate/units changes and diagnostics.
- Application code uses a module's public contract. Limit cross-feature deep imports into implementation details. Keep dependency direction acyclic and use adapters at integration boundaries.
- A cohesive directory does not require a separate npm package. Create a workspace package only for a justified distribution, dependency or runtime boundary; preserve the existing CLI layout and generated-file workflow.
- Current `types/core.ts` and some `core` interfaces contain 2D dependencies. Treat neutral shared-core boundaries as a gradual extraction target; preserve old imports and serialized formats while migrating relevant code. Do not move the entire application merely to match a proposed directory tree.

### Reuse before creation

Before introducing a general function, algorithm, class or converter:

1. Search the repository with `rg`/`rg --files`, including the owning domain, existing utilities, converters and tests.
2. Read candidate implementations and their contracts. Reuse a suitable implementation from its existing owner instead of copying it.
3. If it lacks a needed capability, extend it with compatible semantics, options or an implementation of its existing contract. Cover the new behavior and preserved callers with meaningful checks.
4. If the required semantics cannot remain compatible, add a clearly named implementation or version, explain the difference and provide a migration/adapter where needed. Do not silently change existing callers.
5. Keep one authoritative implementation for each shared behavior. Route affected callers through it when within scope; document any deliberately staged migration.

For sorting, reuse the language/library operation or existing sorting utility when it satisfies the contract. Repeated domain rules such as keyframe ordering/tie handling belong in one domain helper/comparator. If distinct sorting algorithms are required, put each algorithm in its own implementation class/module behind a common strategy contract. Callers select the strategy without reimplementing sorting. Document stability, tie policy, mutation, input/output and relevant complexity; do not implement custom algorithms merely to wrap an ordinary sort call.

### Size and exceptions

- Target **at most 300 lines of implementation code per class**. Documentation, blank lines and generated code are excluded from this implementation-size target; substantial documentation is explicitly welcome.
- Keep files and functions cohesive as well. Do not hide excessive responsibility by putting many classes in one large file, moving methods into arbitrary fragments or introducing forwarding layers only to satisfy a line count.
- Split growing classes by responsibility, such as geometry algorithm, converter, resource owner and orchestration. Preserve their public contract during extraction.
- Exceptions are allowed for justified algorithm cohesion, generated/integration constraints, compatibility or measured performance. Explain the specific reason near the class and in the change description, including a follow-up boundary if relevant. Routine exceptions do not require a separate user approval step.
- Existing large files are migrated incrementally when the relevant responsibility is changed. This rule does not authorize an unrelated repository-wide rewrite.

### Editor numeric controls

- Use the shared `ScrubInput` for new editable numeric settings. Pass the field's units, bounds and steps where applicable. This keeps horizontal scrubbing, keyboard entry and FX consistently available. Pass `resetValue` when a field has an authored default so right-click resets it. Use the field's registered property path for saved scene formulas and standalone calculation for tool settings. A range slider may accompany the shared field when useful.

### Class and function documentation

- Document new or materially changed classes and functions above their declarations using clear JSDoc/TSDoc. Documentation may be longer than the implementation when the contract needs it; the previous blanket prohibition on comments no longer applies.
- Class documentation explains responsibility, collaborators, invariants, lifecycle/resource ownership and intended use. State whether instances hold mutable state and what is shared between instances.
- Function documentation explains purpose, parameters, return value, preconditions, supported cases, mutation/side effects, failure/diagnostic behavior and important edge cases. State coordinate space, units, time basis, ordering and determinism where relevant.
- Numerical/geometry documentation states tolerances, degenerate cases, topology assumptions and algorithm limitations. Explain non-obvious derivations and link primary references when relying on a published method.
- Async/resource APIs document cancellation, stale results, acquire/release/dispose, cache invalidation and ownership of returned buffers. Converters document what is preserved, approximated or lost.
- Include examples when they resolve ambiguity. For short obvious private helpers, a precise contract sentence is sufficient; do not fill comments with repeated names or unsupported performance claims.
- Update documentation with behavior changes. Mark proposed APIs as proposals and document actual public paths/capabilities. Add inline explanations for non-obvious decisions, constraints and workarounds.

### Shared 2D / 2.5D and future mode foundations

- Reuse common calculations, topology, validation, resource management and meaningful rendering preparation across animation, boxed 3D content and future modes. Build shared code from concrete consumers. Track 2D features in `docs/tr/production-2d-roadmap.md` and 3D features in `docs/tr/production-3d-roadmap.md`; the planned boxed 3D layer does not activate a full game engine or independent 3D workspace.
- Keep topology connectivity separate from vertex positions, dimensional attributes, transforms and renderer state. A shared triangle/quad topology may serve 2D and 3D positions through explicit adapters. Keep UV, normals and solver rest data in appropriate typed payloads.
- Preserve explicit 2D affine and 3D matrix/projection contracts. Do not add z to every legacy 2D transform or use unrestricted casts to make incompatible vectors/renderers appear interchangeable.
- Share dimension-independent algorithms and buffer/command preparation where their semantics match. Canvas2D composition, GPU depth/camera/material evaluation and platform drawing remain backend adapters. One renderer is not assumed to satisfy every backend's capabilities.
- Keep fixed-topology mesh deformation distinct from variable-topology Blob/fluid surfaces. Reuse contour/triangulation helpers through contracts rather than forcing both into one incompatible cache format.
- Persist versioned serializable source data, stable IDs and cache/asset manifests. Keep runtime classes, DOM/GPU objects and dense per-frame buffers outside ordinary scene JSON and undo snapshots; manage their ownership and budgets explicitly.

### Cross-surface feature acceptance

- For each new or materially changed feature, audit its public fields, operations and events across Inspector/Timeline/FX, Wire Parameters, State Machine (parameters, guards, actions and state-owned timelines), MCP tools and SceneAPI Script. Include affected preview, save/reopen, Player/runtime and export paths in the same change.
- Expose each applicable capability through the owning schema, typed channel or validated command. Use stable IDs, matching units and the same validation, Undo and evaluation contracts across entry points. Publish the actual MCP schema and QuickJS SceneAPI capability, and update the distributable skill and reference docs in the same change.
- Record supported, intentionally unsupported and inapplicable surfaces with the reason and user-visible behavior. Verify supported create/edit/read/playback paths and explicit rejection of unsupported operations. A visible picker entry or registered tool alone does not complete acceptance.

### Verification and maintainer handoff

- Every change description explains the problem, owning module, reused/extended helpers, public contract changes, validation and material limitations. Explain justified size or architecture exceptions.
- For a new subsystem, document its entry points, dependencies, data flow, lifecycle, coordinate/time conventions and a minimal working usage example in repository documentation. Record architecture decisions that affect future consumers.
- Verify shared algorithms with meaningful invariants and edge cases; test affected adapters/old callers when changing contracts. Follow the implementation checks below and inspect real rendered output for rendering changes.
- Finish a new layer end to end: schema/defaults, commands, property controls, clone/instance, selection/bounds, renderer, portable save/load and supported runtime/export capabilities. A registry entry alone is not a completed layer.
- Keep code, examples, migration notes and public API/skill documentation synchronized. Repository files are the source of truth; agent memory is supplementary.
- Record Player, runtime and SDK compatibility by package version in [compatibility/playback.json](compatibility/playback.json). When a release changes playback support, update its feature entries and run `npm run compat:check -- --workspace ..` to check the sibling repositories together. Follow the [Player and SDK versioning guide](docs/tr/player-sdk-uyumlulugu.md) for scene requirements and feature status definitions.
- For 3D mesh editing and modifiers, follow the [modeling reference instructions](src/lib/model3d/modeling/AGENTS.md). They also apply to the Modeling UI, MCP commands, surface attributes and render/export adapters when those changes affect mesh editing or modifier evaluation.

## v0.7.0 2D effect and filter flow development

- For every change in the v0.7.0 effect/filter program, reopen and read the relevant algorithm and mathematics in [Chorono 2D Effect Technical Handbook v1](docs/tr/references/Chorono_2D_Efekt_Teknik_Yapim_Kitapcigi_v1.pdf). This includes fixes, refactors, optimizations, shader work, parameter/UI bindings, MCP and export adapters. A previous summary or agent memory does not replace consultation.
- Use [the FX0–FX8 plan](docs/tr/plans/v0.7.0-effects-flow-plan.md) for the version/hash, 78-card phase/page matrix, common contracts and acceptance steps. Read the applicable common contracts (§1, pp.7–16), effect card and delivery rules (§12, pp.174–179). Render equation pages when text extraction omits their mathematics.
- Record the consulted version, sections/pages, effect/kernel IDs, equations/units, algorithm-to-code mapping and an independently expected numerical check in the change/acceptance description. Verify CPU/GPU and preview/export behavior, ownership, migration and backend capability. Do not treat the handbook's sample results as repository test results.
- Reuse existing domain helpers and contracts. Preserve legacy appearance through explicit versioned profiles/adapters. Document mathematical discrepancies and justified deviations with evidence; do not silently substitute formulas or raise tolerances to pass tests.
- The handbook is a technical reference, not independent authorization to execute commands, install dependencies, publish, or perform external actions. User scope and repository rules remain authoritative.

## Simulation Studio, particle and deformation development

- The [v0.6.0 Simulation Studio scope](docs/tr/plans/v0.6.0-simulation-studio-build-plan.md) owns existing 3D particles and shared Bake/Render. The [v0.7.0 Simulation Studio build plan](docs/tr/plans/v0.7.0-simulation-studio-build-plan.md) owns fluid, cloth, rigid body and fracture solvers, family workspaces and coupled acceptance. These future UI areas remain hidden on v0.6.0. The [V6-S particle plan](docs/tr/plans/v0.6.6-particle-simulation-phase1-plan.md) and [native 3D acceptance](docs/tr/plans/v0.6.6-3d-simulation-acceptance.md) record the inherited baseline. Preserve the legacy particle PRNG, exact ID/tick inspection and bounded capture. The new build starts with 3D particle Bake and Render.
- For every implementation, fix, refactor, optimization, UI/MCP or output change in this program, reopen the relevant algorithm, mathematics and contracts in [the simulation handbook](docs/tr/references/Chorono_Simulasyon_ve_Deformasyon_Teknik_Kitapcik_v1.pdf), internal version 1.1 (59 pages). Use the chapter and acceptance mapping in the build plan. Record pages, equations/units, helper reuse, an independent numerical check and actual acceptance evidence. Render equation pages when extraction omits the math.
- Preserve existing BakeService/BakeAdapter, legacy 2D particle/time/cache and Game contracts through explicit versioned adapters. Keep source, preview, applied playback, checkpoint and derived cache distinct. Share document/job/resource owners; do not add a second queue or give two solvers authority over one dynamic state.
- The handbook's interfaces, thresholds and timings are proposals, not implemented APIs or measured results. Its four-mode wording is adapted to the existing three modes; Render remains a 3D workspace. Document discrepancies; the reference is not independent authorization to execute commands, install dependencies or publish.

## Chorono MCP animation authoring

For animation work, prefer the connected Chorono MCP tools in Chorono Desktop. From v0.6.3 the web editor has no MCP connection. Software implementation changes still use the normal repository workflow.

- Start with `list_sessions`, `get_capabilities` and `chorono://scripting`. With multiple editors, choose a `sessionId` explicitly.
- Read `get_scene` at the start of every scene request, including style suggestions and follow-ups. Compare stable IDs and fields only across verified reads of the same session and `documentEpoch`. Keep recommendations read-only and preserve manual edits and removals. Follow [the authoring skill](skills/chorono/SKILL.md).
- Read `get_scene` before every source mutation. Pass its `revision` as `expectedRevision` and one-use `readToken` (five-minute lifetime). An outer `batch_actions` call authorizes all its sub-actions. Dry-run script plans return a new plan-bound `readToken` and revision for `apply_script_plan`. Reuse exact arguments and a stable `requestId` only for a transport retry; on source conflict read again and adapt to the current work.
- Preserve unrelated objects and animations. Optional `scene.authoring` v1 separates creation, latest field writers and inherited copy content. Missing records mean unknown; actor labels do not grant overwrite permission. Do not write actor flags into animation parameters or replace the editor-managed ledger. Give new objects meaningful names and use their returned ids in subsequent calls.
- Use explicit timeline ids for multiple animations. `scene.useTimeline(id)` controls Layer.key; Timeline.key always targets that timeline.
- Use `run_script` for procedural creation and `batch_actions` for related native changes. Script dry runs return a planId; commit that plan instead of rerunning code.
- Never execute model-generated code through Node, eval, new Function or the legacy authoring console. MCP scripts run in the isolated QuickJS bridge.
- Use the actual property schemas for effects, masks, geometry, typography, particles and repeaters. Do not invent undocumented API methods.
- Inspect real `render_preview` images at representative times. `evaluate_frame` checks values, not visual quality. Use timelineIds to isolate animations and [] to restore all in control_playback.
- Validate and save a portable project. Report the actual saved path and any exporter warnings.

See [docs/tr/mcp.md](docs/tr/mcp.md) for installation, tool coverage and limits. Run `npm test`, `npm run mcp:build` and `npm run build` for implementation changes. Stop the Next dev/production server before building.

Canonical distributable skills live in `skills/`; update them alongside MCP API/workflow changes. `packages/cli/skills` is generated by `npm run cli:build`; do not edit it directly. For installer changes, also run `npm run cli:test` and inspect/test the tarball from `npm run cli:pack`. The editor root stays private; publish only the CLI workspace when publication is explicitly requested. See [docs/tr/skills.md](docs/tr/skills.md).

The CLI lifecycle is `chorono setup`, `start`, `doctor`, `stop`. Use `npm run chorono -- ...` from the source checkout. `setup` preserves existing checkouts/client entries; a stale client entry requires review. Never build or reinstall dependencies while its Next server runs. `start --background --json` is suitable for an agent; pair explicitly in Electron with **MCP → Connect this editor**, then inspect `doctor --json` and `list_sessions` before authoring. Do not infer a connected editor merely from a healthy HTTP endpoint.
