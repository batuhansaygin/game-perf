# Notes

- Complaint: around 30 fps on the office laptops when the camera looks down the piers.
- Build measured: `npm run build && npm run preview`, window 1600x900.
- While the scene ran, the operating system's GPU counter showed 24 to 31 % load.
- Halving the pixel ratio for a test changed nothing in the frame time.
- `run.json` is the timing run. `profile.json` was taken separately with `--cpu-profile --three`.
- The art team thinks the 4K quay texture is too big for these machines.
