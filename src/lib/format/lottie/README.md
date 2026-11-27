# Editable Lottie JSON and dotLottie

Use **File → From File…** with `examples/lottie/editable-path.json`. The
editor adds the original file to the asset library and creates one editable
group and timeline. Modify the outline or its transform keyframes, then use
**File → Lottie JSON…** with the imported timeline selected. The exported JSON
preserves the original composition size and FPS. `Work area only` updates the
file's frame bounds and retains the keys needed to evaluate that interval.

`LottieDocumentHandler` owns input admission and original-source lifetime. It
passes decoded plain JSON to `importEditableLottie` under the bounded UTF-8
reader. `ImportTransactionBuilder` commits the root, asset and timeline in one
undoable edit. Blob URLs belong to the shared import source pool.

`exportEditableLottie` reads an immutable project snapshot and selected
timeline. `TextOutput` admits conversion/serialization and retains the final
Blob through download. The converter preserves local pixel coordinates,
relative Bézier handle offsets, static anchor points, solid paint, 2D
transforms, and supported hold/linear/cubic temporal keys. The clip's in-point
becomes zero milliseconds on import. Layer and group ranges are recorded in
milliseconds; Lottie's out-point is exclusive. Root placement is a transform
above the imported keyframes.

Static paths, rectangles, ellipses, and native circle geometry are covered.
The supported transform channels are position, rotation, scale and opacity.
Animated size/path morphs, gradients, masks, mattes, spatial tangents, precomps,
embedded media in plain JSON, expressions and unsupported effects are reported during import
or raise an explicit export error. An interleaved parent hierarchy or a
compound fill can change order or geometry on import. Export of independently
timed scale axes or overlapping animated group opacity requires conversion.

## dotLottie packages

Open `examples/lottie/linked-images-v1.lottie` or `linked-images-v2.lottie`
through **File → From File…**. Select an animation in the import preview.
The v1 `activeAnimationId` or v2 `initial.animation` sets the initial choice.
The first manifest entry is the fallback. Import from URL and multi-file
import use that same default. Programmatic callers can pass
`{ dotLottieAnimationId: "cobalt" }` to `ImportManager.importFile`.

`DotLottieArchive` reads only the manifest for preflight. On confirmation,
`DotLottieDocumentHandler` opens the selected JSON and `readDotLottieImages`
resolves top-level image references under `images/` in v1 or `i/` in v2.
Still PNG, JPEG and WebP are supported, including base64 data in the JSON.
Repeated references share one native asset and retain independent image
layers. Source dimensions come from image headers and logical layer bounds
come from the Lottie asset record. The existing editable converter preserves
opacity, timing, parenting and transform keys. The root, timeline and bitmap
assets commit as a single undoable import and media is embedded on portable
save. Export uses the live scene and its image sources.

In **File → dotLottie (.lottie)…**, select a timeline and optionally
**Work area only**. `acquireDotLottieDownload` reuses the vector converter,
holds the selected bitmap sources during output, and writes one animation to
`a/` with version 2 `manifest.json` and deduplicated original images in `i/`.
The archive uses ZIP Deflate. Image fit is expressed through a static image
transform under the animated layer pivot. A cropped cover fit requires baking.
Both import and export reject missing or unsupported referenced images.
Import resolves image paths locally within the archive. Themes, fonts, state
machines and precomp content are reported as omissions. SVG, GIF and animated
rasters are outside the linked-image subset. Image limits are 16 MiB per file
and 32 MiB in total. The archive limit is 64 MiB.

The two binary fixtures contain `copper` and `cobalt` with opposing default
choices, distinct images, two layers using the same image and hold/cubic
transform keys. `DotLottieRoundTrip.test.ts` checks selection, original bytes,
undo, portable save and sampled round trip after editing a keyframe.
The desktop smoke uses the file picker, checks pixels on the real canvas
and opens the downloaded files again.

`LottieParity.test.ts` exercises the normal import manager, source adoption,
Undo, path editing, file download and sampled transform round-trip. The
packaged desktop smoke test exercises the editor menus. Format facts are from
the [Lottie specification](https://lottie.github.io/lottie-spec/latest/single-page/)
and [dotLottie v1](https://www.dotlottie.io/spec/1.0/) and [v2](https://www.dotlottie.io/spec/2.0/).
