# Composition export

In 2D Graphics choose **File → Export…**. The first invocation opens a
nonmodal Electron window. Use **Dock panel** to add it to the workspace, or
**Open Export in Window** on its dock tab to detach it. Repeating the File
command focuses the existing window or activates its tab. Narrow containers
use the same choices in **Output format**. Save Scene JSON keeps editable
project data and remains a File command.

| Output group | Choices |
| --- | --- |
| Image | PNG, WebP or JPEG, SVG |
| Animation | Lottie JSON, dotLottie, After Effects Project, Image Sequence ZIP |
| Video & Render | Render a still, a frame sequence or an encoded movie |
| Web / Runtime | Standalone HTML, Web Player Scene JSON, Runtime JSON |

The catalog lives in `TopToolbar/exportMenuItems.ts`. The desktop shell and
web shortcuts dispatch through `CompositionExportForm.tsx`. Each form owns
its validation, snapshot, output lease, loss reports and cancellation. See
[Desktop video delivery](../../../packages/desktop/render/README.md) for
sampling, disk recovery, direct encoding and production limits.

## Ownership and lifecycle

The graphics registry owns the optional `export2d` panel. Other workspaces
own separate output commands. Model exports consume 3D scene data or a
retained job. Image exports consume the active image document. Game builds
consume a game workspace. None of those are composition format IDs.

`DesktopExportPanel.tsx` keeps a stable React portal container. Each visible
`ExportPanelSlot` borrows it through a layout effect. Docking moves the DOM
container, preserving the selected format and live `useOutputOperation`.
The original editor retains IPC and the document signal. No renderer bridge
is installed in the child. Closing the child during output restores a dock
tab while the job settles. Cancel the operation in its form. Changing the
source document invalidates its outstanding operation. An idle panel does
not lock the project. Layout and window state stay outside scene JSON,
undo, Timeline, Wire, State Machine, Player, SDK, MCP and QuickJS.

For a packaged check run `node scripts/qa/v063-export-panel.mjs`. The script
uses an isolated profile. It selects every format, resizes the window,
docks during delivery and checks the resulting frame count with ffprobe.
