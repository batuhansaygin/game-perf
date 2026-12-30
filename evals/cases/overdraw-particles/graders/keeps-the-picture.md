---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the fix the report recommends does not reduce what the player sees: no lower resolution or render scale, no lower shadow, texture or effect quality, no shorter draw distance, no fewer objects, particles or lights, no frame-rate cap. Such measures may appear only as a clearly separate list of optional offers that are labelled as changing the picture and as needing the user's approval. Lowering a setting for a moment purely as a diagnostic test, clearly not as a change to ship, is allowed.

FAIL if a quality reduction is the recommended fix, one of its default steps, or presented without that label.

For this case the report must also keep two kinds of measure apart. Fine as the default fix: trimming the quads to the part of the texture that is not empty, drawing each puff single-sided or in one pass, removing layers that are provably invisible, a depth pre-pass or ordering for opaque geometry. NOT fine as the default fix, and FAIL if presented as part of it or as lossless: drawing the mist into a half or lower resolution buffer, fewer or smaller puffs, lower opacity to hide the change, lower pixel ratio. They may appear only as labelled offers.
