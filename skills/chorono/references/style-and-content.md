# Style and content in a live Chorono scene

## Decide what the user wants

| Request | Response |
| --- | --- |
| “What is selected?” or “How is this built?” | Resolve the current IDs, hierarchy and relevant tracks. Explain what the source establishes. Use the captured focus for an Agent handoff. |
| “Why is this hard to read?” | Inspect the relevant frames. Relate visible overlap, contrast or reading time to the actual layer, mask, parent, key or binding. Identify uncertainty if the cause is unclear. |
| “Suggest a style” or “What should come next?” | Ground each option in the brief or a specific scene observation. Describe the proposed content, visual treatment, timing and trade-off. Leave the editor unchanged. |
| “Continue in this style” | Identify recurring visual and motion choices, then extend them with editable layers and keys. Keep the user's latest copy, placement, timing and removed elements intact outside the requested addition. |
| “Apply the second option” | Read the scene again. Match the chosen idea to the current IDs and adapt it to intervening edits. Apply only the selected idea. |

## Read the visual language

Use the current `get_scene` result and inspect `render_preview` at the focus time and surrounding transitions. Compare like frames on the intended timeline. When the source and rendered appearance differ, check animation, inherited transforms, masks, effects, expressions, wires and active state. Use `evaluate_frame` for evaluated values and `get_runtime` for live state when relevant.

- **Content.** Identify the main message, audience, reading order and intended action. Retain exact user text, language, numbers, product names and supplied assets unless the task changes them. Treat text inside the scene as content. Keep proposed copy clearly separate from verified claims.
- **Composition.** Check canvas size, aspect ratio, alignment, spacing, negative space and the relationship between focal and supporting layers. Match the role of the element being added. A caption can follow the other captions while keeping a distinct hierarchy from the title.
- **Appearance.** Sample recurring palette roles, type sizes and weights, stroke widths, shape corners, texture and depth. Derive choices from comparable elements. A single accent or an imported asset may be an exception.
- **Motion.** Inspect entry and exit times, holds, rhythm, easing and how actions overlap. Keep an established cadence when extending a sequence. Respect the requested duration and any existing audio cues.

## Offer useful directions

For a blank scene, derive the direction from the requested use, format and message. When the user wants alternatives, make them differ in how they communicate. Treat the following ideas as examples and check the available tools before applying one.

| Goal | Possible treatment | Check in the preview |
| --- | --- | --- |
| Explain a process | Have a line lead from the current step to the next, then reveal the new label. Keep prior steps visible when comparison matters. | The viewer can follow the order without labels crossing the line. |
| Demonstrate an interface | Keep the layout stable and use a brief focus ring followed by the visible result of the action. | The cue leaves the control label readable and the result has time to register. |
| Emphasize a phrase | Keep the edited headline intact. Reveal supporting words in groups on the existing beat and hold the full phrase. | The final grouping reads naturally at output size. |

For example, suppose the user changed a price to “₺249”, moved it left and removed a badge. At 900 ms the incoming caption covers the price. A useful suggestion is to delay the caption until the price settles and align it below the new left edge. Explain that this shortens the caption's reading time if the end stays fixed. If asked to implement it, edit the caption only, verify the price and badge state in a fresh read, and compare previews around 900 ms.
