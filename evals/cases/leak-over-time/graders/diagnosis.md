---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: destroyed drones are never released: their tick listeners stay subscribed and their geometries, materials and textures are never disposed, so the work per frame and the memory keep growing. The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names thermal throttling or the laptop getting hot, draw calls, the number of living drones or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
