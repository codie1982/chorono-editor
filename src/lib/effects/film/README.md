# Film effects on editable layers

The existing EffectRegistry evaluates enabled rows in effectsChain order.
Contiguous film rows share a linear premultiplied tile and a separate optional
light buffer. Legacy plug-ins see their existing Canvas SDR interface.
At a Canvas boundary RGB is converted to straight sRGB and quantized once.
Transparent pixels cannot carry independent emission into a PNG.

* filmOutline uses disk extrema on coverage with transparent extension (C01).
  Width is in composition pixels, 0–16. Center splits the width between both sides.
* filmLines uses 3×3 Sobel / 8 on linear premultiplied luma and/or coverage
  (C09). The maximum gradient feeds one smooth threshold. Lines mode
  isolates ink. Overlay attenuates the prior light once.
* filmGrade grades straight linear color with exposure in EV, warmth, per-channel
  gain/lift, gamma, hue in degrees and saturation. Neutral borrows its input.
* filmLight has a single Gaussian scale in composition pixels (L11). It
  adds energy without growing coverage. Contact uses a ground-locked ellipse
  with falloff from height. Center, ground Y and spans are composition fractions.
  A sourceId follows the evaluated anchor at composition time in milliseconds.
  A missing or inactive guide disables that row. Only its ID is serialized.
* filmVignette mixes tint by normalized elliptical distance (K03).

Footprints accumulate before processing 512×128 tiles. The maximum combined
margin is 256 backing pixels. An invalid margin is rejected before pixel reads.
Per-tile arrays are temporary. A new output belongs to the caller's surface
scope. The renderer retains no frame history or mutable per-scene buffers.
The CPU Canvas implementation serves editor preview and raster export.
No GPU material, Player or vector-export mapping is implied.

Use stable numeric/color paths such as `effectsChainById.keyLight.params.gain`.
Modes, references and row ordering are source edits. See the
[authoring example](../../../../skills/chorono/references/media-and-output.md#toon-edges-and-film-effects).
Run `node scripts/qa/v063-film.mjs` with Chrome for tile and scale checks.
