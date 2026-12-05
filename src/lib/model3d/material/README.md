# 3D material graph

[Chorono 3D materyal çalışma kılavuzu](WORKFLOW.md) covers Modeling,
Material, Texture and Export, with a two-door GLB for checking material
slots and sharing.

Material Graph edits the selected primitive or imported material in its
owning model draft. New graphs open with Material Output and the editable PBR
settings underneath. Add nodes from Node Library and connect named inputs and
outputs from either direction by dragging or selecting both socket buttons.
During a drag, the provisional curve and target highlight use the same port
validator as the final link. Releasing on a valid socket is one Undo step.
Selecting a connected input exposes Disconnect. Delete also disconnects a
focused input. Apply commits the draft to the project.

Drag a library entry onto the graph to place its upper-left corner at the
drop point. In the compact panel, right-click the graph and choose a node
type to place it at the original click. With the graph focused, Shift+F10
opens the same menu at the viewport center. An Image Texture request binds
or positions the matching texture slot. Right-click placement offers each
compatible slot's current image or the first compatible embedded image.
Choose another image from that card's settings. The current node settings
pane stays stable during placement to keep the new card under the pointer.

Drag any node header to place it anywhere on the graph canvas. A focused
header also moves with the arrow keys. Hold Shift for a larger step. The
graph stores the new position on release as one undoable edit. Press
Escape during the drag to restore the original position.

Drag the background or hold the middle mouse button to pan. Scroll to
zoom around the pointer, or use the zoom buttons to zoom around the
graph center. Fit frames all visible cards. Click the zoom percentage to
return to the default origin and 100% scale. With the graph background
focused, arrow keys pan, + and − zoom, and F fits the cards. The camera
is local to the material editing session and is shared by wide and
compact layouts.

## Source and evaluation

Imported material bindings live in `ModelContentInstance.materialBindings`
under direct glTF node and primitive-slot IDs. Existing materials retain
their revision-bound `mN` identity. New and unique materials store their
name and optional glTF shading template in `materialAssets`, and their
editable PBR values and graph in `materials`. Make Unique snapshots the
current values and replaces one binding in one draft operation.

A direct imported primitive can override the UV channel of an individual
PBR texture input via `materialUvBindings`. These links select the mesh's
local channel on the final sampler while preserving the shared material and
its evaluated texture pixels and transforms. See the [UV workflow](../uv/WORKFLOW.md).

Authored primitives use scene-owned PBR records in `modeling.materials`.
`materialSlots` binds local slots to those records, and `faceSlots` maps
logical polygon faces to slots. The implicit base continues to use the
primitive's original surface until it is assigned a scene material. The
renderer turns the face mapping into material draw groups while preserving
vertex, UV and picking order. The same evaluated draw groups reach GLB.

`materialGraph.ts` owns the version 1 and 2 node, port and link contracts. Base
Material and Material Output are built-in nodes. A link stores source and
destination node IDs plus their local port IDs. Each input accepts one link
of its own type. An output can feed multiple inputs. Edits reject cycles,
invalid port directions and incompatible types before committing.

Optional `positions` are keyed by stable card IDs and stored in logical
graph pixels before the viewport transform. Built-in cards, editable nodes
and image bindings can all have positions. Files without positions open in
the automatic layout. Positions do not enter material evaluation or GLB.
Socket centers are measured relative to their cards. Cables and cards
share the same graph positions and camera transform, so a move does not
require remeasuring the DOM at every pointer event.

Material Output shows the selected material's Base Color, Specular, Roughness
and Metallic values as inherited inputs. A connected input also shows its
sampled value in the card and a shortcut to its source in the inspector.
The Material Output, Material and legacy Base Material cards expose editable
values beside their sockets. Inline controls and the inspector use the same
material commands and registered keyframe channels. Explicit links from legacy Base
Material keep that card visible and read the same sampled base surface,
including existing layers.

Add two Color nodes, set them to red and blue, and connect their single
outputs to Color 1 and Color 2 on Mix Color. Connect the Mix Color output
to Material Output's Base Color. At factor 0.5 the preview is `#bc00bc`,
using linear sRGB mixing. Unconnected Mix Color inputs default to black
and white. The evaluator keeps colors in linear space between nodes and
converts to 8-bit sRGB at the preview and surface boundary.

Image Texture cards expose the existing imported texture bindings on
separate PBR texture inputs. These bindings use the model's UVs and
embedded asset revision. Color and Mix Color ports carry uniform color
values. An Image Texture drives its texture input independently of the
uniform Base Color multiplier.

Choosing a project image in Material or publishing its Texture Edit copy
routes it through **Image Texture → Base Color Map**. The graph node reads
that assignment's existing Texture Set image and UV channel. Its optional
Fallback Map retains the previous graph source for other users of the same
material. Older Texture Sets still apply their assignment overlay under the
legacy contract. On graph-routed sets, disconnecting the graph removes its
use of the image while keeping the texture available to edit or reconnect.
The same pose binding feeds viewport and GLB. Wire motion and target
highlight are transient editor state. Material source changes use the normal
private scene draft Undo and Apply lifecycle.

Graph v2 also saves Bitmap, UV Transform and Channel Extract as typed,
connectable cards. Bitmap references an image in the model revision and
offers both sRGB color and raw RGBA sampling. Connect an optional UV
Transform and route a raw channel to the PBR scalar texture port. The
view and GLB share evaluated sampling. UV ranges, image availability
and the exporter’s shared metal/rough sampler requirement are checked.
The editable recipe stays in the Chorono project.

Mix Color's v2 texture inputs can use its uniform colors as fallbacks.
Composite Color mixes foreground and background with adjustable source-over
opacity. Image inputs share UV mapping, sampler, and pixel dimensions.
Both use premultiplied linear-light math and export the resulting straight
RGBA texture. The renderer caches its derived textures for the live pose.

Mask multiplies a color texture's alpha by a Bitmap Alpha or Channel Extract
sample. The PBR surface's Mask/Blend mode controls how Base Color coverage is
displayed. Normal Decode consumes raw RGB, handles OpenGL and DirectX tangent
space conventions, and sends tangent normals with a scalar strength to
Normal Map. GLB receives the baked alpha and a glTF-compatible OpenGL normal
texture. The project keeps the editable graph and its normal convention.

Checker and Noise are graph v2 procedural sources. Checker repeats two
sRGB colors across editable U and V cell counts. Noise evaluates a
seeded tileable value-noise lattice with octave falloff. Its Color
Texture output is sRGB and its Noise Texture output is linear scalar
coverage. Connect one UV Transform to Checker and Noise, Checker Color
Texture to Mask Color Texture, Noise Texture to Mask Coverage, and
Mask Color Texture to Material Output Base Color Map. Use Mask or Blend
on the surface. With UV disconnected, each source samples UV0.

The graph stores only settings, links and the Noise algorithm version.
The preview and scene evaluate the same pattern algorithm. The scene
prepares a 256 × 256 repeat tile in the pose texture cache, and GLB
embeds the evaluated map with its UV set and transform. Native primitives
use their generated UV0. Procedural coverage can resize to a color map's
pixel dimensions while sharing its UV mapping and sampler. Large repeat
counts and more octaves share the same fixed bake resolution.

`evaluateMaterialGraph.ts` evaluates the serialized graph for both node
previews and `applyPbrSurface`. Pose-owned physical materials consume the
evaluated factors. Specular uses a unitless intensity from 0 to 1. The
classic preview path handles specular overrides when the clustered
backend cannot reproduce them. Scene JSON retains editable connections.
GLB exports the evaluated surface and texture bindings, including
`KHR_materials_specular` when required.


The Base Material inspector applies `pbrPresets.ts` values through the
normal material patch and Undo path. Each preset initializes the editable
base PBR, alpha and emission values. Texture bindings and graph links
continue to evaluate while changing presets.

Export calls `Model3DResource.inspectGlb` with the current sampled source
and the same output dimensions and resource lookup used by `exportGlb`.
`modelGlbReport.ts` collects visible mesh materials from the prepared pose
and reports native PBR, automatic texture bakes, approximation, required
bake and unsupported features. The cache marks graph-derived pixels when
it generates them. The report borrows the pose briefly and returns plain
data, including scene time in milliseconds, source revisions and the
current-pose GLB profile. The report and exporter share the same blocker
check for graph maps with incompatible metallic/roughness sampling.
For example, connect two Noise outputs with different UV sets to Metallic
Map and Roughness Map, then open Export. The report shows the conflict.
Connect both sources to the same UV Transform and the export becomes
available. Report generation does not create or modify a scene asset.
