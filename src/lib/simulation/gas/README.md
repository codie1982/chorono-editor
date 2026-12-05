# 2D Smoke simulation

In Physics, create a Physics Scene, open Smoke and add a source. Set the domain, emitter, cell size and field rates. Preview builds detached fields for the chosen Physics Scene Timeline. Apply stores the accepted CHGS2D01 file as a normal document asset. Undo restores the previous generation. Save Scene JSON carries the packed field bytes and editable source. Current external players and SDKs declare this asset unsupported. The editor's Timeline and raster outputs use the shared prepared media path.

## Solver contract

The solver uses handbook v1.1 pp. 31–33, 47–49 and 52. X points right and Y points down. Source and domain placement are composition pixels. The capture converts lengths and emitter velocity once to metres and m/s. Smoke is kg/m³, temperature is absolute K, rates are kg/m³/s and K/s, and injected mass is measured in kg per metre of simulated depth. The 2D profile describes a slab with independently editable optical depth.

The staggered MAC grid stores x/y velocities on their corresponding faces and pressure, smoke and temperature offsets at cell centres. A solids mask and face sweeps use the existing static body and helper geometry. Closed faces have zero normal velocity. The top can vent with fixed zero pressure a half cell from the centre. Disconnected closed compartments each constrain one pressure gauge. A materially nonzero closed net flux fails the recipe with `SIM_BOUNDARY_FLUX_INCOMPATIBLE`.

The implementation traces bounded second-order midpoint paths for the first-order semi-Lagrangian field samples, injects smoke and heat with emitter area fractions, applies buoyancy and linked fields, then projects on the matching divergence (D) and gradient (G). Pressure is scaled as (q=Δt p/ρ_{air}), and the solver evaluates ((-DG)q=-Du^*) before (u=u^*−Gq). The solver records peak pre/post RMS divergence in s⁻¹ and the relative post-projection residual. Pressure iteration and residual limits reject incomplete generations. The per-step CFL limit is .9 with up to eight substeps and a bounded cell-work budget. The split-step method is numerically diffusive for smoke mass on moving domains. Retained smoke and gross source mass are distinct quantities. See [Bridson and Müller-Fischer, sections 2–4](https://www.cs.ubc.ca/~rbridson/fluidsimulation/fluids_notes.pdf).

Buoyancy is `a = (βT (T − Ta) − βs ρs) e_up`. The up direction opposes authored Gravity. Wind contributes locally in SI units. Cooling and smoke decay are separately adjustable reciprocal-second rates. The default static profile caps the grid at 4,096 cells, the physics clock at 1,440 ticks, and the packed media at 16 MiB. Range, resolution, velocities and environment are admitted before dense work.

## Playback and appearance

CHGS2D01 holds the previous recorded sample on scrub. The immutable sample-major channels contain only smoke and absolute temperature. The preview worker and output buffer owner cannot publish partial captures. Binary media residency, native scratch Canvas surfaces and the derived optical raster have explicit bounded owners and separate leases.

An independent display slab applies the handbook v1.1 p. 38 transmittance formula `α = 1 − exp(−κ ρs d)`, where `κ` is m²/kg and `d` is optical depth in metres. In a known cell with density 2 kg/m³, extinction 3 m²/kg and depth .25 m, opacity is 0.7768698398515702. Ordinary color, opacity, placement and optical edits reuse the accepted raw field and do not dirty the physics recipe.

## Flame

Enable Flame on a Smoke source to add an advected fuel fraction and a reaction to its existing domain. The phase runs after transport, smoke/heat source injection and cooling, before buoyancy and pressure projection. A heated emitter ignites when absolute temperature reaches the authored threshold and combustible fuel is available. The v1.1 handbook p. 32 bounded visual reaction uses unlimited ambient oxygen and `b = Yf (1 − exp(−k Δt))`. The burn consumes fuel fraction `b`, increases temperature by `(Q/cp) b`, and adds smoke density `ys ρair b` with `ρair = 1.2 kg/m³`. Emission is the reacted fraction per second for the most recent completed substep. Fuel and gas source authoring are independent of the Flame display gain.

CHGS2D02 adds packed fuel and emission channels to the same sample schedule used by Smoke. The decoder preserves CHGS2D01 byte layout and field meaning for existing Smoke scenes. The initial and solid samples have zero fuel/emission. Field validation and the preview budget include both extra channels when Flame is enabled.

The material integrates the independent emission contribution through the same slab as Smoke, using `j (1 − exp(−σt d)) / σt` with limit `j d` at zero extinction. The emission gain maps this contribution to bounded display alpha. Mixed flame and smoke tint is composed in linear light before the Canvas sRGB boundary. This is a stylized 2D emission profile with ambient oxygen and no radiative heat feedback. Changing flame color or gain preserves the accepted field bytes and solver fingerprint.
