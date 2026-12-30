# Report template

Write the report as a file in the project (or as the reply, if the job was small). The reader is the person who owns the game: they want to know what they will feel, what was changed, and whether the picture is safe. Lead with that; the method follows as evidence.

Rules that hold for every section:

- Every number carries its conditions (`proof-protocol.md`, section 8). A number taken under poor conditions says so next to it.
- Gains are in milliseconds per frame and in stall counts; frame rates only next to them.
- Anything not measured is called a hypothesis.
- What failed, was reverted or could not be measured is reported as plainly as what worked.
- No adjective without a number: not "much smoother", but "stalls over 100 ms: 14 → 0".

## Fix mode

```markdown
# Performance report: <game>, <date>

## Result
<Three to five sentences in plain words: what the player feels now against before, the largest
causes found, what was changed, whether the picture is unchanged, what is still open.>

## The complaint, and how it was reproduced
<What the user reported, on what. The run that reproduced it and its numbers. If it could not
be reproduced: what was tried, what differs, and what capture is needed from the user.>

## Conditions
| Machine, GPU | <...> |
| Browser or engine, build | <...> |
| Window, pixel ratio, display | <1728 x 1000 at 2, real window, 120 Hz> |
| What else was running | <env.mjs verdict and reasons> |
| Automatic quality | <pinned at ...> |

## Scenarios
| Name | What it covers | How it runs |
|---|---|---|

## Baseline
| Scenario | p50 | p95 | p99 | 1 % low | stalls > 50 / 100 / 250 ms | longest | frozen | draw calls | triangles | programs linked |
|---|---|---|---|---|---|---|---|---|---|---|
<median of n runs; state cold or warm per row>

## Where the time went
| # | Finding | Measured cost | Evidence | Possible fix, class |
|---|---|---|---|---|
<ranked by cost; each row backed by a run, an ablation or a profile>

## Changes
| # | Change | Switch | Scenario | Off | On | Gain | Picture | Price |
|---|---|---|---|---|---|---|---|---|
<one row per kept change; "Picture" = parity verdict; "Price" = load time, memory, complexity, or none>

Reverted or rejected: <change, and why: no gain outside the noise, picture changed, tests failed>

## After
<the baseline table again with the final build, same scenarios, same conditions; a last column
with the change against the baseline>

## Picture proof
| Scene | Noise between unchanged captures | Change | Verdict |
|---|---|---|---|
<mask coverage, ppm, busiest window, tone; the mutant run that proved the check can fail;
which captures were also inspected by eye>

## Not done, and why
<measured costs that were left, with the reason: ceiling too low, risk, belongs to an offer>

## Offers
| Lever | Measured or estimated gain, on what hardware | What changes on screen | Class |
|---|---|---|---|
<near-lossless and lossy options, with side-by-side pictures; nothing here was applied>

## Weak hardware
<What was measured on real weak devices, what only emulated, what is unknown. The capture to
ask players for, if none exists.>

## What still costs the most
<the top remaining costs after the changes, so the next round starts from facts>

## Guard
<budget file, the check command, where it is wired in>

## How to repeat
<the exact commands for baseline, A/B and parity>
```

## Audit mode

The same report without "Changes", "After" and "Guard". "Where the time went" is the main section, and "Possible fix, class" becomes the plan: lossless fixes in the order of their measured cost with the expected ceiling of each, then the offers. Say what a fix round would need (a switch, a debug freeze hook, access to a device).

## Guard mode

Only "Conditions", "Scenarios", "Baseline" (counts first), "Guard" and "How to repeat".

## The short summary for the conversation

After the file is written, tell the user in a few lines: the before and after of what they complained about, in their terms; the picture verdict; the price, if any; the one decision that is theirs (an offer, a device to test on); where the report is. Leave the tables in the file.
