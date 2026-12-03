# Game scene modules and variants

The Game Inspector owns authoring through the existing Game command and history.
The portable Game source owns module templates, placed entities and level
variants. Geometry, drawing and asset loading continue through the same Game
resolver and 2D composition owners used by ordinary authored entities.

## Scene modules

Parent one or more visual objects under a root object in the Game hierarchy.
Select that root and choose **Save selection as module** in the Inspector.
**Place module** creates a separate hierarchy at the center of the current
level. Use the new hierarchy root's transform controls to place it precisely.
This profile accepts 2D visual components and empty groups. Sources with
gameplay components, behavior bindings or exits report the incompatible
member instead of losing those capabilities.

A module persists local member poses and stable object-definition references.
Each placement materializes existing scene-entity records with fresh IDs and
remapped parents. All consumers can read those records directly. Editing a
module source visual updates its shared object definition. Locally overridden
composition values remain on their individual entities. Module member trees
are copied on placement, so changing a placed object's transform is local.

## Level variants

Clear object selection and open **Level variants** in the level Inspector.
Choose **Add variant**, then use **Set variant value** to store property changes
for the selected option. **Apply variant** applies the whole option in one
Undo step. Save/reopen preserves both the option and the applied source values.

Fields target a level entity ID, component role and field name. The supported
fields are a 2D composition reference, box/trigger width and height in design
units, trigger priority, and player speed in design units per second. The
operation validates every target and composition identity before returning
a new snapshot. A missing target remains repairable in the authoring source.
Unsupported compositions report an error at Apply. The normal Game visual
reader continues to own decoding and display.

Inherited components store only changed fields on the instance. For example,
a collider width variant keeps its local width while later definition height
changes still reach it. Use **Local field overrides** in the scene object
Inspector to reset an individual field to its current shared value. Existing
full component overrides retain their original values and identities.

These paths cover the planar source scope of v2 §§12.2 and 25.4 and the atomic
rejection case OPS-016. Camera tours, 3D materials and scene-sequence
rendering have separate delivery and acceptance paths.
