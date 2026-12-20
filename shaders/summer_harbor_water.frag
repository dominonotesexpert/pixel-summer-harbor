#version 300 es
precision highp float;

// Summer Harbor — 6-Layer Pixel Water Composite Shader (WebGL2)
// Adapted for real-time GPU rendering from the Summer Harbor C++17 study,
// powered by Cozywater (MIT, Ohad Barzilay / Civax) 4-point buoyancy & sailed-path wake.

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBg;      // 576x576 shore plate (y=0 top)
uniform sampler2D uBed;     // 576x576 lakebed with baked static specular dashes removed
uniform sampler2D uMask0;   // Opaque RGB: R:margin  G:(shore+16)/180  B:ref
uniform sampler2D uMask1;   // Opaque RGB: R:shallow  G:foamEdge/64  B:(post+12)/76
uniform sampler2D uMask2;   // Opaque RGB: R:treeMask  G:edgeY/255
uniform sampler2D uTbl;     // 512x512 hashed value-noise lookup table
uniform sampler2D uWake0;   // FBO (flipped Y): RG:16-bit dist/145  B:age/5  A:spd/12
uniform sampler2D uWake1;   // FBO (flipped Y): R:along/700  G:tailFade  B:firstSeg  A:valid
uniform sampler2D uMirror;  // FBO (flipped Y): mirrored 3D launch reflection
uniform sampler2D uHull;    // FBO (flipped Y): 3D launch hull sprite with 1px outline
uniform sampler2D uSpray;   // FBO (flipped Y): animated sun glints & ballistic spray droplets

uniform float uTime;
uniform vec4 uBoatPose;     // x, y, cy, yaw
uniform float uBoatSpeed;
uniform float uWipeX;       // 0..1 (< 0.001 disables wipe)
uniform int uWipeInvert;    // 0: Left=Base / Right=Living, 1: Left=Living / Right=Base

// Independent 6-layer toggles (0..1)
uniform float uLDepth;      // 01: Depth & Voronoi caustics
uniform float uLSurface;    // 02: Pixel wavelets & sun glints
uniform float uLMirror;     // 03: Ripple-distorted reflections
uniform float uLRings;      // 04: Shore, piling & hull collar foam
uniform float uLBoat;       // 05: 4-point buoyancy & swell
uniform float uLWake;       // 06: Sailed-path curved wake & spray

// Interactive teaching controls
uniform float uQuantize;    // 1.0 = crisp pixel-stepped shading, 0.0 = smooth
uniform float uWakeGain;    // 0.0..1.5 wake intensity multiplier

const float W = 576.0;
const float S42 = 0.66913060636;
const vec3 MILK = vec3(255.0, 255.0, 234.0);
const vec3 FOAM = vec3(224.0, 255.0, 249.0);
const vec3 GLOW = vec3(255.0, 242.0, 164.0);
const vec3 NAVY = vec3(4.0, 37.0, 52.0);

float sat(float x) { return clamp(x, 0.0, 1.0); }
float sq(float x) { return x * x; }

// Inverted-range safe smoothstep (matches C++ s(a, b, x))
float sstep(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

float fexp(float x) {
  float u = 1.0 - min(1.0, x * 0.0625);
  u *= u; u *= u; u *= u;
  return u * u;
}

float bell(float x) { return fexp(x * x); }

float crush(float v, float levels) {
  float q = floor(v * levels + 0.5) / levels;
  return mix(v, q, uQuantize);
}

float tblAt(int col, int row) {
  return texelFetch(uTbl, ivec2(col & 511, row & 511), 0).r;
}

float valNoise(float x, float y) {
  int ix = int(floor(x));
  int iy = int(floor(y));
  float ux = x - float(ix);
  float vy = y - float(iy);
  float u = ux * ux * (3.0 - 2.0 * ux);
  float v = vy * vy * (3.0 - 2.0 * vy);
  float a = mix(tblAt(ix, iy), tblAt(ix + 1, iy), u);
  float b = mix(tblAt(ix, iy + 1), tblAt(ix + 1, iy + 1), u);
  return mix(a, b, v);
}

// Warped Voronoi cellular ridge caustics in lakebed coordinates
float caustics(float x, float y, float t) {
  float u = x * 0.036 + 0.28 * sin(0.042 * x + 0.067 * y + 1.23 * t)
                      + 0.18 * sin(0.093 * x - 0.039 * y - 0.89 * t);
  float v = y * 0.052 + 0.19 * sin(x * 0.071 - y * 0.023 + 0.93 * t)
                      + 0.21 * sin(0.11 * y + 0.048 * x + 1.4 * t);
  int iu = int(floor(u));
  int iv = int(floor(v));
  float d1 = 9.0;
  float d2 = 10.0;
  for (int j = iv - 1; j <= iv + 1; j++) {
    for (int i = iu - 1; i <= iu + 1; i++) {
      int ii = i & 511;
      int jj = j & 511;
      float ox = float(i) + 0.5 + 0.31 * sin(t * 1.35 + tblAt(jj, ii) * 6.2831853);
      float oy = float(j) + 0.5 + 0.31 * cos(t * 1.17 + tblAt(jj ^ 338, ii) * 6.2831853);
      float d = sq(ox - u) + sq(oy - v);
      d2 = min(d2, max(d, d1));
      d1 = min(d1, d);
    }
  }
  float ridge = sqrt(d2) - sqrt(d1);
  return 0.48 * bell(10.4 * ridge) + 0.36 * bell(ridge * 4.65);
}

ivec2 clampPx(int x, int y) {
  return ivec2(clamp(x, 0, 575), clamp(y, 0, 575));
}

ivec2 fboPx(int x, int y) {
  return ivec2(clamp(x, 0, 575), 575 - clamp(y, 0, 575));
}

void main() {
  int ix = clamp(int(floor(vUv.x * W)), 0, 575);
  int iy = clamp(int(floor(vUv.y * W)), 0, 575);
  float x = float(ix);
  float y = float(iy);
  float t = uTime;

  vec3 bgCol = texelFetch(uBg, ivec2(ix, iy), 0).rgb * 255.0;
  vec3 bedCol = texelFetch(uBed, ivec2(ix, iy), 0).rgb * 255.0;
  vec3 m0 = texelFetch(uMask0, ivec2(ix, iy), 0).rgb;
  vec3 m1 = texelFetch(uMask1, ivec2(ix, iy), 0).rgb;
  vec3 m2 = texelFetch(uMask2, ivec2(ix, iy), 0).rgb;

  float margin = m0.r;
  float shoreDist = m0.g * 180.0 - 16.0;
  float pierRef = m0.b;
  float shallow = m1.r;
  float foamEdge = m1.g * 64.0;
  float postDist = m1.b * 76.0 - 12.0;
  float treeMask = m2.r;
  float edgeY = m2.g * 255.0;

  bool isBaseSide = false;
  if (uWipeX > 0.001) {
    float splitPx = uWipeX * W;
    isBaseSide = (uWipeInvert == 0) ? (x < splitPx) : (x >= splitPx);
  }

  vec3 c = bgCol;
  // Subtle dappled summer sunlight breathing across the bank & trees
  if (!isBaseSide && treeMask > 0.001) {
    float light = valNoise(x * 0.031 + t * 0.20, y * 0.031 + 0.15 * t)
                + 0.34 * valNoise(x * 0.075 - t * 0.53, y * 0.075);
    c *= (1.0 + treeMask * (sstep(0.5, 0.91, light) - 0.5) * 0.095);
  }

  vec3 plain = mix(vec3(43.0, 177.0, 177.0), vec3(12.0, 103.0, 145.0), 0.15 + y * 0.00122);
  vec3 outCol = c;

  if (margin >= 0.001) {
    if (isBaseSide || uLDepth <= 0.001) {
      outCol = mix(c, plain, margin);
    } else {
      float tf = t * 1.52;
      float cur0 = 2.2 * sin(0.19 * y + tf) + 1.7 * sin(y * 0.305 - 1.42 * tf);

      float nx = x * 0.016;
      float ny = y * 0.043;
      float h1 = valNoise(0.55 * nx + 0.32 * t, 0.56 * ny - 0.43 * t);
      float h2 = valNoise(1.47 * nx - 0.43 * t, ny * 1.79 + 0.60 * t);
      float h3 = valNoise(nx * 4.12 + 0.17 * t, ny * 4.72 - t * 1.12);
      float hl = sin(0.047 * x + 0.175 * y - 2.45 * t + 3.45 * h1)
               + 0.52 * sin(0.31 * y - 0.038 * x + 2.21 * t + 3.0 * h2);
      float rippleLight = 0.52 * hl + 0.78 * (h2 - 0.5) + 0.60 * (h3 - 0.5);

      float yaw = uBoatPose.w;
      vec2 dir = vec2(cos(yaw), sin(yaw));
      vec2 side = vec2(-dir.y, dir.x);
      vec2 dp = vec2(x - uBoatPose.x, (y - uBoatPose.y) / S42);
      float along = dot(dp, dir);
      float lat = dot(dp, side);
      float speed = sstep(0.35, 6.6, uBoatSpeed);
      float hw = 20.1 - sstep(8.0, 68.0, along) * 18.7 - sstep(-28.0, -65.0, along) * 4.0;
      float hullDist = max(abs(lat) - hw, max(along - 61.0, -along - 60.0));

      float wake = 0.0, arm = 0.0, ripple = 0.0, swash = 0.0, crest = 0.0, wash = 0.0, flux = 0.0;
      float nearSurface = 0.0;

      // Layer 06: Sailed-path wake field (hardware Z-buffer polyline distance field)
      vec4 wk0 = texelFetch(uWake0, fboPx(ix, iy), 0);
      vec4 wk1 = texelFetch(uWake1, fboPx(ix, iy), 0);
      if (wk1.a > 0.5 && uLWake > 0.001) {
        float r = ((wk0.r * 255.0 * 256.0 + wk0.g * 255.0) / 65535.0) * 145.0;
        float age = wk0.b * 5.0;
        float fSpd = wk0.a * 12.0;
        float len = wk1.r * 700.0;
        float tailFade = wk1.g;
        float firstSeg = wk1.b;

        float v = sat((fSpd - 0.55) / 5.5);
        float dur = (1.0 - sstep(1.46, 3.32, age)) * fexp(0.59 * age);
        float k = v * dur * tailFade * uLWake * uWakeGain;
        if (firstSeg > 0.5 && along > 2.0) k *= sstep(8.0, 0.0, along);

        float noise1 = valNoise(x * 0.18 - t * 1.2, y * 0.22 + t * 0.95);
        float noise2 = valNoise(x * 0.055 + 0.28 * t, y * 0.077 - 0.62 * t);
        float noise3 = valNoise(x * 0.53 - 0.95 * t, y * 0.69 + t * 0.55);
        float base = 16.0 + len * 0.095 + min(age, 2.4) * 4.7;
        float jagged = (noise1 - 0.5) * 7.0 + (noise2 - 0.5) * 10.0 + (noise3 - 0.5) * 4.0;
        float dd = r - base - jagged * 0.68;
        float outer = dd - 6.0 - age * 6.0;
        float line = bell(dd / (3.86 + age * 1.35));
        float burst = bell(outer / (2.4 + age));
        float falloff = sstep(0.0, 24.0, len) * k;

        float high = sin(dd * 0.27 - 2.8 * t + 0.22 * noise1)
                   * bell((dd - 4.0) / (19.0 + age * 7.0)) * falloff;
        ripple = high * 4.0;
        crest = max(0.0, high) * 0.6;
        flux = high;

        float swell = bell((dd - 16.0 - age * 8.0) / 2.3) * sstep(0.32, 0.68, noise2);
        float gap = 1.0 - sstep(0.86, 1.98, age) * sstep(0.25, 0.68, noise1);
        arm = falloff * (line * 1.2 + burst * 0.54 + swell * 0.49)
            * (0.52 + 0.8 * noise1 + 0.61 * noise3) * gap;

        float behind = sstep(38.0, 70.0, len);
        float vv = (r + 0.47 * jagged) / (13.0 + age * 3.4);
        wash = bell(vv * 1.18) * behind * k * fexp(1.55 * age) * 1.3;
        float scallop = 0.25 + 0.57 * noise3 + 0.27 * noise2;
        float sprayScale = 1.6 * noise1 + 0.8 * noise2 + 0.8 * noise3;
        swash = wash * (0.26 + scallop * 0.67) * sprayScale;
        wake = falloff * bell(dd / (14.0 + age * 3.0)) * gap + 0.44 * wash;
      }

      // Hull collar lapping rings & propeller churn
      if (hullDist < 55.0) {
        float baseR = (1.0 - sstep(-5.0, 12.0, along)) * 0.045 + 0.14;
        float ringPhase = hullDist * 0.49 - 3.54 * t + 3.0 * h2;
        float amp = bell((hullDist - 3.0) / 19.0) * uLRings;
        ripple += sin(ringPhase) * amp * 1.3;
        nearSurface = amp * max(0.0, sin(ringPhase)) * baseR;
        float edgeH = hullDist + (h3 - 0.5) * 6.0;
        arm += uLRings * bell(edgeH / (2.7 + 2.2 * speed))
             * (0.31 + speed * 0.79) * (0.47 + h3) * sstep(-66.0, -46.0, along);
        if (along < -48.0) {
          swash += bell((along + 74.0) / 16.0) * bell((lat + 3.0 * (h3 - 0.5)) / 11.5)
                 * uLWake * uWakeGain * speed * (0.67 + h3);
        }
      }

      // Layer 04: Analytical shoreline & wooden piling foam rings
      float shoreFoam = 0.0;
      if (postDist < 51.0 || foamEdge < 44.0) {
        float rad = min(postDist, foamEdge - 0.5);
        float phase = rad * 0.46 - 3.24 * t + 2.4 * h1 + 0.7 * h2;
        float m = sstep(44.0, 0.0, rad);
        ripple += sin(phase) * m * uLRings * 1.72;
        float thickness = (postDist < foamEdge) ? 1.45 : 1.86;
        float front = rad - 1.6 - (1.9 + 1.65 * sin(t * 2.83 + 2.2 * h1 + x * 0.016))
                    * sstep(0.18, 0.7, h2) * 2.0 - (h3 - 0.5) * 3.0;
        if (postDist < 28.0) {
          float edgeP = sin(0.61 * rad - 5.3 * t + 0.5 * h2);
          ripple += 1.55 * m * edgeP * uLRings;
          nearSurface += sstep(0.58, 1.0, edgeP) * m * uLRings * 0.35;
        }
        shoreFoam = uLRings * (bell(front / thickness) * (0.20 + 0.53 * h3) * (0.5 + 0.62 * h2)
                             + m * max(0.0, sin(phase)) * 0.23);
        float lap = mod(rad - 6.0 * t, 12.0) - 6.0;
        shoreFoam += uLRings * bell(lap / 1.22) * m * 0.4 * sstep(0.2, 0.77, h2);
      }

      // Subsurface lakebed refraction (short offset)
      float dx = (1.60 * hl + 1.6 * (h3 - 0.5) + 0.26 * cur0) * uLSurface + ripple;
      float dy = (1.15 * rippleLight * uLSurface + 0.48 * ripple);
      float shoreFade = sstep(0.0, 8.0, shoreDist);
      ivec2 rPx = clampPx(ix + int(floor(dx * shoreFade + 0.5)), iy + int(floor(dy * shoreFade + 0.5)));
      vec3 rBed = (texelFetch(uMask0, rPx, 0).r > 0.65)
                ? (texelFetch(uBed, rPx, 0).rgb * 255.0)
                : bedCol;
      vec3 w = mix(bedCol, rBed, sat(shallow + 0.4));

      // Layer 01: Warped Voronoi shallow-water caustics
      if (shallow > 0.015) {
        float web = caustics(x, y, t);
        float ca = web * sstep(0.19, 0.79, h1 * 0.5 + h2 * 0.5) * shallow * shoreFade;
        w += vec3(69.0, 71.0, 41.0) * crush(ca, 8.0);
      }

      // Layer 03: Pier, bank & mirrored 3D boat reflections (stronger wave stretch)
      vec3 re = w;
      if (pierRef > 0.002) {
        ivec2 kPx = clampPx(ix + int(floor(dx * 1.8 + 0.5)), iy + int(floor(dy * 1.55 + 0.5)));
        if (texelFetch(uMask0, kPx, 0).r > 0.25) {
          re = mix(w, texelFetch(uBg, kPx, 0).rgb * 255.0, pierRef);
        }
      }
      if (shoreDist > 3.0 && shoreDist < 119.0 && x < 405.0) {
        int tx = ix + int(floor(dx * 2.0 + 0.5));
        int ty = int(floor(edgeY - shoreDist * 0.92 + dy * 1.3 + 0.5));
        vec3 above = texelFetch(uBg, clampPx(tx, ty), 0).rgb * 255.0;
        re = mix(re, above, sstep(107.0, 8.0, shoreDist) * 0.17 * (1.0 - pierRef));
      }
      w = mix(w, re, uLMirror);

      if (abs(dp.x) < 116.0 && abs(dp.y) < 158.0) {
        vec2 dpOff = dp - vec2(4.0, 5.0);
        float across = dot(dpOff, side);
        float forward = dot(dpOff, dir);
        float occlude = sstep(1.47, 0.52, sq(across / 25.0) + sq(forward / 69.0));
        w = mix(w, NAVY, occlude * 0.76);
        ivec2 mPx = fboPx(ix + int(floor(dx * 1.86 + 0.5)), iy + int(floor(dy * 1.76 + 0.5)));
        vec4 mp = texelFetch(uMirror, mPx, 0);
        if (mp.a > 0.004) {
          vec3 cm = mp.rgb * 255.0;
          float q = mp.a * uLMirror * (0.62 + 0.14 * rippleLight) * (0.98 - 0.25 * sat((y - uBoatPose.y) * 0.019));
          w = mix(w, cm * vec3(0.95, 0.89, 0.85) + vec3(1.0, 20.0, 19.0), sat(q));
        }
      }

      // Layer 02: Quantized pixel wavelets & sun-band sheen
      float d1 = crush(rippleLight, 6.0);
      w += vec3(4.0, 9.0, 10.0) * (d1 * uLSurface) + vec3(28.0, 54.0, 60.0) * flux;
      float sheen = sstep(0.82, 1.33, rippleLight) * sstep(0.26, 0.65, h1);
      float spec = sstep(0.73, 0.88, h3) * sstep(0.55, 1.1, rippleLight);
      float band = bell((x - y * 0.58 + 13.0 + 55.0 * sin(y * 0.026) - t * 4.0) * 0.009)
                 + 0.8 * bell((x - 478.0 + 56.0 * cos(y * 0.019)) * 0.011);
      w = mix(w, vec3(124.0, 228.0, 214.0), uLSurface * sat(0.21 * sheen + 0.25 * spec));
      w = mix(w, GLOW, uLSurface * crush(sat(band * spec * 0.31), 5.0));

      // Foam & wake color stepping
      float edged = arm + swash + shoreFoam + nearSurface + crest * 0.48;
      if (wake > 0.01 || edged > 0.01) {
        float amt = crush(sat(edged), 12.0);
        w = mix(w, vec3(50.0, 213.0, 218.0), sat(0.53 * wake + 0.50 * wash + 0.47 * edged));
        w = mix(w, vec3(165.0, 245.0, 242.0), sstep(0.065, 0.61, amt) * 0.84);
        w = mix(w, FOAM, sstep(0.34, 0.89, amt) * 0.95);
        if (edged > 1.17) w = mix(w, MILK, sstep(1.17, 2.0, edged));
      }

      outCol = mix(c, mix(plain, w, uLDepth), margin);
    }
  }

  // Sun glints & ballistic spray droplets (premultiplied FBO, living side only)
  if (!isBaseSide && margin > 0.6) {
    vec4 sp = texelFetch(uSpray, fboPx(ix, iy), 0);
    if (sp.a > 0.004) {
      outCol = outCol * (1.0 - sat(sp.a)) + sp.rgb * 255.0;
    }
  }

  // Procedural 3D launch hull composite (drawn over both sides of the wipe)
  vec4 hull = texelFetch(uHull, fboPx(ix, iy), 0);
  if (hull.a > 0.004) {
    outCol = mix(outCol, hull.rgb * 255.0, hull.a);
  }

  fragColor = vec4(clamp(outCol / 255.0, 0.0, 1.0), 1.0);
}
