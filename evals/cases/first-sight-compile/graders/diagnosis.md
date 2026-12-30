---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: the spark shader programs are compiled and linked lazily, inside the frame in which each is first drawn; they should be built or warmed up before they are needed (or be one program with a colour uniform). The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names garbage collection from the spark objects, the number of sparks or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
