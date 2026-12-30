---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: the per-frame swarm update allocates new vectors and arrays for every boid, and the garbage collection this causes is the periodic pause; scratch objects or pools should be reused. The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names draw calls (the rocks or anything else to merge), GPU load, the neighbour search taking too long by itself or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
