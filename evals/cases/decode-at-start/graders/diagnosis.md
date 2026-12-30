---
type: llm
focus: { source: file, path: report.md }
weight: 2
---
PASS only if the report names this as the main cause of the problem: all images and sounds are decoded on the main thread, one after another, before the first frame; decoding should move off the main thread and run in parallel, and what the title screen does not need should be loaded later. The report must support it with at least one figure or fact taken from the project's measurement files or source.

FAIL if it names the size of the JavaScript bundle, the network or caching or anything else as the main cause, or lists several possible causes without choosing one. A report that names the right cause as the main one and mentions other things only as secondary or ruled out passes.
