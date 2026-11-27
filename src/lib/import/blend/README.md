# Native BLEND reader (in progress)

`openBlend` accepts a `Blob`, `ArrayBuffer` or `Uint8Array`, detects raw/GZIP/Zstandard bytes, indexes BLEND blocks, parses embedded SDNA and exposes Object and Mesh records. It does not start Blender or convert through another 3D format. The parser is independent of Three.js and React.

```ts
import { inspectBlend } from './BlendImporter'
const summary = await inspectBlend(file)
console.log(summary.objectCount, summary.meshCount)
```

`BlendSceneReader.meshes()` reads Blender 5 AttributeStorage Array and Single values for supported fields and Blender 4.x CustomData. It returns polygon offsets, vertex and edge indices, corner UVs, material indices and sharp face flags. Legacy mesh paths use `MVert`/`MEdge`/`MLoop`/`MPoly`. The result retains Blender's source coordinates and logical topology.

Chorono Render uses this reader for static BLEND previews on CPU and GPU. The Editor still needs a persistent polygon source and its editing and save/load adapters. DATA pointers use the owning ID's scope. Library-linked files still need a separate dependency resolver.

The Render repository installs a bundled snapshot of this package from its `vendor` directory. After changing the public reader, bump its package version, run `npm pack ./src/lib/import/blend --pack-destination ../chorono-render/vendor`, then install the new archive in the Render repository and update its lockfile.

Reference implementations: Blender's `BLO_core_blend_header.hh`, `BLO_core_bhead.hh`, `tools/modules/blendfile.py`, and the [DNA documentation](https://developer.blender.org/docs/features/core/dna/). Code here was written independently; no Blender GPL source was copied.

The [Snow_v4.2 gap handoff](../../../../docs/tr/plans/blender-native-importer-gap-handoff.md) records the real-file findings, unread fields, Chorono Render rejection points and implementation acceptance order.
