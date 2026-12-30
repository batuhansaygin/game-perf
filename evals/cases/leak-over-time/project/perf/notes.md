# Notes

- Complaint: smooth at the start, choppy after ten minutes. The laptop also gets warm, so we assume it
  is thermal throttling and were about to lower the quality after a few minutes of play.
- `env.json`: the machine, right after the ten-minute session.
- `soak.csv`: the rows of the game's own log (`src/game/stats-log.js`) for one session.
- `min10.json`: a probe run in the tenth minute, with `--cpu-profile --three`.
- `min01.json`: the same in the first minute.
