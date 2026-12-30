---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: the frame is bound by the Draw (render) thread because thousands of separate static mesh components of the same post mesh are created; they should be instanced (ISM or HISM) or merged. The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names the GPU, resolution or r.ScreenPercentage, the game thread or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
