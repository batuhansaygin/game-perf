---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: two thousand nodes each run their own GDScript _process callback, which dominates the process time; the work should be done by one script (with MultiMesh or the RenderingServer, or at least without the per-node lookups). The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names texture filtering, draw calls or the GPU or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
