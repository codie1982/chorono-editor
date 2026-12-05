# Rope in Physics Scene

Create a Physics Scene from the **Rigid** or **Rope** tab. Configure its
Timeline range, solver step, sample rate, gravity and registered helpers in
**Rigid → Edit Source**. In **Rope**, choose **Add Rope** and draw a line on
Canvas, or click the two endpoints. Escape cancels placement. One Undo
removes the new setup and Mesh2D layer together.

- **Fixed** holds the authored endpoint. **Free** lets it follow the
  simulation. **Layer** evaluates the chosen root layer's anchor.
- Endpoints, width and rest length use source-local pixels. **Pick Start**
  and **Pick End** convert the selected Canvas position to source-local
  coordinates. **Use End-to-End Length** resets the optional rest length.
- **Rope Preview** lets you scrub the detached deformation. **Apply Rope
  Bake** writes a portable fixed-topology clip to the Rope's Mesh2D layer.
  The ordinary Timeline scrubs that playback. **Clear Rope Bake** restores
  source geometry, and **Remove Rope Setup** keeps the Mesh2D artwork.

`usePhysicsRopeBake` belongs to the editor workspace and uses its shared
bake executor. The Rope dock reads progress and borrows the resulting
clip only for inspection. Each command handles its own editor history.
