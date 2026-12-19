# MCP tool discovery and call ownership

Chorono MCP 2.1.0 separates **advertising** from **calling**. Public entry points
remain in `src/lib/mcp/catalog.ts`: `getToolCatalog(profile)`,
`getCallableTool(name)`, `validateToolCall(name,args)` and
`getCapabilities(profile,options)`. `ToolCatalogPolicy` supplies explicit aliases
and profile configuration; `ToolCatalogIndex` owns immutable metadata, not scene
state. It is composed once after `bootstrapMCPActions` from existing native
ActionRegistry definitions and transport/file extras.

The 0.6.3 catalog has 204 standard entries, 212 implementations and nine
aliases. Both profiles can call every implementation. Run
`node scripts/mcp-catalog-check.mjs . artifacts/catalog` after `npm run mcp:build`
to verify both profiles against the reviewed `scripts/mcp-catalog-v063.json` snapshot. Its fields are domain, category, access, target, batch support, standard advertised name and route. Review changed rows explicitly when adding a tool. Legacy exposes every implementation directly.

The per-domain manifests under `modules/` assign each implementation exactly
once. `ToolModules` validates membership at catalog creation. Aliases inherit
the original implementation. Add a category entry when registering a new
action. Keep shared discovery and project tools in `common`. Game has no
registration. Dispatch, validation and batch transactions stay with their
existing native action or transport owner.

Read `catalog.domains` in the summary and request a page with
`get_capabilities({domain:'3d',category:'animation',limit:10})`. Use
`nextCursor` as `cursor` with the same profile, filters and limit. A cursor
is tied to the ordered matches. Each row identifies the supported target,
access and preferred route. Only a separate `toolName` request returns its
individual schema. Discovery grants no edit rights.

### Desktop folder projects

The five standalone tools in [project/tools.ts](../project/tools.ts) belong to
the common module. `list_project_documents` returns kind/id pairs, `active2DId`,
the current editor revision and any detached draft. `sourceRevision` identifies
an immutable record for this renderer lifetime. An Undo can bring back an old
record. Keep revision checks and session authorization independent of this value.
Read `get_scene` before every command that opens or changes a document.

- `select_project_document` passes the validated pair to the Desktop selection
  callback. The owning workspace saves the outgoing playhead or opens a draft.
- `edit_project_2d_scene` uses the shared organizer in `useProject2DScenes`.
  Create accepts optional complete settings in pixels, frames per second and
  milliseconds. The last removed entry and its media are retained for 15 seconds.
  Restore uses the id returned by remove. Scene Undo remains local to that scene.
- `list_project_documents({modelId})` reports shared source IDs and independent
  boxes. `edit_project_3d_scene` uses project commands to rename, duplicate,
  link or unlink explicit folder members, and remove one record. Review
  `modelUsage.boxes` before passing `reviewedSharedBoxes:true`.
- `get_project_dependencies` reads `projectAssetIndex` once per request.
  `edit_project_assets` shares the UI's unused-record guard and the canvas
  collection command. Only collection operations are available in QuickJS.
  A live project history is required for removal. Files are never unlinked.
- `query_scene_explorer` uses the same read as `scene.explorer.query`.
  Panel focus and selection are independent. For examples see
  [Scripting](../../../../docs/en/scripting.md#canvas-collections-and-explorer).
- `get_project_asset_usage` calls the editor's project reference index.
  Use the reviewed `assetId` and `sourceRevision` with `reimport_asset`, a file
  name, matching MIME type and raw base64 bytes. The import pipeline owns
  decoding. `publishAssetReimport` shares validation and temporary resource
  handling with the UI. The bridge rechecks the committed owner before dispatch.
  An incompatible replacement leaves both the asset and its history intact.
  For models, `modelMemory` reports editor-wide estimated bytes, queue depth
  and the last reservation in this renderer. Inspect `residency.chargedBytes`,
  `protectedBytes`, `peakBytes` and `admission.retry`. The old tree is released
  after copying node and material metadata. A blocked reservation waits up to
  300 ms for the last pin, then retries once while the request is current.
  `SOURCE_DRAFT_ACTIVE` and revision conflicts can include `currentRevision`.
  Desktop owns the draft and the decision to apply, save as an independent
  3D scene or discard. Re-read the source afterwards.

For example, call `list_project_documents({})`, then read `get_scene({})` and use
`edit_project_2d_scene({edit:{operation:'duplicate',id:active2DId},expectedRevision:revision,readToken})`
when a 2D document is active. Supply the same explicit session id throughout
when multiple editors are paired. The separate project histories are outside
QuickJS and scene batches. Run `node scripts/qa/v063-project.mjs` against a
fresh Desktop package for the save, restart, identity and pixel checks.

### Profile selection

Only the STDIO
process reads `CHORONO_MCP_TOOL_PROFILE`; the browser's environment cannot choose
a client's discovery list. Invalid configuration fails startup. There is no
Glama-specific catalog, dynamic remote registration or second command engine.

The call path is STDIO validation → local broker → editor validation → existing
native command. Each boundary validates the supplied name against the complete
index, then resolves its implementation. Batch sub-actions do the same and
remain native mutations only. Alias and legacy paths share source revision,
active-transaction and atomic commit checks. Broker request deduplication hashes
the exact requested name/arguments; alias switching is a different retry. Batch
revision and retry controls belong to the outer transaction.

The pure quality decorator borrows definitions, clones JSON schemas and supplies
selection guidance, parameter meaning and conservative behavioral hints. The
index deeply freezes its own decorated output; ActionRegistry's schema is not
frozen or mutated. Lists return a fresh array over immutable records. Metadata
has no timers, native/browser handles or dispose obligation. AJV validators are
cached separately by callable name and cannot be changed through a read result.

```ts
const summary = await getCapabilities('standard', { summary: true })
const detail = await getCapabilities('standard', { toolName: 'add_spline' })
// detail.callableInBatch authorizes choosing a native batch shape, not source
// access: normal validation/revision/commit checks still run for every call.
await validateToolCall('create_layer', { kind: 'rect',
  expectedRevision: read.revision, readToken: read.readToken }) // read from get_scene
```

No-option capabilities preserve their former full `tools` inventory and script
help. `summary:true` omits those large fields; `toolName` returns exactly one
callable schema and routing metadata. The returned `advertised` flag checks
the requested spelling. `advertisedName` gives the matching listed name or
`null`. Clients restricted to listed tools can follow `route` (`direct`,
`batch_actions` with `batchInputSchema`, or `legacy` for standalone calls).
These hints never change source authorization or register a new tool.
`catalog.advertisedToolNames` describes discovery independently from the legacy
inventory. Read the English/Turkish MCP guides and canonical authoring skill for
the actual native-batch workflow and migration.

Mandatory source authorization is owned by [source/](../source/README.md): client/editor/document/revision-bound one-use reads, private broker envelopes and final browser CAS. `validateToolCall(...,{withinBatch:true})` validates only a sub-action payload after outer authorization; it is not a transport bypass. AJV validators are keyed by name and direct/batch mode. Provenance remains separate.
It also does not change shallow replacement, timeline-only evaluation or legacy
key identity/collision rules merely because a clearer alias is available. E−1.4 separately implements exact-time identity/easing preservation in the common source upsert; the catalog documents that actual behavior.
Compatibility tests cover discovery, alias schema equality, legacy behavior,
dedupe, stale revisions, atomic failure/undo and typed input/clearing cases.

Spline source operation schemas live with editor/spline/operations; transport definitions/preview orchestration live in mcp/spline. Prepare/Apply/Discard are distinct lifecycle tools, not aliases or batchable actions. Their compiled schemas also validate the synchronous SplineHandle.edit input.

### Desktop host requests

[desktopRequests.ts](../desktopRequests.ts) limits QuickJS to registered image, UV, material and render operations. A plan stores the operation, never a function or a caller-supplied transport credential. The broker resolves connection ownership and validates arguments again on Apply. Only the scene Apply of an image draft enters scene history. Draft snapshots remain under [the image store](../../asset/imageDocument/ImageDocumentStore.ts) and expire on discard, publication, document replacement or inactivity.

UV reads and edits use [native geometry actions](../../editor/geometryAuthoring/Model3DUvActions.ts) and can participate in a batch when advertised. Material operations lease an imported inventory before resolving a slot and therefore run separately. Pixel drafts, UV topology, graph structure and static Toon settings have no timeline, Wire or state-machine channels. Existing keyed surface factors retain their existing contracts. See [MCP usage](../../../../docs/en/mcp.md) and [QuickJS examples](../../../../docs/en/scripting.md).

### 2D output and review ownership

The motion2d timeline and path catalogs advertise the existing track and path actions directly. Selection edits and marker or event changes use the validated commands in `timeline/authoring`. The Inspector and QuickJS share conversion and Motion Blur ownership checks. The document abort signal owns one temporary expression review. A script keeps its own review for the duration of the run. Neither review is serialized into the project. Baking publishes ordinary layers or typed keys, so player evaluation, FX, wire parameters and state-machine channel registration are unchanged.

`output/exportComposition.ts` invokes the same budgeted format writers as the UI. The broker verifies the suffix against `output/formats.ts`. `planDelivery` in `videoDelivery.ts` resolves source times before rendering. Use `export_sequence({fps:24,startTimeMs:2000,endTimeMs:5000,previewOnly:true})` for the 72-frame plan. Preview and export are independent reads of the current revision. Compare revisions if a document may have changed. File delivery never runs in QuickJS.
