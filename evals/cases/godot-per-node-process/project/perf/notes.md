# Notes

- Complaint: the field scene runs at about 35 fps on a school laptop; the menu runs at 60.
- Godot 4.3, Compatibility renderer, exported debug build, editor debugger attached.
- `monitors.txt`: Debugger > Monitors, typed out after 60 s in the field.
- `profiler.txt`: Debugger > Profiler, "Self" view, one typical frame.
- We think linear-mipmap filtering on 2000 glowing sprites is the problem.
