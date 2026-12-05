# 3D material graph

[Chorono 3D materyal çalışma kılavuzu](WORKFLOW.md) covers Modeling,
Material, Texture and Export, with a two-door GLB for checking material
slots and sharing.

Material Graph edits the open material in its owning model draft. The right
dock's Node Properties tab shows the selected card's PBR or node settings.
Use the searchable Add Node list in the Graph toolbar or the canvas context
menu. Connect typed sockets from either direction by dragging or selecting
both sockets. A wire dragged from an input onto empty space opens a menu of
compatible source nodes. Creation, placement and the new link commit as one
Undo step. A wire click selects and highlights it. Clicking the selected wire
again or choosing Disconnect removes it. Delete disconnects a focused input.

Drag a library entry onto the graph to place its upper-left corner at the
drop point. Right-click empty canvas and choose Add Node to place a card at
the original click. Shift+F10 opens the relevant menu at the focused control.
Node menus offer Focus Node, Duplicate and Remove Node. A port menu offers
Connect, Add Compatible Node and Disconnect where applicable. An Image
Texture request binds or positions the matching legacy texture slot. The
menu offers the slot's current image or the first compatible embedded image.
Choose another embedded image in Node Properties.

Drag editable node headers or move them with the arrow keys. Hold Shift for
a larger step. The graph saves the position on release as one undoable edit.
Escape restores the starting position during a drag. Double-click a card to
frame the entire node. Use its close button, Delete or Backspace to remove
an authored node and its links. Material Output stays anchored. Auto Layout
orders connected cards by their link flow and stacks unconnected cards below
the output column. Layout changes are saved together in one Undo step.

Drag the background or hold the middle mouse button to pan. Scroll to
zoom around the pointer, or use the graph viewport's bottom-left controls to
zoom around its center. Fit frames all visible cards. Click the zoom percentage to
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

A new graph opens with Material Output. Its Base Color, Specular, Roughness
and Metallic inputs use the material values until connected, and its map inputs
are available immediately. The editor hides redundant same-port Base Material
links from older graphs. A connected input also shows its
sampled value in the card and a shortcut to its source in the inspector.
The Material Output, Material and legacy Base Material cards expose editable
values beside their sockets. Inline controls and the inspector use the same
material commands and registered keyframe channels. Legacy Base Material
routes through other ports or cards keep the card visible and read the sampled base surface,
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

### Material assignment in the editor

**New Material** creates an unassigned catalog entry. **Open Material**
keeps an entry open while the object selection changes. **Assign Material**
binds the active slot on the primary selected mesh and the default slot on
each other selected mesh in one private detail Undo step. **Replace Material…**
updates the viewed slot. **Used By** shows direct slots and reference clone
occurrences, with select, isolate and freeze commands.

Native meshes share a scene catalog entry. Imported meshes in one instance
share an instance catalog entry. Across these scopes, a portable recipe is
copied and **Used By** marks the destination as a material copy. Later edits
apply to the open entry. Reassign to deliver an updated copy. Templates and
embedded texture indices resolve only against the matching imported asset
revision. A locked mesh or incompatible embedded source rejects the batch.
Texture Sets and UV bindings continue to belong to their destination slots.

The editor uses the existing serialized PBR surfaces and material binding
commands, so preview, Player and GLB evaluate the assigned source normally.
The `copiedFrom` marker identifies the originating catalog entry for the
editor's usage list. The assignment and explorer controls are editor actions.
Existing Timeline and Wire Parameters channels keep their authored ownership.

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
