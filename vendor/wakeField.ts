// Shared top-down wake field for moving objects.
//
// A small top-down render target (default 64 m x 64 m at 256 px, 0.25 m per texel) that
// follows a focus point (the raft, later the player). Each frame one full-target pass
// evaluates every source (hull rings, Kelvin arms, a trail) and writes
//   RG = surface slope, B = wake intensity (day: a faint lift; night: the sea-glow mask).
// The water reads it with ONE fetch per pixel, so the per-pixel cost no longer grows with
// the number of sources.
//
// the raft's wake is laid along the PATH it sailed (MAX_TRAIL samples of the first
// reserved source, uploaded as uTrail): a stern wash and two bow arms that age, widen and dissolve
// where they were left, so the wake bends with a turn and never swings behind the heading or stops
// on the window's edge. Still one pass, still one fetch in the water; the source budget is unchanged.
//
// Budget: MAX_FIELD_SOURCES = 8 per field, the
// first 2 for reserved sources (the raft, the swimmer). Past 8, rankWakeSources() culls what
// is outside the window and keeps the best by strength / distance; an evicted source fades
// out over WAKE_FADE_S before a newcomer fades in, so nothing pops. More than 8 visible at
// once: add a second field (another focus), never a bigger loop.

import * as THREE from "three";

import { MAX_FIELD_SOURCES, MAX_TRAIL, WakeState } from "../core/wakeState.js";

export * from "../core/wakeState.js";

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const fragment = /* glsl */ `
#define N_SRC ${MAX_FIELD_SOURCES}
#define N_TRAIL ${MAX_TRAIL}
uniform vec3 uRect;           // centre x, centre z, size (m)
uniform float uTime;
uniform sampler2D footprint;
uniform vec4 packets[2*N_SRC];
uniform vec3 shape[N_SRC]; // kind, longitudinal axis (independent of velocity)
uniform vec3 splash;
uniform vec4 hullPose; // cos, sin, turn rate, map width
uniform int uCount;
uniform vec4 uSrc[N_SRC];     // x, z, strength 0..1, speed m/s
uniform vec4 uSrcDir[N_SRC];  // dir.x, dir.z, half length, half width
uniform vec4 uTrail[N_TRAIL]; // x, z, age (s), speed (m/s): the trail owner's path, newest first
uniform vec4 uBounds;
uniform int uTrailN;          // samples in use (0: no trail)
uniform vec4 uTrailHull;      // half length, half width, strength, owner slot
varying vec2 vUv;

// WATER-02: the wake of the trail owner, laid along the PATH it sailed (not a rigid tail behind its
// heading): the stern wash (a foam lane that widens and dissolves with age) and the two bow arms
// (a short wave packet moving out at a fixed share of the speed: a V of ~19 degrees that bends with
// the turns). Everything fades with the age of the water it was laid on, so it never ends on an edge.
vec3 trailWake(vec2 xz) {
  if (uTrailN < 2 || any(lessThan(xz,uBounds.xy)) || any(greaterThan(xz,uBounds.zw))) return vec3(0.0);
  float best = 1e9;
  vec2 bd = vec2(0.0);
  float bAge = 0.0;
  float bSpd = 0.0;
  float bI = 0.0;
  for (int i = 0; i < N_TRAIL - 1; i++) {
    if (i >= uTrailN - 1) break;
    vec4 a = uTrail[i];
    vec4 b = uTrail[i + 1];
    vec2 ab = b.xy - a.xy;
    float h = clamp(dot(xz - a.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    vec2 d = xz - (a.xy + ab * h);
    float dd = dot(d, d);
    if (dd < best) {
      best = dd;
      bd = d;
      bAge = mix(a.z, b.z, h);
      bSpd = mix(a.w, b.w, h);
      bI = float(i) + h;
    }
  }
  float hl = uTrailHull.x;
  float hw = uTrailHull.y;
  float L = sqrt(best);
  vec2 nl = bd / max(L, 1e-3);
  float v = clamp(bSpd, 0.4, 12.0);
  float spK = smoothstep(0.25, 3.0, bSpd);
  float tStern = bAge - hl / v;   // time since the stern left this water
  float tBow = bAge + hl / v;     // time since the bow reached it
  // nothing ahead of the bow (the head of the path is the hull's centre)
  vec4 s0 = uSrc[int(uTrailHull.w)];
  vec2 dir0 = uSrcDir[int(uTrailHull.w)].xy;
  float ahead = dot(xz - s0.xy, dir0) - hl;
  float mask = mix(1.0, 1.0 - smoothstep(-1.0, 0.6, ahead), 1.0 - smoothstep(1.0, 2.5, bI));
  // the old end of the path: fade out, never a cut
  float tailK = 1.0 - smoothstep(float(uTrailN) - 3.0, float(uTrailN) - 1.2, bI);
  vec3 acc = vec3(0.0);
  // --- stern wash
  float tf = min(2.6, 12.0 / v);
  float w = hw * 0.8 + 0.22 * max(tStern, 0.0);
  float wash = exp(-L * L / (w * w * 0.55)) + 0.45 * exp(-(L - w) * (L - w) / 0.2);
  float washK = smoothstep(0.0, 0.3, tStern) * exp(-max(tStern, 0.0) / tf) * spK;
  acc.z += wash * washK * 0.52;
  // the wash is churned: a little slope so it breaks the reflection (the surface adds the foam)
  acc.xy += nl * sin(L * 4.0 - bAge * 3.0) * wash * washK * 0.05;
  // --- bow arms
  float ta = min(3.0, 18.0 / v);
  float c = 0.33 * v;
  float x = L - (hw * 0.9 + c * tBow);
  float sig = 0.55 + 0.1 * tBow;
  float env = exp(-x * x / (sig * sig)) * exp(-tBow / ta) * smoothstep(0.0, 0.5, tBow) * spK;
  acc.xy += nl * (-sin(x * 3.6)) * env * 0.3;
  // Keep broad bow arms in the normal only. Bubbles decay close behind the stern.
  acc.z *= (1. - smoothstep(.12, .9, tStern)) * smoothstep(.04, .45, s0.w);
  return acc * mask * tailK * uTrailHull.z;
}

void main() {
  vec2 xz = uRect.xy + (vUv - 0.5) * uRect.z;
  float t = uTime;
  float collar = 0.;
  vec3 acc = vec3(0.0);
  if (splash.z > 0.) {
    vec2 d = xz - splash.xy;
    float r = length(d) - .22 - 1.55 * (1. - splash.z);
    float crest = exp(-32. * r*r) * splash.z;
    acc = vec3(normalize(d + 1e-4) * crest * .28, crest * 1.4);
  }
  for (int i = 0; i < N_SRC; i++) {
    if (i >= uCount) break;
    vec4 s = uSrc[i];
    if (s.z <= 0.0) continue;
    vec4 sd = uSrcDir[i];
    vec2 dir = sd.xy;
    vec2 perp = vec2(-dir.y, dir.x);
    vec2 d = xz - s.xy;
    float along = dot(d, dir);
    float lat = dot(d, perp);
    // rounded hull footprint (corner radius 1.2 m): rings and foam never look boxy
    vec2 q = abs(vec2(along, lat)) - (sd.zw - 1.2);
    float r = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 1.2;
    float spd = s.w;
    bool raft = shape[i].x > 0.5;
    // Human-scale contacts need a small radius and tighter rings than a hull.
    bool legs = shape[i].x < -.5 && sd.w < .25;
 if(shape[i].x<-.5)r=length(d)-sd.w;
 else if(!raft){
 vec2 axis=shape[i].yz;
 vec2 box=abs(vec2(dot(d,axis),dot(d,vec2(-axis.y,axis.x))))-sd.zw;
 r=length(max(box,0.))+min(max(box.x,box.y),0.);
 }
    if (legs) {
      r = length(d) - sd.w;
      if (r > 4.) continue;
    }
    vec2 relative = dir * spd;
    if (raft) {
      vec2 local = mat2(hullPose.x,hullPose.y,-hullPose.y,hullPose.x)*d;
      r = texture2D(footprint, .5 + local/hullPose.w).r * 10. - 1.;
      if (r > 8.9) continue;
      relative += hullPose.z * vec2(d.y,-d.x);
    }
    float still = 1.0 - smoothstep(0.4, 2.5, spd);
    // soft lapping rings round a hull at rest (they give way to the wake once it moves)
    float ringEnv = exp(-max(r, 0.0) * 0.6) * step(0.0, r);
    float ring = sin(r * 3.4 - t * 2.2) * ringEnv;
    if (shape[i].x == 0.) {
      ring = 0.;
      for(int j=0;j<2;j++){
        vec4 wave=packets[2*i+j];
        if(wave.w<=0.) continue;
        vec2 delta=xz-wave.xy;
        float age=wave.z;
        float offset=length(delta)-min(sd.z,sd.w)-age*1.55;
        float u=offset/(.34+.16*age);
        float amp=.19*wave.w*smoothstep(0.,.13,age)*(1.-smoothstep(.15,mix(.85,1.6,wave.w),age));
        acc.xy+=normalize(delta+1e-4)*sin(u*3.)*exp(-u*u)*amp*s.z;
      }
    }
    if (legs) {
      ring = sin(r * 8. - t * 5.) * ringEnv * exp(-max(0.,r)) * 2.5;
      acc.z += max(0.,ring) * s.z * .52;
    }
    acc.xy += normalize(d + 1e-4) * ring * (0.02 + 0.035 * still) * s.z;
    // the contact line: a thin collar of foam, heavier at the bow of a moving hull
    float bow = 0.5 + 0.5 * clamp(along / max(sd.z, 0.5), -1.0, 1.0);
    if (raft) {
      float leading = dot(relative, normalize(d + 1e-4));
      float sweep = length(relative - dir*spd);
      bow = smoothstep(-.25,1.8,leading);
      acc.xy += normalize(d + 1e-4)*ring*.09*min(sweep,1.);
      spd = length(relative);
      float exposed=mix(smoothstep(-.15,.6,dot(normalize(d+1e-4),vec2(.6,.8))),bow,smoothstep(.1,.7,spd));
      acc.z+=exposed*(1.-smoothstep(.04,.3,abs(r)))*(.56+.09*sin(t*1.96))*s.z;
    }
    float bubbles = (1. - smoothstep(.015, .19, abs(r))) * (0.46 + 0.23 * smoothstep(0.3, 3.0, spd) * bow) * s.z;
    acc.z += bubbles;
    if(shape[i].x == 0.) collar += bubbles;
    // a body with no path trail (a rock in the current): a short V and a foam streak downstream
    bool trailOwner = uTrailN >= 2 && i == int(uTrailHull.w);
    float behind = -along - sd.z;
    if (!raft && !trailOwner && spd > 0.05 && behind > 0.0) {
      float fadeIn = smoothstep(0.0, 1.5, behind);
      float len = legs ? 1.1 : 3.0 + 5.0 * min(spd, 2.0);
      float arm = abs(lat) - sd.w * 0.6 - behind * 0.34;
      float armW = exp(-arm * arm / (0.2 + behind * 0.05)) * exp(-behind / len);
      acc.xy += perp * sign(lat) * armW * fadeIn * sin(behind * 2.6 - t * 4.0) * 0.07 * min(spd, 2.0) * smoothstep(.15,.75,spd) * s.z;
      float streak = exp(-lat * lat / (sd.w * sd.w * 0.35 + behind * 0.25)) * exp(-behind / (len * 0.7)) * fadeIn;
      acc.z += (1. - smoothstep(.2, 1.5, behind)) * streak * .46 * min(spd, 1.5) * s.z;
    }
  }
  acc += trailWake(xz);
  // fade to zero at the field border (no seam where the water stops reading it)
  vec2 e = min(vUv, 1.0 - vUv);
  acc *= smoothstep(0.0, 0.1, min(e.x, e.y));
  gl_FragColor = vec4(acc, collar*smoothstep(0.,.1,min(e.x,e.y)));
}
`;

export class WakeField extends WakeState {
  readonly target: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;

  constructor(footprint: THREE.Texture, sizeM = 64, res = 256, maxSources = MAX_FIELD_SOURCES) {
    super(footprint, sizeM, maxSources);
    this.target = new THREE.WebGLRenderTarget(res, res, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.target.texture.name = "wake-field";
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      depthTest: false,
      depthWrite: false,
      uniforms: this.inputs,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Re-centre on `focusX/Z` (snapped to whole texels, so the pattern never swims) and render. */
  render(renderer: THREE.WebGLRenderer, focusX: number, focusZ: number, time: number): void {
    const texel = this.rect.z / this.target.width;
    this.rect.x = Math.round(focusX / texel) * texel;
    this.rect.y = Math.round(focusZ / texel) * texel;
    this.rect.w = 1;
    (this.mat.uniforms.uRect as { value: THREE.Vector3 }).value.set(
      this.rect.x,
      this.rect.y,
      this.rect.z,
    );
    (this.mat.uniforms.uTime as { value: number }).value = time;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.cam);
    renderer.setRenderTarget(prev);
  }

  override dispose(): void {
    super.dispose();
    for (const o of this.scene.children) if (o instanceof THREE.Mesh) o.geometry.dispose();
    this.target.dispose();
    this.mat.dispose();
  }
}

