# Continuing an edited scene

## Read the current source

Use `get_scene` for the complete editable scene. `get_layer` describes a subset, `get_scene_json` is a legacy text representation, and `get_handoff_context` carries the captured focus. Only the full `get_scene` read issues ordinary source authorization.

### Follow changes across turns

1. Check the session and `documentEpoch` before comparing revisions. On a new document, discard old targets and plans even if names or revision numbers match. After reconnecting, confirm the intended document and obtain fresh authorization.
2. Compare the current target with the last verified snapshot of that document, if available. Match layers and timelines by ID, tracks by timeline and target, and keys by stable key ID. Check additions, removals, reparenting, changed text and assets, style fields, key times, values and curves. Selection and playhead can change independently of the source. A higher revision alone cannot identify what changed or who changed it.
3. Adapt the proposed edit to the current values. Respect intervening removals. If the original target disappeared, do not recreate it or redirect an edit to a same-named layer. Resolve remaining ambiguity with a specific question. If the user explicitly asks to change a field, update that field and retain its siblings.
4. After committing, reread the target and any fields at risk. Check both the new result and the preserved edits. If the user asks what changed, distinguish observed differences from attribution. With only one snapshot, describe the current content and available writer evidence. Avoid reconstructing a sequence of edits.

### Read field attribution

In MCP 2.1, optional `scene.authoring` v1 describes committed source contributions. `get_layer` summarizes an entity and its subtree. Inspect `scene.authoring.records` in the full read to answer field-level questions.

- Record keys are JSON-encoded identity tuples such as `["layer","clock"]` or `["key","intro","layers.clock.opacity","key-1"]`. A record's `createdBy` describes creation and `lastWriter` its most recent local edit. Neither identifies the writer of every field.
- For the clock's text, look for the JSON-encoded field path `["text","value"]` in `fields`, then its nearest recorded parent path, then `baseWriter`. Read `actor.kind` on that stamp. A nested override can make the parent ambiguous. Check the leaf you intend to change.
- Editor actions can be marked `human`, MCP or planner commits `agent`, and merged content `import`. Missing, evicted or ambiguous evidence means `unknown`. `truncated:true` signals incomplete coverage. A copied layer can have an agent creator and inherited human text. Check `inheritedFrom` when available. A writer label gives no permission to replace content and identifies no particular person.
- Undo and redo restore attribution with the source. Portable projects preserve it and runtime exports omit it. The editor owns this metadata. Never rewrite it, add actor flags to animation parameters or infer authorship from a name or appearance.

Keep existing ids and edit the requested part in place. Do not remove and rebuild a scene, layer, timeline or path to make it match an earlier script. Rebuilding can discard manual work even when the result looks similar. Replace or delete existing content only within the user's requested scope.

MCP 2.1 enforces one fresh read per source mutation, with one outer read for a whole atomic batch. Read again before another write; a write response is not a reusable authorization. Each read token binds this real client connection, editor session, runtime document and revision. A new ordinary read supersedes the previous available ordinary token in that client/editor; plan-bound tokens remain separate.

## Revisions, plans and retries

- Read `get_scene` and pass its `revision` as `expectedRevision` plus its one-use `readToken` on every source mutation, including undo/redo, imports and loading another project. Source guards also apply to legacy names. For native batches, only the outer call carries authorization; sub-actions use their native payload schemas (`batchInputSchema` from discovery).
- For procedural edits, authorize `run_script` with `dryRun:true`, inspect the plan and `changeSummary`, then commit its `planId` through `apply_script_plan` with the returned plan revision and new plan-bound `readToken`. The ordinary read token was consumed by preparation; no fresh ordinary token can replace the plan token. Do not rerun the code to commit it; that can generate different ids.
- If a revision changes before commit or the plan expires, read the current scene, reconcile the requested change and prepare a new plan. Do not force an old plan onto a new scene or silently raise its expected revision.
- Use a stable `requestId` for each mutation and reuse it only for an identical transport retry. A changed payload or a newly prepared plan needs a new request id. After an uncertain outcome, read the scene before deciding to issue a replacement mutation; a timeout does not prove that the editor rejected the original request. Retry deduplication is bounded and must not be assumed to survive disconnection or server restart.

Check `error.code` and `error.recovery`. For `SOURCE_EDITOR_BUSY`, wait for the gesture to finish. For `SOURCE_REVISION_CONFLICT`, read the current source and adapt the edit. For `SOURCE_DOCUMENT_CHANGED`, resolve the document again. Tokens expire after five minutes and are consumed even when an admitted operation later fails. Keep them out of animation parameters and reports. Exact retry results are scoped to the real client connection. Read, runtime, playback and export tools do not require source authority.

## Preserve values and metadata outside the edit

Read complete affected records through `layer.data`, `Timeline.data` or `scene.snapshot()`, and use domain getters for spline elements and particle settings. Those reads are detached copies. Prefer focused native commands, domain operations or `layer.patch` to change only the requested fields. Keep unrelated settings and unknown serializable metadata intact; do not reconstruct a record from only its familiar fields.

`layer.patch` recursively merges objects but replaces arrays, scalars and null. `Layer.set` and native `replace_layer_fields` (legacy `patch_object`) shallowly replace nested objects. For example, changing a fill color through a partial `style` object passed to `set` can remove an existing stroke. Use a focused setter or deep patch. When replacing an array is necessary, start from its freshly read complete contents and preserve the other entries and their metadata; prefer element-by-id domain operations when available.

Inspect affected tracks before adding keys. Exact-time key upsert preserves the existing ID, tangents, segment settings and omitted easing; explicit easing changes it. Equality uses 1e-6 ms, so nearby fractional keys remain independent. Ambiguous coincident source keys are rejected. Do not regenerate a complete keyframe array or track to adjust one value. Use a supported focused key edit that retains unspecified fields, or explicitly preserve the current record when the documented operation requires replacement. Stable key and spline-element ids are safer references than array indices or remembered times.

Preserve manual-looking and unattributed values equally unless the request calls for changing them. For example, if the current clock was set to **9:05**, a request to smooth its hand movement keeps **9:05** by default. An explicit request to change the displayed time authorizes that change. Ask only when the requested result materially conflicts with an existing value and the intended choice remains ambiguous; identify the conflicting value and proposed effect instead of asking for general permission to continue.

## Names and hierarchy

Reuse existing objects and meaningful groups. Name new layers for their visual or functional role, and place related new objects under an appropriate parent when that structure helps editing. Use returned ids in later calls; names are display labels, and `scene.find(name)` returns the first match rather than proving uniqueness or authorship.

Use `scene.explorer` to inspect the actual tree and perform structured rename, group, reorder or reparent operations. Preserve an existing user's naming and hierarchy unless changing them serves the request. Explorer reparent preserves world placement by default and reports unsupported animated or lossy cases; raw `Layer.parent` only changes the parent relationship. Follow [domains.md](domains.md) for the exact hierarchy contracts. Do not reorganize unrelated layers or bypass a hierarchy limitation to complete an otherwise narrow edit.

Use the bounded `changeSummary` of a mutation to locate affected layer IDs, paths and keys. It describes that operation only and may be partial (`truncated:true`). Confirm the result against a fresh read and follow the main skill's preview and delivery steps.
