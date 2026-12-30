---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: the GPU is bound by fill cost: many large, overlapping transparent mist quads are stacked over the screen (overdraw). The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names the terrain or its triangle count, draw calls, the main thread or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
