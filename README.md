# Summer Harbor — 6-Layer Pixel Water & Cozywater Wake Lab (WebGL2 · C++17)

**Live Interactive Browser Playground (Zero Install · 60 FPS WebGL2):**
https://dominonotesexpert.github.io/pixel-summer-harbor/

![Summer Harbor Preview](media/harbor-preview.gif)

Turn a flat teal water plane inside a fixed `42°` orthographic pixel-art cove into a sunlit, living summer harbor **without running a full-field fluid solver** — combining 6 pixel-locked shader layers, a 272-line procedural 3D varnished wooden launch (normal + mirrored reflection passes with automatic 1px pixel outline), warped Voronoi shallow caustics, and [Cozywater](https://github.com/LeanEntropy/cozywater) (MIT) 4-point buoyancy & sailed-path turning wakes.

## 12-Frame 6-Step Breakdown

![12-Frame 6-Step Breakdown](media/six-steps.jpg)

## Live Interactive Browser Lab (`index.html`)

Open **https://dominonotesexpert.github.io/pixel-summer-harbor/** in any desktop or mobile WebGL2 browser — or download and open [`index.html`](index.html) offline (`~804 KB`, zero external dependencies, all lossless `576×576` plates embedded inline):

- **Wipe Split mode (`W`):** Drag the divider horizontally (or toggle **Auto Wipe**) to compare **Base Water** vs **Living Harbor** pixel-for-pixel, even while the boat sails across the split line.
- **Auto Cruise mode:** Full unobstructed `60 FPS` harbor loop following a uniform arc-length Catmull-Rom path.
- **Steer Boat mode (`WASD` / Arrow Keys / Click or Drag Water):** Drive the procedural 3D wooden launch yourself across the bay and watch Cozywater's curved double-arm foam wake bend along your exact sailed path and dissolve where it was laid.
- **6-Step Build-Up (`0`–`6`) & Independent Layer Toggles (`1`–`6`, `P` for 4-Point Buoyancy Probes):** Strip the harbor back to flat base water and inspect every layer individually.
- **Two Live Engineering A/B Sliders:**
  - **Trail Budget (`20` ↔ `160 pts`):** Drag down to Cozywater's default `20` points (`1.00 m` spacing) during tight turns to see polygonal kinks appear, then pull up to `160` points (`0.20 m` spacing) for silky harbor arcs.
  - **Pixel Stepping (`0%` ↔ `100%`):** Blend between discrete `crush()` quantized color bands (5–12 levels) and smooth unquantized shading to see why color stepping preserves crisp pixel art.
- **1-Click Copy GLSL Shader:** Copy the complete WebGL2 fragment shader ([`shaders/summer_harbor_water.frag`](shaders/summer_harbor_water.frag)) directly from the browser.

## How It Works (6 Pixel-Locked Layers)

| Step | Layer | Key Technique |
|---|---|---|
| **01** | **Depth & Voronoi Caustics** | Separates shallow vs deep water from the shoreline outline and scrubs baked static specular dashes from the 2D shore plate before shading. Warped dual-phase Voronoi cellular ridges (`sqrt(d2) - sqrt(d1)`) project sunlit caustic nets onto submerged stones. |
| **02** | **Pixel Wavelets & Sun Glints** | Multi-scale value-noise wavelets quantized into 6 discrete shading bands plus 200+ discrete pixel sun glints with individual sine fade-in/fade-out lifecycles. |
| **03** | **Dynamic Reflections** | Subsurface lakebed refraction uses short wave offsets, while pier, shoreline, and the inverted-camera 3D launch reflection stretch more strongly across water ripples. |
| **04** | **Shore & Piling Foam Rings** | Analytical concentric lapping waves and broken foam fringes computed directly from Euclidean distance to the 51-vertex shoreline polyline, 4 dock pilings, and hull contour — zero fluid grid required. |
| **05** | **4-Point Buoyancy** | Directly uses Cozywater's 30-line `Floater` (`vendor/floater.ts`, radius `1.04 m`, `tilt 0.82`, `ease 0.155`) sampling a shared 3-sine swell at bow, stern, port, and starboard, plus turn-rate banking. |
| **06** | **Curved Sailed-Path Wake & Spray** | Uses Cozywater's `WakeState` historical polyline (`MAX_TRAIL` expanded `20 → 160`, spacing `1.0 m → 0.20 m`) so the wake bends naturally along curved turns instead of swinging rigidly behind the hull. The real-time WebGL2 demo evaluates each segment's directional lateral wave lobe into a `288×288` `WakeField` in **1 instanced draw call** using hardware `gl.MAX` superposition (eliminating Voronoi bisector seams on tight 360° turns and self-crossing wakes), paired with ballistic droplets spawned from historical boat poses. |

## Real-Time WebGL2 vs Offline C++17 Reference Renderer

This repository includes **both**:

1. **Real-Time Browser Lab (`index.html` & `shaders/summer_harbor_water.frag`):** Runs live on WebGL2 by moving the procedural 3D boat mesh, instanced Huygens `gl.MAX` `WakeField`, spray particles, and 6-layer pixel water composite onto the GPU. (Tip: append `?donut=1` to stress-test a tight 360°+ self-crossing donut turn.)
2. **Original Offline C++17 + Node.js Reference Renderer (`render.sh`, `src/`):** Generates the `1152×1152 @ 60 fps` (2× nearest-neighbor from `576×576`), 12-second (720-frame) silent tutorial video (`renders/Summer-Harbor-v01.mp4`). Offline video framerate does not represent browser runtime performance; see the live WebGL2 demo above for real-time performance.

### Local Reproduction of the Offline Reference Video

Requirements: Node.js 24+, npm, C++17 compiler, ImageMagick 7 (`magick`), `ffmpeg`, `ffprobe`.

```bash
bash render.sh   # Runs src/helm.mjs, builds src/main.cpp, renders renders/Summer-Harbor-v01.mp4 & runs verify.sh
bash verify.sh   # Verifies 720-frame encoding, pose continuity, hero frame & 12-frame sheet
```

## Engineering Trade-Offs & Scope Boundaries

- **Fixed `42°` camera:** Shoreline, boathouse, and wooden pier come from a fixed-angle 2D plate (`art/shore.png`); free 3D camera orbit requires replacing the 2D shore masks with a full 3D shoreline distance field (as in upstream Cozywater).
- **Analytical wake vs fluid PDE:** Historical polyline projection + analytical piling rings keep GPU cost tiny and deterministic, so wakes do not physically rebound off dock pilings or rocks.

## Repository Structure

```text
.
├── index.html                        # Self-contained 60 FPS WebGL2 interactive playground (GitHub Pages)
├── shaders/
│   └── summer_harbor_water.frag      # Standalone WebGL2 6-layer pixel water GLSL fragment shader
├── src/
│   ├── helm.mjs                      # 60 Hz Cozywater Floater + dense WakeState (160 pts / 0.20 m) sampler
│   ├── boat.hpp                      # 272-line procedural 3D varnished launch + mirrored reflection pass
│   ├── harbor.hpp                    # Shoreline polyline, 4 pilings, static-glint scrubbing & timeline
│   ├── water.hpp                     # C++17 CPU 6-layer pixel water, Voronoi caustics & wake projection
│   ├── main.cpp                      # Multi-threaded 576x576 compositor, ballistic spray & HUD
│   ├── vec.mjs
│   └── font.sh
├── vendor/                           # Upstream Cozywater 0.3.3 core modules & MIT license
│   ├── floater.ts
│   ├── wakeState.ts
│   ├── wakeField.ts
│   └── LICENSE
├── art/                              # Concept art, clean shore plate & pre-rasterized HUD glyphs
├── media/                            # Animated preview GIF, hero JPG & 12-frame breakdown sheet
├── render.sh                         # Offline C++17 + Node.js reference render pipeline
├── verify.sh                         # Export & pose continuity verification
├── package.json
└── LICENSE                           # MIT
```

## Credits & License

- **Cozywater 0.3.3** by **Ohad Barzilay (Civax)** — MIT License (`vendor/LICENSE`, https://github.com/LeanEntropy/cozywater). Directly used modules: `packages/water/src/core/floater.ts` and `wakeState.ts`; `wakeField.ts` served as architectural reference.
- Project code and WebGL2 interactive demo are released under the **MIT License** ([`LICENSE`](LICENSE)).
