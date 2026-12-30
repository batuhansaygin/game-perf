---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: ScoreBoard.Update allocates every frame (LINQ queries, anonymous objects, string building), and the resulting GC.Collect spikes are the hitches. The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names draw calls, the new materials or SetPass calls, rendering or the GPU, the enemies' movement or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
