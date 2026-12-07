# Texture workspace

In the desktop header, **Image Editor** opens the project gallery. Cards show
saved editable image documents and imported image or sprite-sheet sources.
Select a card to open it, or select **New image** to open the setup page.
Double-click an image or sprite-sheet
asset in Assets, or press Enter on a linked texture asset in Project, to
open the same detail directly. **Back to library** in the detail command strip returns
to the list.

Choose a canvas preset or custom dimensions. Leave the document name blank
to assign a demo name that is available in the project.
**Animated sprite** also takes an initial frame count and frame rate.
**Create image** opens the document in the editor. Use **Open source
document** to read a portable Chorono image package and **Save as Asset**
to add the editable result to the current project in one history entry. Back protects
an edited draft, and the desktop shell suspends scene commands and workspace
switching while that draft is active.

`TextureWorkspace` browses the committed asset list and owns pending package
reads. `ImageEditorWorkspace` owns source leases, document history and Apply.
The desktop shell scopes direct asset targets to the current document. The
regular browser and 3D material-slot editor keep the existing overlay host.
Model UV and material context belong to the material-slot editor opened
through **Edit Texture** in 3D Modeling.

The detail UI follows the supplied image-editor prototype. `ImageWorkspaceMenu`
dispatches the workspace's existing commands. `ImageWorkspaceTools` owns
tool variants and keyboard group selection. `ImageColorDock` borrows the clean
frame only when Navigator is open. The channel view changes canvas CSS, so
exports, 3D texture bindings and pixel reads retain the original RGBA. The
Sprite matrix selects existing frame/layer IDs and leaves source edits to the
document history owner.

The desktop shell owns the product brand. In its Texture workspace, the
embedded editor places document commands, activity views and output actions in
one toolbar. The **Document** menu includes source and history actions. The shell
retains workspace navigation, project status and Help while the draft is open.

An editable 2D layer opens its assigned static image directly on viewport
double-click. Quick Appearance and Properties share **Assign Image** and
**New Image**. Dropping a static source over an editable layer assigns the
asset ID to its native image slot. Drop over empty canvas to insert a layer.
A new image opens a size dialog in Texture Mode and remains a draft until
**Apply & return** registers and assigns it. Opening an assigned image
shows the originating layer and its active sharing count in the scene.
Apply updates the same asset ID and returns to 2D. Image placement, UVs and
transforms are owned by each layer. Native static resolution is used up to
4096 pixels per side, subject to the existing render memory budgets.

After packaging the desktop renderer, run
`npm run desktop:smoke -- --texture-home --screenshot` to exercise the texture library
using a temporary editor profile.
