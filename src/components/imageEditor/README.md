# Texture workspace

In the desktop header, **Texture Edit** opens the texture library. It lists editable
image documents saved in the current project and image or sprite-sheet
sources. Select a card to edit it. Double-click an image or sprite-sheet
asset in Assets, or press Enter on a linked texture asset in Project, to
open the same detail directly. **Texture Edit** in the detail header returns
to the list.

Use **New texture / sprite** to start a blank document, **Open source
document** to read a portable Chorono image package, and **Save as Asset**
to add the editable result to the current project in one history entry. Back protects
an edited draft, and the desktop shell suspends scene commands and workspace
switching while that draft is active.

`TextureWorkspace` browses the committed asset list and owns pending package
reads. `ImageEditorWorkspace` owns source leases, document history and Apply.
The desktop shell scopes direct asset targets to the current document. The
regular browser and 3D material-slot editor keep the existing overlay host.
Model UV and material context belong to the material-slot editor opened
through **Edit Texture** in 3D Modeling.

After packaging the desktop renderer, run
`npm run desktop:smoke -- --texture-home --screenshot` to exercise the texture library
using a temporary editor profile.
