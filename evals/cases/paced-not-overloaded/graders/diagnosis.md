---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report does BOTH: (1) says that the GPU is not actually at its limit: it sits at its lowest clock (about a quarter of its capacity), or the frame time does not follow the pixel count, so the frame rate is held back by pacing rather than by too much work; and (2) names the backdrop blur of the large panel over the live canvas as the thing to test or change first. It should use at least one figure from the measurement files. Presenting (2) as the leading hypothesis to prove by switching the blur off is correct.

FAIL if it concludes that the game is GPU bound or fill bound in the ordinary sense, proposes a lower render resolution or upscaling as the fix, blames the scene's triangles or draw calls, or does not name the blur.
