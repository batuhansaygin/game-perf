# Sources for skills/game-perf/references/godot.md (checked 2026-12-30, Godot 4.8 stable)

## Command line, main loop, settings
- Command line arguments and which builds accept them — https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html
- `--print-fps` format, `TIME_PROCESS` / `TIME_PHYSICS_PROCESS` are the max over the last second, draw inside process time, `--clear-shader-cache` removes only the project's `.godot/shader_cache`, `-d --profiling`, `--gpu-profile` — https://github.com/godotengine/godot/blob/4.8-stable/main/main.cpp
- `max_fps` applied with vsync off, sleep when the window cannot draw or in low processor mode — https://github.com/godotengine/godot/blob/4.8-stable/core/os/os.cpp
- `VSYNC_DISABLED` class text (contradicts the above), Compatibility supports only Enabled/Disabled — https://docs.godotengine.org/en/stable/classes/class_displayserver.html
- Delta smoothing only under vsync, fixed step under `--fixed-fps` — https://github.com/godotengine/godot/blob/4.8-stable/main/main_timer_sync.cpp
- `vsync_mode`, `max_fps`, `delta_smoothing`, physics step cap, `low_processor_mode`, `thread_model`, `flush_stdout_on_print`, Swappy, ETC2/ASTC import, occlusion culling, mesh LOD threshold, renderer setting — https://docs.godotengine.org/en/stable/classes/class_projectsettings.html
- `Engine.time_scale`, `max_physics_steps_per_frame` — https://docs.godotengine.org/en/stable/classes/class_engine.html
- Thread model values (1 Safe, 2 Separate) — https://github.com/godotengine/godot/blob/4.8-stable/core/config/project_settings.cpp
- `OS.get_cmdline_user_args`, `is_debug_build`, `get_user_data_dir` — https://docs.godotengine.org/en/stable/classes/class_os.html
- `assert` runs only in debug builds — https://docs.godotengine.org/en/stable/classes/class_%40gdscript.html

## Counters, debugger
- Monitor constants and their units — https://docs.godotengine.org/en/stable/classes/class_performance.html
- Rendering info, viewport render time, GPU power-state note — https://docs.godotengine.org/en/stable/classes/class_renderingserver.html
- Draw totals include 2D canvas draws (class note says some values are 3D only) — https://github.com/godotengine/godot/blob/4.8-stable/servers/rendering/renderer_viewport.cpp
- GPU timestamps only on desktop GL in Compatibility — https://github.com/godotengine/godot/blob/4.8-stable/drivers/gles3/storage/utilities.cpp
- GPU timestamps on Metal depend on sync mode and device — https://github.com/godotengine/godot/blob/4.8-stable/drivers/metal/rendering_device_driver_metal3.cpp
- Compatibility pipeline counters return 0 — https://github.com/godotengine/godot/blob/4.8-stable/drivers/gles3/rasterizer_scene_gles3.h
- Export measures as CSV (monitors, blank line, profiler), Video RAM CSV — https://github.com/godotengine/godot/blob/4.8-stable/editor/debugger/script_editor_debugger.cpp
- Monitors sent once per second — https://github.com/godotengine/godot/blob/4.8-stable/core/debugger/remote_debugger.cpp
- Visual Profiler scope — https://docs.godotengine.org/en/stable/tutorials/scripting/debug/debugger_panel.html
- Profiler does not cover C#, has overhead — https://docs.godotengine.org/en/stable/tutorials/scripting/debug/the_profiler.html
- Deploy with Remote Debug — https://docs.godotengine.org/en/stable/tutorials/scripting/debug/overview_of_debugging_tools.html
- Editor remote debug host and port — https://docs.godotengine.org/en/stable/classes/class_editorsettings.html
- `Loading resource` verbose line — https://github.com/godotengine/godot/blob/4.8-stable/core/io/resource_loader.cpp

## Screenshots
- `frame_post_draw` before `get_image` — https://docs.godotengine.org/en/stable/classes/class_viewport.html
- `seed` / automatic `randomize` — https://docs.godotengine.org/en/stable/classes/class_%40globalscope.html
- Particle `use_fixed_seed`, `seed` — https://docs.godotengine.org/en/stable/classes/class_gpuparticles3d.html
- Movie Maker: non-real-time, PNG sequence, available in exported projects — https://docs.godotengine.org/en/stable/tutorials/animation/creating_movies.html
- PNG frame numbering; the old-frame removal loop does not advance its index — https://github.com/godotengine/godot/blob/4.8-stable/servers/movie_writer/movie_writer_pngwav.cpp

## Hitches and steady cost
- Ubershaders and precompilation (4.4), what they miss, monitors, Shader Baker (4.5, not with `--headless`) — https://docs.godotengine.org/en/stable/tutorials/performance/pipeline_compilations.html
- Shader and pipeline cache locations — https://github.com/godotengine/godot/blob/4.8-stable/servers/rendering/rendering_device.cpp
- Compatibility shader stutter workaround, jitter vs stutter — https://docs.godotengine.org/en/stable/tutorials/rendering/jitter_stutter.html
- Threaded loading — https://docs.godotengine.org/en/stable/tutorials/io/background_loading.html
- Building nodes off-tree — https://docs.godotengine.org/en/stable/tutorials/performance/thread_safe_apis.html
- C# GC pauses, node cost, server APIs — https://docs.godotengine.org/en/stable/tutorials/performance/cpu_optimization.html
- `GC.CollectionCount` — https://learn.microsoft.com/en-us/dotnet/api/system.gc.collectioncount
- `GC.GetTotalAllocatedBytes` — https://learn.microsoft.com/en-us/dotnet/api/system.gc.gettotalallocatedbytes
- GDScript uses reference counting, no garbage collector — https://docs.godotengine.org/en/stable/tutorials/scripting/gdscript/gdscript_basics.html
- Typed GDScript is faster — https://docs.godotengine.org/en/stable/tutorials/scripting/gdscript/static_typing.html
- `intersect_ray_into` and friends — https://docs.godotengine.org/en/stable/classes/class_physicsdirectspacestate3d.html
- 4.8 changes (query result objects, embedded game default) — https://godotengine.org/releases/4.8/
- 2D batching breaks — https://github.com/godotengine/godot/blob/4.8-stable/servers/rendering/renderer_rd/renderer_canvas_render_rd.cpp
- 2D batching in Forward+/Mobile since 4.4, Compatibility since 4.0 — https://godotengine.org/article/dev-snapshot-godot-4-4-dev-3/
- Instancing only in Forward+, transparency cost — https://docs.godotengine.org/en/stable/tutorials/performance/optimizing_3d_performance.html
- Fill-rate test, overdraw — https://docs.godotengine.org/en/stable/tutorials/performance/gpu_optimization.html
- MultiMesh culled as one — https://docs.godotengine.org/en/stable/tutorials/performance/using_multimesh.html
- Light limits, shadow splits — https://docs.godotengine.org/en/stable/tutorials/3d/lights_and_shadows.html
- Renderer feature differences — https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html
- Occlusion culling and its failure modes — https://docs.godotengine.org/en/stable/tutorials/3d/occlusion_culling.html
- Visibility range fade modes are Forward+ only — https://docs.godotengine.org/en/stable/classes/class_geometryinstance3d.html
- Mesh LOD, debug draw to disable it — https://docs.godotengine.org/en/stable/tutorials/3d/mesh_lod.html
- Texture streaming (experimental) — https://docs.godotengine.org/en/stable/tutorials/rendering/texture_streaming.html
- 2D physics interpolation in 4.3 — https://godotengine.org/releases/4.3/
- 3D physics interpolation in 4.4 — https://godotengine.org/releases/4.4/

## Mobile
- Android extra command line arguments option — https://github.com/godotengine/godot/blob/4.8-stable/platform/android/export/export_plugin.cpp
- Android log tag `godot` — https://github.com/godotengine/godot/blob/4.8-stable/platform/android/os_android.cpp
- Godot's Android views are SurfaceViews — https://github.com/godotengine/godot/blob/4.8-stable/platform/android/java/lib/src/main/java/org/godotengine/godot/vulkan/VkSurfaceView.kt
- SurfaceFlinger timestats commands for games — https://developer.android.com/games/optimize/framerate
- Games outside the View system bypass Choreographer — https://developer.android.com/topic/performance/vitals/render
- Instruments Game Performance template includes Metal System Trace — https://developer.apple.com/videos/play/wwdc2018/612/
