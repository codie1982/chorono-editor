# Physics Scene Smoke

Use **Physics → Smoke**, create a Physics Scene if needed, then **Add Smoke**.
Set the domain and inlet in composition pixels. Cell size controls the physical
grid, and **Open top boundary** allows smoke to leave the domain. Set inlet
density, temperature and velocity in **Emitter**, then buoyancy, cooling and
decay under **Flow**. The world Timeline, scale and gravity are shared with
the other Physics tabs. Existing collider and field membership is in
**Rigid → Fields & Colliders**.

When moving or resizing the domain and emitter together, correct any highlighted
pending edit before starting a preview. Valid corrected values publish
together. **Preview Smoke** prepares a detached cache. Scrub the grid in
composition time and switch between density and absolute temperature. The panel
uses fixed false-colour scales so neighboring recorded frames can be compared.
Actual peaks, sample count, grid dimensions and solver diagnostics come from the
recorded cache.

**Apply Smoke Bake** publishes the field generation through the shared editor
asset and history pipeline. **Discard Smoke Preview** releases a candidate.
**Clear Smoke Bake** removes the playback while keeping the authoring source.
Output color, extinction (m²/kg) and volume depth (m) control the optical
material independently of the physical cache. Applied playback remains
available while the source is edited for its next bake.

Technical reference is *Chorono Simülasyon ve Deformasyon Teknik Kitapçığı*
v1.1, pp. 14, 31–33, 37–38, 40, 42–43 and 55–56. UI ownership is split among
`PhysicsGasPanel`, `PhysicsGasPreview` and the shared simulation job hook.

Select **Enable flame** in **Combustion** to add fuel to the same Smoke simulation.
Set fuel input in mass fraction per second, ignition in kelvin and burn rate
per second. Heat release is per consumed fuel fraction and smoke yield is
kilograms of smoke per kilogram of fuel. The existing Smoke and heat controls
still supply the inlet. The combustion profile assumes ambient oxygen.

A flame bake adds held **Fuel fraction** and **Flame emission** inspector
channels. Emission is the reacted fuel fraction per second of the latest solver
substep. The solver report reads total burned fuel and reaction smoke in kg/m
from the same cache. The **Flame light** group controls color and gain on the
output layer. An applied flame remains available for optical edits if the
source is later switched back to Smoke.

The combustion reference is v1.1 p. 32, with the process order on p. 33.
