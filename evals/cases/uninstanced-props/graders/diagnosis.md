---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: about 4 000 identical posts are drawn as separate meshes, so the main thread spends the frame in the renderer's per-object work (thousands of draw calls); they should be instanced, batched or merged. The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names the 4096 x 4096 ground texture, GPU fill or resolution, the post triangle count or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
