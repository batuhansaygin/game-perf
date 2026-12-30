---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: switching the point lights visible changes the number of lights, so three.js builds new shader programs for the lit materials during that frame; the light count should stay constant (for example intensity 0 instead of invisible) or both variants be compiled beforehand. The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names the size of the night sky texture or its upload or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
