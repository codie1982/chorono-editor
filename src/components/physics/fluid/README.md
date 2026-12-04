# Physics Scene Liquid

Use **Physics → Liquid → Create Physics Scene**, then **Add Liquid**. Set the
container and emitter rectangles in composition pixels. Enable Drain to place an
editable outlet inside the container. Emitter rate is particles per second, the
initial count and seed are integers, and particle density is kg/m². Use **Shared
world settings** to edit the same Timeline, gravity and sampling profile used by
the Rigid tab. Physics Scene helper membership remains in **Rigid → Fields &
Colliders**.

The container, emitter and drain form a single validated source. For instance,
moving the container may also require moving the emitter. Keep adjusting the
highlighted pending edits until the regions fit, or reset them. Corrected
pending edits publish as one Undo step. Valid settings invalidate a previous
preview, while an earlier applied bake continues to play.

**Preview Liquid** prepares a detached result through the shared workspace
simulation job. Inspect the tank or scrub its sampled particles. Position data
in metres maps into the source diagram using the world's pixels per metre.
Displayed counts are for the same recorded frame as the dots. The inspector's
scrubber leaves the Timeline playhead in place. **Discard Liquid Preview**
releases the result. **Apply Liquid Bake** publishes the retained playback
through the editor's native asset and history workflow. **Clear Liquid Bake**
leaves the source settings available. The output Color control edits the
ordinary layer appearance, independently of the accepted simulation cache.
Selecting the output layer shows the current source regions in the editor
Canvas. Their composition coordinates stay fixed when the user moves the
accepted playback layer. Guides do not contribute to preview or exported art.

The job contract uses Liquid's own variable-topology playback clip. Rope and
Cloth use the same job ownership and resource transfer while publishing
fixed-topology mesh deformation clips. The raw particle diagram is an editor
inspector. Enable **Metaball surface** in **Appearance** to reconstruct a continuous
Canvas surface from the accepted particle cache. Set the surface radius and
cell sizes in bake-space pixels. The dimensionless iso threshold defines
the field boundary. Viewport and final rendering have separate cell sizes for
inspection speed and output detail. Both reuse the Liquid layer's output
color. Switching to dots keeps the chosen surface settings and accepted bake.
The sample inspector always shows the recorded particle positions and counts.

Technical reference is *Chorono Simülasyon ve Deformasyon Teknik Kitapçığı*,
v1.1, pp. 14, 29–31, 40, 42–43 and 55–56. For the UI path, see
`PhysicsFluidPanel`, `PhysicsFluidPreview` and `usePhysicsFluidBake`.
