# Notes

- Complaint: the night forest runs at about 22 fps on a laptop with integrated graphics.
- `run-dpr2.json` is the game as players get it on that laptop (window 1440x810, pixel ratio 2).
- `run-dpr1.json` is the same scene and camera with `setPixelRatio(1)` set for the test only.
- During both runs the operating system's GPU counter: 97 to 99 % at ratio 2, 58 to 66 % at ratio 1.
- The terrain was upgraded to 960 x 960 segments two weeks ago. We suspect that.
