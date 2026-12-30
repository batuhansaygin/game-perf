# Godot
Checked against: Godot 4.8 stable (class reference, manual and engine source at `4.8-stable`), 2026-12-30. On an older 4.x, check the "since" notes. Web export: see the web page.

## Measure
Time only a **release export**. Editor and debug-template runs carry debug checks (`assert` only runs there) and the debugger; use them for attribution. New 4.8 projects also embed the played game inside the editor.
```
godot --headless --path <proj> --export-release "<preset>" /abs/out/game     # --headless skips the Shader Baker
<game> --disable-vsync --max-fps 0 --resolution 1920x1080 -- --gp-out=/abs/a1.csv
```
On macOS run the binary inside the `.app`. Uncap: `--disable-vsync`, or `display/window/vsync/vsync_mode=0` under `[display]` in `project.godot`, or `DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)`; plus `Engine.max_fps = 0` (`application/run/max_fps`). `--print-fps` prints `Project FPS: N (X mspf)` each second: an average, useless for hitches.

### Per-frame log
Save as `res://gp_frames.gd`, add `GpFrames="*res://gp_frames.gd"` under `[autoload]`. Idle unless `--gp-out` is given (arguments after `--`).
```gdscript
extends Node
var out := ""
var warmup := 5.0
var seconds := 30.0
var rows := PackedStringArray()
var ms := PackedStringArray()
var t0 := 0
var prev := 0
var steps := 0
var vp: RID

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--gp-out="): out = a.trim_prefix("--gp-out=")
		if a.begins_with("--gp-warmup="): warmup = a.trim_prefix("--gp-warmup=").to_float()
		if a.begins_with("--gp-seconds="): seconds = a.trim_prefix("--gp-seconds=").to_float()
	set_process(out != "")
	if out == "": return
	process_mode = Node.PROCESS_MODE_ALWAYS
	vp = get_viewport().get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(vp, true)
	print(RenderingServer.get_video_adapter_name(), " | ", RenderingServer.get_current_rendering_method(), " | ", RenderingServer.get_current_rendering_driver_name(), " | debug=", OS.is_debug_build())
	rows.append("frame_ms,delta_ms,render_cpu_ms,gpu_ms,physics_steps,draws,nodes,pipe_surface,pipe_draw")
	t0 = Time.get_ticks_usec()

func _process(delta: float) -> void:
	var now := Time.get_ticks_usec()
	var t := (now - t0) / 1e6
	var s := Engine.get_physics_frames()
	if t >= warmup and prev > 0:
		ms.append("%.3f" % ((now - prev) / 1000.0))
		rows.append("%s,%.3f,%.3f,%.3f,%d,%d,%d,%d,%d" % [ms[ms.size() - 1], delta * 1000.0,
			RenderingServer.viewport_get_measured_render_time_cpu(vp) + RenderingServer.get_frame_setup_time_cpu(),
			RenderingServer.viewport_get_measured_render_time_gpu(vp), s - steps,
			Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
			Performance.get_monitor(Performance.OBJECT_NODE_COUNT),
			Performance.get_monitor(Performance.PIPELINE_COMPILATIONS_SURFACE),
			Performance.get_monitor(Performance.PIPELINE_COMPILATIONS_DRAW)])
	prev = now
	steps = s
	if t >= warmup + seconds:
		set_process(false)
		if out == "print":
			for r in rows: print("GP,", r)
		else:
			FileAccess.open(out, FileAccess.WRITE).store_string("\n".join(rows) + "\n")
			FileAccess.open(out + ".frames.txt", FileAccess.WRITE).store_string("\n".join(ms) + "\n")
		get_tree().quit()
```
`node scripts/compare.mjs stats a1.csv --column frame_ms`; for `ab` pass the `.frames.txt` files.
- `frame_ms`: wall clock between `_process` calls, including vsync wait and the fps cap. Not the on-screen present time.
- `delta_ms`: game time, **not** frame time: scaled by `Engine.time_scale`, smoothed under vsync (`application/run/delta_smoothing`), adjusted by physics jitter fix, shortened when physics hits its step cap, constant under `--fixed-fps`.
- Render CPU/GPU: this viewport only (add each SubViewport drawn every frame), excludes scripts and physics, lags the row. Hidden costs of the logger are equal in A and B.

### Other counters
- `Performance.get_monitor(Performance.X)`: `TIME_FPS`; `TIME_PROCESS` and `TIME_PHYSICS_PROCESS` (seconds, but the **maximum over the last second**; process includes draw submission and can include present wait); `RENDER_TOTAL_{OBJECTS,PRIMITIVES,DRAW_CALLS}_IN_FRAME`; `RENDER_{VIDEO,TEXTURE,BUFFER}_MEM_USED`; `OBJECT_COUNT`, `OBJECT_NODE_COUNT`; debug only: `OBJECT_ORPHAN_NODE_COUNT`, `MEMORY_STATIC`; `PIPELINE_COMPILATIONS_{CANVAS,MESH,SURFACE,DRAW,SPECIALIZATION}` (cumulative). Own values: `Performance.add_custom_monitor`.
- `RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_...)`: the same render and pipeline figures. 2D draws alone: `viewport_get_render_info(vp, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_CANVAS, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)`.
- `--gpu-profile`: per-pass GPU ms to stdout every second (release too).
- GDScript functions, no editor: `godot -d --profiling --path <proj>` prints a per-function list every second (debug binary).
- Suspect block: `Time.get_ticks_usec()` before and after. `--verbose` logs `Loading resource:` lines.
- Screenshots and video memory say nothing about each other: the Video RAM panel lists per-resource sizes.

### When the user has the editor
Ask for one of: Debugger > **Monitors**, then **Misc > Export measures as CSV** (1 sample/s, for trends, not hitches; if the **Profiler** was started, its per-frame table follows after a blank line: split there); **Profiler** > Start (C# not covered); **Visual Profiler** > Start, screenshot of CPU and GPU lists; **Video RAM** > export to CSV. Exported build: debug export with **Debug > Deploy with Remote Debug** (one-click deploy), or run it with `--remote-debug tcp://<editor-ip>:6007` with **Keep Debug Server Open** on and editor setting `network/debug/remote_host` set to the LAN address (default: localhost only).

### CPU-bound or GPU-bound
| Seen (uncapped) | Meaning |
|---|---|
| `gpu_ms` close to `frame_ms` | GPU |
| `gpu_ms` small, `render_cpu_ms` large, many draws | CPU: draw submission |
| both small, `frame_ms` large | CPU: scripts, physics, other main-thread work |

`gpu_ms` of 0 means unavailable (possible on Metal and on any GLES/ANGLE Compatibility context), not free. Then, as a diagnosis only, halve the render resolution (`--resolution`, or `scaling_3d_scale` when stretch mode is `viewport`): faster means fill-bound.

### Screenshots for parity.mjs
Autoload **first** in the list, so the seed precedes other scripts:
```gdscript
extends Node
var dir := ""
var at: Array[int] = []
var n := 0
func _init() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--gp-shots="): dir = a.trim_prefix("--gp-shots=")
		if a.begins_with("--gp-at="):
			for f in a.trim_prefix("--gp-at=").split(","): at.append(f.to_int())
	if dir != "": seed(1)
func _process(_delta: float) -> void:
	n += 1
	if dir == "" or n not in at: return
	var frame := n
	await RenderingServer.frame_post_draw
	get_viewport().get_texture().get_image().save_png("%s/f%05d.png" % [dir, frame])
	if frame == at.max(): get_tree().quit()
```
`<game> --fixed-fps 60 --resolution 1280x720 -- --gp-shots=/abs/A --gp-at=120,600` for sets A, A2, B; keep `--rendering-method` (`forward_plus|mobile|gl_compatibility`) and `--rendering-driver` identical. Fix `RandomNumberGenerator` seeds, set particles' `use_fixed_seed` + `seed`, script the camera and input. `--write-movie /abs/empty_dir/f.png --quit-after 600` also writes `f00000000.png`...; use an empty directory (old frames are not reliably removed).

## Hitches
| # | Cause | Confirm by |
|---|---|---|
| 1 | Pipeline/shader compile at first use. Forward+/Mobile have ubershaders + precompilation since 4.4; not covered: **2D** (compiles on first draw), effects not instanced until gameplay, features first enabled mid-game (MSAA, reflection probe, TAA, SDFGI...), meshes loaded on the main thread, material overrides at mesh load. **Compatibility has none of it** | only on first occurrence/first run; `pipe_surface`/`pipe_draw` jump on that row. Compatibility always reports 0: compare first and second occurrence after clearing caches |
| 2 | `load()` / `instantiate()` on the main thread | `--verbose` load lines; timing around the call |
| 3 | Node creation/free bursts | `nodes` jumps on the spike rows |
| 4 | Physics catch-up: up to `physics/common/max_physics_steps_per_frame` (8) steps after a slow frame; past that the game slows down | `physics_steps` > 1 around spikes; `TIME_PHYSICS_PROCESS` high |
| 5 | C# garbage collection | log `GC.CollectionCount(n)` and `GC.GetTotalAllocatedBytes()` per frame |
| 6 | GDScript array/dictionary churn and copies. GDScript has no GC (reference counting): the cost is the allocation and work itself, not a collector pause | Profiler self time; timing around it |

Motion judder with flat frame times is not a hitch: physics ticks not matching the display. See interpolation below.

## Steady cost
Establish CPU or GPU first.
| Cause | Confirm by |
|---|---|
| Draw calls. Automatic 3D instancing of identical mesh+material exists only in Forward+, not for alpha-blended materials; Mobile and Compatibility have none | `draws`; hide groups and re-measure |
| Lights and shadows (Compatibility draws shadowed lights in extra passes; 4-split directional shadows redraw geometry per split) | Visual Profiler / `--gpu-profile` shadow passes; toggle `shadow_enabled` |
| Transparent overdraw (drawn back to front, no depth rejection among them) | GPU time falls with resolution and when the group is hidden |
| GI and screen effects: SDFGI, VoxelGI, SSR, SSIL, SSAO, volumetric fog, glow, MSAA | per-pass times; toggle one at a time |
| Script time: `_process` on thousands of nodes, untyped hot loops | `godot -d --profiling`, Profiler |
| 2D batches broken by a change of texture, material, filter/repeat, blend mode, lit/unlit, clip, or command type (rect, ninepatch, polygon). Forward+/Mobile batch 2D since 4.4, Compatibility since 4.0 | 2D draw count close to item count |
| Physics pairs, high tick rate | `PHYSICS_{2D,3D}_COLLISION_PAIRS`, `TIME_PHYSICS_PROCESS` |

Rendering thread: `rendering/driver/threads/thread_model` 1 = Safe (default), 2 = Separate (or `--render-thread separate`): overlaps rendering with the main thread, may add jitter, marked experimental with known crashes.

**Mobile.** Renderer: `rendering/renderer/rendering_method.mobile` (default `mobile`). Mobile lacks SDFGI, VoxelGI, SSAO, SSR, SSIL, volumetric fog, TAA, FSR2. Compatibility lacks those except SSAO, plus MSAA 2D, FXAA, SMAA and CompositorEffects. Both cap lights at 8 omni + 8 spot per mesh (raisable in Compatibility only).
- Heat: run long with the same scripted load, compare first and last minute; cool between A and B.
- Android: arguments go in export preset option `command_line/extra_args`; use `--gp-out=print` and `adb logcat -s godot`. Swappy (`display/window/frame_pacing/android/enable_frame_pacing`, on by default) may lower the fps target; switch it off in the measuring build. Present timing: `adb shell dumpsys SurfaceFlinger --timestats -clear -enable`, later `-dump`, then `-disable`; read the `SurfaceView[<package>...]` layer. Godot draws into a SurfaceView, outside the View system that `gfxinfo` is about: do not use `gfxinfo`.
- iOS: export to Xcode, Instruments **Game Performance** template (includes Metal System Trace).
- Textures: `rendering/textures/vram_compression/import_etc2_astc`; changing it does not reimport existing textures (close the editor, delete `.godot/imported/`).

## Fixes
| Fix | Use when | Class | Prove with |
|---|---|---|---|
| Instantiate effect scenes hidden during loading (4.4+, Forward+/Mobile); enable MSAA/probes/etc. before assets load | hitch 1 | lossless | cold-cache log + parity |
| Compatibility: draw every material/particle once in view behind an opaque loading UI | hitch 1 | lossless | cold-cache log |
| Export option **Shader Baker** (4.5+, not Compatibility): first-load time, not stutter | slow first load | lossless | cold load time |
| `ResourceLoader.load_threaded_request` early, poll `load_threaded_get_status`, then `load_threaded_get` (blocks if not done); build nodes off-tree, `add_child.call_deferred`, spread over frames | hitch 2 | lossless; near-lossless if something appears later | spike rows, parity |
| Pool and reuse nodes | hitch 3 | lossless (reset state) | spikes, parity |
| Reuse buffers/result objects (4.8: `intersect_ray_into` etc.); C#: cache `StringName`/`NodePath` | hitch 5, 6 | lossless | allocation log |
| Static typing, fewer `_process` callbacks, move hot loop to C#/GDExtension, use RenderingServer/PhysicsServer directly | script time | lossless | profiler, parity |
| `MultiMeshInstance3D` for many identical meshes, split by area | draws | lossless only if parity passes: one unit for culling, LOD and per-mesh light limit | parity along the camera path |
| Share materials, atlas 2D textures, group siblings by texture | 2D batches | lossless if draw order and filtering are unchanged | parity |
| `cast_shadow` off on casters whose shadow is never seen | shadow passes | near-lossless | parity, several views |
| Occlusion culling: `rendering/occlusion_culling/use_occlusion_culling` + `OccluderInstance3D` (**Bake Occluders** in editor); costs CPU, little gain in open scenes | CPU draw-bound, interiors | near-lossless (bad bakes hide visible objects) | parity + camera sweep |
| Visibility ranges (HLOD); fade modes work only in Forward+ | distant detail | near-lossless | side by side at transition distances |
| Generated mesh LOD at default threshold on meshes that had none | vertex cost | near-lossless | `DEBUG_DRAW_DISABLE_LOD` vs normal |
| Physics interpolation (2D 4.3+, 3D 4.4+) | judder | near-lossless: stills same, motion and input lag differ | user side by side |
| `max_fps` cap | heat, throttling | lossy (each image is the same, the motion has fewer frames): an offer | sustained run |
| Raise `rendering/mesh_lod/lod_change/threshold_pixels` | vertex cost | lossy | on request |
| Lower `rendering/scaling_3d/scale`, FSR | fill | lossy | on request |
| Smaller shadow atlas / directional size, fewer splits, shorter shadow distance, fewer lights, light distance fade | shadows | lossy | on request |
| Lower MSAA, drop or cheapen GI/post effects, bake to LightmapGI | GPU | lossy | on request |
| Switch renderer (Forward+ → Mobile → Compatibility) | base cost | lossy | on request |
| Lower `physics_ticks_per_second` | physics | changes behaviour | on request |
| VRAM compression, texture streaming (4.8, experimental, 3D) | memory | lossy unless approved side by side | side by side |

## Traps
- Vsync on hides gains. Compatibility supports only Enabled/Disabled; a driver can force vsync regardless.
- `max_fps` still caps with vsync off (the `VSYNC_DISABLED` class text suggests otherwise).
- A capped GPU downclocks, inflating `gpu_ms`.
- `--headless` renders nothing: no GPU time, draw counts or screenshots.
- A minimised or undrawable window is not rendered and the loop sleeps. Keep it visible.
- `application/run/low_processor_mode` sleeps and skips unchanged redraws: off while measuring.
- `--write-movie` (Movie Maker) is not real time: never time with it.
- The Profiler and `--profiling` add overhead: attribute with them, time without them.
- First run differs from later runs: shader cache `user://shader_cache`, pipeline cache `user://vulkan/`, plus the driver's own. `--clear-shader-cache` only clears `<project>/.godot/shader_cache`. For cold runs delete the `user://` folders (`OS.get_user_data_dir()`); report cold and warm separately.
- With stretch mode `viewport`, window size does not change render resolution; compare A and B at identical sizes.
- Release builds do not flush stdout on each print: end with `get_tree().quit()`, not a kill.
