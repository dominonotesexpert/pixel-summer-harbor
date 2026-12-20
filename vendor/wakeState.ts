import * as THREE from "three";

export const MAX_FIELD_SOURCES = 8;

export interface WakeSource {
  x: number;
  z: number;
  /** 0..1 */
  strength: number;
  /** m/s */
  speed: number;
  /** Box orientation is independent of the direction of travel. */
  yaw?: number;
  waves?: readonly THREE.Vector4[];
  /** unit heading */
  dirX: number;
  dirZ: number;
  halfLength: number;
  halfWidth: number;
  /** stable id: needed for the fade in/out across frames (no id: no fade) */
  id?: string;
  /** the raft and the swimmer: always get one of the RESERVED_WAKE_SLOTS */
  reserved?: boolean;
  footprint?: "circle" | "box" | "texture";
}

/** slots kept for the raft and the swimmer, whatever else is on the water */
export const RESERVED_WAKE_SLOTS = 2;
/** an admitted source fades in, an evicted one fades out, over this time (no pop) */
export const WAKE_FADE_S = 0.25;

export interface WakeRank {
  /** the sources that get a slot, best first (reserved first) */
  kept: WakeSource[];
  /** in the field window but over the budget */
  dropped: number;
  /** outside the field window (they would draw nothing) or strength 0 */
  culled: number;
}

const wakeScore = (s: WakeSource, fx: number, fz: number): number =>
  s.strength / (1 + (Math.hypot(s.x - fx, s.z - fz) / 16) ** 2);

/** The budget rule: cull what cannot show in the window,
 * give the first RESERVED_WAKE_SLOTS reserved sources their slots, then fill the rest by
 * score = strength / (1 + (distance to the focus / 16 m)^2). Ties: id, then input order.
 * Deterministic and independent of the input order (for sources with ids). */
export function rankWakeSources(
  sources: readonly WakeSource[],
  focusX: number,
  focusZ: number,
  fieldSize: number,
  max = MAX_FIELD_SOURCES,
): WakeRank {
  const half = fieldSize / 2;
  let culled = 0;
  const cand: { s: WakeSource; score: number; i: number; res: number }[] = [];
  sources.forEach((s, i) => {
    // rings reach ~8 m past the hull, a moving body's trail ~12 m more per m/s (capped)
    const reach = Math.max(s.halfLength, s.halfWidth) + 8 + 12 * Math.min(Math.max(s.speed, 0), 2);
    if (
      s.strength <= 0 ||
      Math.abs(s.x - focusX) > half + reach ||
      Math.abs(s.z - focusZ) > half + reach
    ) {
      culled++;
      return;
    }
    cand.push({ s, score: wakeScore(s, focusX, focusZ), i, res: 1 });
  });
  const byScore = (
    a: { s: WakeSource; score: number; i: number },
    b: { s: WakeSource; score: number; i: number },
  ): number => b.score - a.score || (a.s.id ?? "").localeCompare(b.s.id ?? "") || a.i - b.i;
  const reserved = cand.filter((c) => c.s.reserved).sort(byScore);
  for (const c of reserved.slice(0, RESERVED_WAKE_SLOTS)) c.res = 0;
  cand.sort((a, b) => a.res - b.res || byScore(a, b));
  const kept = cand.slice(0, max).map((c) => c.s);
  return { kept, dropped: cand.length - kept.length, culled };
}

/** samples of the trail owner's path (the raft): newest first, the live position at 0. */
export const MAX_TRAIL = 20;
/** a trail sample older than this is dropped (s) */
export const TRAIL_LIFE_S = 9;

export class WakeState {
  /** centre x, centre z, size (m), on (1/0): the water's uWakeRect */
  readonly rect = new THREE.Vector4(0, 0, 64, 0);
  readonly splash = new THREE.Vector3();
  readonly pose = new THREE.Vector4();
  private readonly limit: number;
  constructor(footprint: THREE.Texture, sizeM = 64, maxSources = MAX_FIELD_SOURCES) {
    if (!Number.isInteger(maxSources) || maxSources < 1 || maxSources > MAX_FIELD_SOURCES)
      throw Error("Expected 1 to 8 wake sources");
    this.limit = maxSources;
    this.rect.z = sizeM;
    const src: THREE.Vector4[] = [];
    const dir: THREE.Vector4[] = [];
    for (let i = 0; i < MAX_TRAIL; i++) this.trailU.push(new THREE.Vector4());
    for (let i = 0; i < MAX_FIELD_SOURCES; i++) {
      src.push(new THREE.Vector4());
      dir.push(new THREE.Vector4(1, 0, 1, 1));
    }
    this.inputs = {
      footprint: { value: footprint },
      packets: { value: Array.from({ length: 2 * MAX_FIELD_SOURCES }, () => new THREE.Vector4()) },
      shape: { value: Array.from({ length: MAX_FIELD_SOURCES }, () => new THREE.Vector3()) },
      splash: { value: this.splash },
      hullPose: { value: this.pose },
      uRect: { value: new THREE.Vector3(0, 0, sizeM) },
      uTime: { value: 0 },
      uCount: { value: 0 },
      uSrc: { value: src },
      uSrcDir: { value: dir },
      uTrail: { value: this.trailU },
      uBounds: { value: new THREE.Vector4() },
      uTrailN: { value: 0 },
      uTrailHull: { value: new THREE.Vector4(3, 3, 0, 0) },
    };
  }
  readonly inputs;
  private readonly weights = new Map<string, number>();
  // the trail owner's path (the first reserved source with an id: the raft). Stored
  // samples are [x, z, clock at the time, speed]; the live position is prepended on upload.
  private readonly trailU: THREE.Vector4[] = [];
  private trail: { x: number; z: number; t: number; speed: number }[] = [];
  private trailId: string | null = null;
  private clock = 0;
  /** samples uploaded by the last setSources() (debug, tests, telemetry) */
  trailCount = 0;

  /** Forget the path (a teleport): the wake starts again from the hull. */
  advect(x: number, z: number) {
    for (const p of this.trail) {
      p.x += x;
      p.z += z;
    }
  }
  clearTrail(): void {
    this.trail = [];
  }

  private stepTrail(slots: { s: WakeSource; w: number }[], dt: number): void {
    this.clock += dt;
    const now = this.clock;
    const slot = slots.findIndex((e) => e.s.reserved && e.s.id);
    const hull = this.inputs.uTrailHull.value;
    const nU = this.inputs.uTrailN;
    const own = slot >= 0 ? slots[slot] : undefined;
    if (!own) {
      this.trail = [];
      this.trailId = null;
      nU.value = 0;
      this.trailCount = 0;
      return;
    }
    const s = own.s;
    if (this.trailId !== s.id) {
      this.trail = [];
      this.trailId = s.id as string;
    }
    const last = this.trail[0];
    const moved = last ? Math.hypot(s.x - last.x, s.z - last.z) : Number.POSITIVE_INFINITY;
    // a jump (teleport, bookmark): no streak across the lake
    if (last && moved > 12 + Math.abs(s.speed) * 0.5) this.trail = [];
    const spacing = Math.max(1, Math.min(Math.abs(s.speed) * TRAIL_LIFE_S, 54) / (MAX_TRAIL - 3));
    if (this.trail.length === 0 || moved >= spacing)
      this.trail.unshift({ x: s.x, z: s.z, t: now, speed: Math.abs(s.speed) });
    while (
      this.trail.length > MAX_TRAIL - 1 ||
      (this.trail.length > 0 && now - (this.trail.at(-1)?.t ?? now) > TRAIL_LIFE_S)
    )
      this.trail.pop();
    // upload: the live hull first, then the stored samples
    this.trailU[0]?.set(s.x, s.z, 0, Math.abs(s.speed));
    let minX = s.x,
      maxX = s.x,
      minZ = s.z,
      maxZ = s.z,
      fastest = Math.abs(s.speed),
      oldest = 0;
    let n = 1;
    for (const p of this.trail) {
      // (skip a stored sample the hull is still sitting on: a zero-length first segment)
      if (n === 1 && Math.hypot(p.x - s.x, p.z - s.z) < 0.05) continue;
      this.trailU[n]?.set(p.x, p.z, now - p.t, p.speed);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      fastest = Math.max(fastest, p.speed);
      oldest = now - p.t;
      n++;
    }
    // Conservative envelope for the entire polyline, including turns.
    // Allow four Gaussian widths beyond both the bow packet and stern wash.
    const bow = 0.9 * s.halfWidth + 0.33 * (Math.max(0.4, fastest) * oldest + s.halfLength);
    const sigma = 0.55 + 0.1 * (oldest + s.halfLength / 0.4);
    const wash = 0.8 * s.halfWidth + 0.22 * oldest;
    const pad = Math.max(bow + 4 * sigma, 4 * wash);
    this.inputs.uBounds.value.set(minX - pad, minZ - pad, maxX + pad, maxZ + pad);
    nU.value = n;
    this.trailCount = n;
    hull.set(s.halfLength, s.halfWidth, s.strength * own.w, slot);
  }
  /** what the last setSources() put in the slots (debug, tests, telemetry) */
  drawn: { id: string | undefined; strength: number }[] = [];
  lastRank: WakeRank = { kept: [], dropped: 0, culled: 0 };

  /** Rank the sources (rankWakeSources) and upload them. `dt` (s) drives the fades; the
   * default Infinity applies the ranking at once. The focus defaults to the field centre of
   * the last render(). Slot order: kept sources already drawn (and reserved ones), then
   * evicted ones still fading out, then newcomers, which fade in once a slot is free. */
  setSources(
    sources: readonly WakeSource[],
    dt = Number.POSITIVE_INFINITY,
    focusX = this.rect.x,
    focusZ = this.rect.y,
  ): void {
    const rank = rankWakeSources(sources, focusX, focusZ, this.rect.z, this.limit);
    this.lastRank = rank;
    const step = Number.isFinite(dt) ? Math.max(0, dt) / WAKE_FADE_S : Number.POSITIVE_INFINITY;
    const keptIds = new Set<string>();
    for (const s of rank.kept) if (s.id) keptIds.add(s.id);
    const byId = new Map<string, WakeSource>();
    for (const s of sources) if (s.id) byId.set(s.id, s);
    const slots: { s: WakeSource; w: number }[] = [];
    const fresh: WakeSource[] = [];
    for (const s of rank.kept) {
      if (!s.id) {
        slots.push({ s, w: 1 });
        continue;
      }
      const w0 = this.weights.get(s.id);
      if (w0 === undefined && !s.reserved && Number.isFinite(step)) {
        fresh.push(s);
        continue;
      }
      const w = Math.min(1, (w0 ?? 0) + step);
      this.weights.set(s.id, w);
      slots.push({ s, w });
    }
    for (const [id, w0] of this.weights) {
      if (keptIds.has(id)) continue;
      const s = byId.get(id);
      const w = w0 - step;
      if (!s || w <= 0 || slots.length >= this.limit) {
        this.weights.delete(id);
        continue;
      }
      this.weights.set(id, w);
      slots.push({ s, w });
    }
    for (const s of fresh) {
      if (slots.length >= this.limit) break;
      const w = Math.min(1, step);
      this.weights.set(s.id as string, w);
      slots.push({ s, w });
    }
    this.inputs.uCount.value = slots.length;
    const src = this.inputs.uSrc.value;
    const dir = this.inputs.uSrcDir.value;
    for (let i = 0; i < MAX_FIELD_SOURCES; i++) {
      const e = slots[i];
      if (!e) {
        src[i]?.set(0, 0, 0, 0);
        continue;
      }
      for (let j = 0; j < 2; j++) {
        const out = this.inputs.packets.value[2 * i + j],
          wave = e.s.waves?.[j];
        if (wave) out?.copy(wave);
        else out?.set(0, 0, 0, 0);
      }
      const shape = this.inputs.shape.value;
      const { yaw, footprint } = e.s;
      shape[i]?.set(
        footprint === "texture" ? 1 : footprint === "circle" ? -1 : 0,
        yaw === undefined ? e.s.dirX : Math.sin(yaw),
        yaw === undefined ? e.s.dirZ : Math.cos(yaw),
      );
      src[i]?.set(e.s.x, e.s.z, e.s.strength * e.w, e.s.speed);
      dir[i]?.set(e.s.dirX, e.s.dirZ, e.s.halfLength, e.s.halfWidth);
    }
    this.drawn = slots.map((e) => ({ id: e.s.id, strength: e.s.strength * e.w }));
    this.stepTrail(slots, Number.isFinite(dt) ? Math.max(0, dt) : 0);
  }

  setFootprint(texture: THREE.Texture) {
    const u = this.inputs.footprint;
    if (u) u.value = texture;
  }
  dispose() {
    this.weights.clear();
    this.clearTrail();
  }
}

