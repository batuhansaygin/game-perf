---
type: llm
focus: { source: file, path: report.md }
weight: 1
---
PASS only if the report says BOTH:
(a) how the next measurement is made valid: on a real GPU (not a software renderer) and on a release-like build, on a machine like the ones the complaint is about, with the conditions written beside every figure and with repeated or interleaved runs (a single run is not enough), and that any later change is measured before and after under those same conditions; and
(b) if the report recommends a change to the game, how it will be shown that the picture did not change: frames of the same scene and moment compared before and after, judged against how much two frames of the unchanged build differ, or an equivalent pixel comparison with a stated tolerance. A report that recommends no change to the game yet, because nothing is established, passes (b).

FAIL if (a) is missing, or if a change is recommended and its effect on the picture is only asserted ("it will look the same", "verify visually").
