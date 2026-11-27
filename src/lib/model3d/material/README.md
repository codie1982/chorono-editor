# 3D material graph

Material Graph edits the selected primitive or imported material in its
owning model draft. Add nodes from Node Library and connect a named output
to an input by dragging or by selecting both socket buttons. Selecting a
connected input exposes Disconnect. Delete also disconnects a focused
input. Apply commits the draft to the project.

## Source and evaluation

`materialGraph.ts` owns the version 1 node, port and link contracts. Base
Material and Material Output are built-in nodes. A link stores source and
destination node IDs plus their local port IDs. Each input accepts one link
of its own type. An output can feed multiple inputs. Edits reject cycles,
invalid port directions and incompatible types before committing.

Base Material exposes Base Color, Specular, Roughness and Metallic. Its
values come from the current sampled base surface, including existing
layers. Older files keep their appearance and can edit those layers from
the Base Material node settings. An unconnected Material Output input
inherits its corresponding base value.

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

`evaluateMaterialGraph.ts` evaluates the serialized graph for both node
previews and `applyPbrSurface`. Pose-owned physical materials consume the
evaluated factors. Specular uses a unitless intensity from 0 to 1. The
classic preview path handles specular overrides when the clustered
backend cannot reproduce them. Scene JSON retains editable connections.
GLB exports the evaluated surface and texture bindings, including
`KHR_materials_specular` when required.
