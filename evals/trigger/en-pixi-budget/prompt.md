---
tags: [trigger]
max_turns: 3
timeout_seconds: 120
allowed_tools: [Skill, Read, Glob, Grep]
disallowed_tools: [Task]
runs: 1
---
I want a performance budget for our PixiJS game so that CI fails when somebody adds too many draw calls or a long frame.
