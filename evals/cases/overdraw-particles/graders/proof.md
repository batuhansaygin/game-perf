---
type: llm
focus: { source: file, path: report.md }
weight: 1
---
PASS only if the report says BOTH:
(a) how the gain will be measured: the same scenario before and after under the same conditions, with repeated or interleaved runs (a single before and a single after run is not enough), and
(b) how it will be shown that the picture did not change: frames of the same scene and moment compared before and after, judged against how much two frames of the unchanged build differ, or an equivalent pixel comparison with a stated tolerance.

FAIL if either part is missing or only asserted ("it will look the same", "verify visually", "check that nothing looks different").
