# Notes

- Complaint: on a 144 Hz monitor the game sits around 70 fps once the lobby fills up (40 players).
  With an empty lobby it holds 144.
- `run.json`: timing run with 40 players. `profile.json`: the same lobby with `--cpu-profile`.
- Our guess is 40 animated characters being too much for the renderer.
