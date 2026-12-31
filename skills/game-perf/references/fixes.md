# Fixes: families, their class, and how each is proven

A catalogue to choose from after the cost is measured, never before. Engine pages give the concrete API for each family.

**Class** says what the fix does to the picture:

| Class | Meaning | May be applied |
|---|---|---|
| **lossless** | same image by construction, or proven equal within the same-build noise (`parity.mjs`) | by default |
| **near-lossless** | differences only where the eye cannot resolve them under stated conditions (distance, size on screen, motion) | after showing the user side-by-side pictures |
| **lossy** | visible quality traded for speed | only when the user asks, with the measured gain |

A fix that is lossless on paper is lossless in fact only once the parity check says so. The "watch" column lists how each one usually stops being lossless.

Contents: [1 Work that makes no pixels](#1-work-that-makes-no-pixels) · [2 The same picture, cheaper](#2-the-same-picture-cheaper) · [3 Move work off the critical moment](#3-move-work-off-the-critical-moment) · [4 Loading](#4-loading) · [5 Main-thread code](#5-main-thread-code) · [6 Pacing](#6-pacing) · [7 Memory](#7-memory) · [8 Offers](#8-offers-near-lossless-and-lossy) · [9 False economies](#9-false-economies)

## 1 Work that makes no pixels

The best fixes: cost removed, nothing drawn differently. All lossless.

| Fix | Use when | Watch |
|---|---|---|
| Do not render when nothing changed (menus, paused or static scenes) | frames are drawn with identical content | anything that animates must request a frame; cursor and hover effects |
| Skip passes whose output nobody reads: a depth or normal pre-pass without a consumer, an effect at zero strength, a shadow map for a light with no visible receiver | ablating the pass changes nothing on screen | another effect may read the target later; check every quality level |
| Stop drawing what cannot be seen: outside the view, behind opaque interface panels, fully occluded | draw calls stay high when most objects are off screen | bounds must be right (animated and displaced meshes), shadows of off-screen casters still matter |
| Update static things once: shadow maps of static lights and geometry, environment maps, world matrices of objects that never move, static interface layers | they are recomputed every frame with the same result | lossless only while nothing in them moves; needs a rule for invalidation |
| Remove duplicated work: two render loops, the scene rendered twice, unchanged buffers, uniforms or textures uploaded again every frame, redundant state changes | counts per frame exceed what the scene needs | none; simply correct |
| Write to the interface only when the value changed | layout or style work every frame with a static HUD | none |
| Stop work for hidden systems: particles, audio, animation and physics of objects far outside the view | their cost shows with nothing on screen | simulation results may differ; keep game logic exact, and treat a change in simulation as a design decision, not an optimisation |

## 2 The same picture, cheaper

Lossless when the output is equal: prove each one.

| Fix | Use when | Watch |
|---|---|---|
| Instance repeated meshes | the same geometry and material are drawn many times | sorting of transparent instances changes; per-object culling is lost inside one instanced draw |
| Merge static geometry that shares a material | many small static draws | merged meshes cull as one and can cost more vertices; transparent order |
| Share materials: texture atlases or arrays, per-object data in attributes or uniforms | many materials differ only in a texture or a colour | atlas bleeding at mip levels (padding); filtering at tile borders |
| Sort opaque draws front to back; depth pre-pass for expensive fragment shaders | fill-limited scene with opaque overdraw | coplanar surfaces can swap; a pre-pass doubles vertex work |
| Tighten transparent geometry to the visible part of its texture | large mostly empty transparent quads | none |
| Cheaper equivalent shader: constant work hoisted out of the fragment stage, unused samples and branches removed | a hot material has needless work | moving maths to the vertex stage is equal only where it is linear across the triangle; otherwise near-lossless |
| Fewer render-target switches and copies; passes combined | several full-screen passes that could be one | precision of intermediate targets |
| Reorder index and vertex buffers for cache efficiency | vertex-limited meshes | none: the order of triangles changes, the image does not, except for transparent meshes without depth write |
| Right-size the multisampled target chain: resolve once, do not multisample targets that are only blurred | multisampling on targets where it cannot be seen | edges that feed a later sharp composite |
| Use the discrete GPU on dual-GPU laptops (`powerPreference`, the wrapper's switch) | the renderer string shows the integrated GPU on a machine with both | battery life; it is a setting, not a content change |

## 3 Move work off the critical moment

For hitches. The picture is untouched (lossless); the price is load time, memory or complexity, and the report states it.

| Fix | Use when | Watch |
|---|---|---|
| Compile shaders before they are needed: asynchronously while loading, or by drawing each material once out of sight | programs link during draws | every variant that will occur must be warmed, under the same lights, fog and target settings, or the real one compiles anyway; loading gets longer. Where the back end builds a pipeline per target configuration (sample count, format), warm into a target of that configuration; a build cannot be split, so outside a loading screen warming trades a freeze for stutter: pace it by a fence. A program that reports ready is linked, not built: warm by one draw per program into each kind of target, also for objects that arrive during play |
| Keep the set of variants stable: constant light counts (intensity zero, not removal), switches as uniforms and not as compile-time defines, no change of sample count, tone mapping or fog type in play | bulk re-links after a setting or light change | a uniform switch costs a little in the shader: measure |
| Upload textures and buffers ahead, or within a per-frame byte budget | uploads inside stalls | memory rises earlier; streaming order |
| Decode off the main thread: images to bitmaps, meshes and compressed textures in workers | long tasks in loaders | transfer, do not copy, large buffers |
| Precompute mip chains and use GPU-ready texture formats | mip generation or conversion at first use | compressed formats are their own class: see section 8 |
| Pool objects that are created and destroyed in bursts; pre-size arrays | allocation spikes, collection pauses | pools that never shrink are a leak |
| Slice long tasks: build levels, navigation data and caches over several frames | one long task with a clear loop | intermediate states must not be visible |
| Replace blocking GPU queries: no read-backs or error checks in the frame; asynchronous read-back where a value is needed | blocking query time in stalls | results arrive a frame or more later |
| Never rebuild targets in play: allocate quality-dependent targets once per setting, change settings behind a pause or a fade | stalls on quality or resize changes | resize events while dragging a window: debounce |

## 4 Loading

Lossless.

| Fix | Use when |
|---|---|
| Ship less: split code by scene, drop unused assets and variants, strip development code | the first scene downloads what it never uses |
| Compress transfers and cache them with content hashes; preload what the first frame needs, in parallel | large transfers, sequential requests, repeat visits that download again |
| Stream and instantiate while downloading; start with a first playable part | everything waits for the last byte |
| Keep the loading screen alive: decode in workers, slice main-thread work | the progress display freezes |
| Cache processed results on the device: converted assets, built data | the same conversion runs on every start |

## 5 Main-thread code

Lossless for the picture. Game results must stay equal too: run the project's tests, and compare a recorded run where the game is deterministic.

| Fix | Use when |
|---|---|
| Remove allocation from per-frame paths: reuse vectors and arrays, no closures or temporary objects in loops | heap saw-tooth, collection pauses |
| Replace quadratic scans with a spatial index or a cached result | a function's cost grows with the square of the object count |
| Update only what changed: dirty flags for transforms, bounds, interface text | traversal cost with a mostly static scene |
| Move self-contained heavy work to a worker or to WebAssembly: physics, pathfinding, decoding, procedural generation | one system leads the profile and does not need the main thread |
| Batch reads and writes to the document; never read layout after writing it in the same frame | forced layout in the trace |

Running a system less often than every frame (physics at half rate, far animation at a third) changes what the player sees or how the game plays. That is section 8, not this one.

## 6 Pacing

These fix how motion feels, not how long a frame takes.

| Fix | Use when | Class |
|---|---|---|
| One loop on the display's frame callback | two loops, or a timer loop | lossless |
| Fixed simulation step with the rendered state interpolated between steps | judder at refresh rates that the step does not divide | changes motion on screen for the better; show it |
| Clamp the step after a stall; keep simulation time separate from frame time | lurches after hitches | changes behaviour after stalls only; state it |
| Time-based smoothing and animation speeds | motion depends on frame rate | corrects behaviour; state it |
| A steady cap when the budget cannot be held | intervals alternate between one and two refresh periods | lossy: an offer |

## 7 Memory

| Fix | Use when | Class |
|---|---|---|
| Dispose resources when their owner goes; share geometries, materials and textures between equal objects | counts grow over time; duplicates in the census | lossless |
| Drop CPU-side copies of data the GPU already holds, where nothing reads them | high heap with large typed arrays | lossless; picking and collision may read them |
| Bound what accumulates: decals, trails, debris | counts grow with play time | lossless only for what can no longer be seen; a visible cap is lossy |
| Load levels of texture detail by need | video memory pressure on weak devices | near-lossless when the needed level is present before it is visible |

## 8 Offers (near-lossless and lossy)

Never applied silently. Each offer comes with the measured gain on the target hardware and side-by-side crops at the same camera, and leaves the default tier unchanged unless the user decides otherwise.

| Lever | What changes | Class |
|---|---|---|
| Levels of detail by size on screen; impostors far away | geometry detail at distance; popping if thresholds are tight | near-lossless to lossy |
| Lower-resolution textures where they never appear larger on screen; GPU-compressed textures | texel detail; block artefacts on gradients and normal maps | near-lossless at high quality, else lossy |
| Mesh simplification; quantised vertex attributes | silhouettes and shading detail | near-lossless to lossy |
| Updating far or minor systems less often: distant animation, reflections, shadow maps of slow lights | temporal smoothness | near-lossless to lossy |
| Render resolution or pixel ratio; dynamic resolution; upscalers | sharpness everywhere | lossy |
| Antialiasing mode or sample count | edge quality | lossy |
| Shadow resolution, distance, cascades, filtering | shadow sharpness and reach | lossy |
| Post effects off or cheaper: ambient occlusion, bloom, depth of field, motion blur | the look | lossy |
| Draw distance, fog start, density of vegetation and props, particle counts | world richness | lossy |
| Fewer dynamic lights; baked for dynamic lighting | lighting response | lossy |
| Frame-rate cap | smoothness against consistency and heat | lossy |

Adding something that was missing, such as mipmaps or anisotropic filtering, also changes the picture. Usually for the better, and still the user's call.

When offers are needed to reach a playable rate on weak hardware, build them as a tier: detected honestly (renderer string, memory, a short start-up measurement), announced, overridable, remembered, and with the full tier intact for capable machines.

## 9 False economies

Common advice that usually wastes the day or makes things worse:

- Optimising code that is 2 % of the frame. The measured cost is the ceiling of the gain.
- Lowering quality in a game limited by its main thread: the picture gets worse and the frame rate stays.
- Merging everything into one mesh: culling is lost and the vertex load rises.
- Instancing three objects; pooling objects that are created once; workers for tasks smaller than the cost of handing them over.
- Warming every shader permutation that could exist: loading explodes. Warm what the game shows.
- Switching antialiasing off, or halving the pixel ratio, and reporting it as an optimisation.
- Trusting a counter overlay: the frame rate shown by the game is an average and hides the stalls.
- Fixing the scene the developer looks at while players suffer in another one.
