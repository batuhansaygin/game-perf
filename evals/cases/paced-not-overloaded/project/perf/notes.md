# Notes

- Complaint: about 28 fps on a 60 Hz laptop screen, window 1512x860 at pixel ratio 2, plugged in.
- `gpu-clock.txt`: the operating system's GPU sampler while the game ran.
- `run.json`: timing run. `run-ratio1.json`: the same flight with `setPixelRatio(1)` set for the test only.
- The GPU is at 91 %, so we are GPU bound. We plan to render at 75 % resolution and upscale.
