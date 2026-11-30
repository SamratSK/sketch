// random() and noise(). Both can be seeded, so a program can repeat itself.

/** A small, fast generator (mulberry32) returning numbers from 0 up to 1. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZE = 4096;
const smooth = (t: number) => 0.5 - 0.5 * Math.cos(t * Math.PI);

export class Random {
  private source: () => number;
  private table: number[] = [];
  private octaves = 4;
  private falloff = 0.5;

  constructor(seed = Math.floor(Math.random() * 4294967296)) {
    this.source = generator(seed);
    this.noiseSeed(seed + 1);
  }

  seed(seed: number): void {
    this.source = generator(seed);
  }

  next(): number {
    return this.source();
  }

  gaussian(): number {
    const radius = Math.sqrt(-2 * Math.log(1 - this.next()));
    return radius * Math.cos(2 * Math.PI * this.next());
  }

  noiseSeed(seed: number): void {
    const next = generator(seed);
    this.table = Array.from({ length: SIZE }, next);
  }

  noiseDetail(octaves: number, falloff = this.falloff): void {
    this.octaves = Math.max(1, Math.min(16, octaves));
    this.falloff = falloff;
  }

  /** Smooth random values from 0 to 1: nearby inputs give nearby results. */
  noise(x: number, y = 0, z = 0): number {
    if (!Number.isFinite(x + y + z)) return 0;
    let total = 0;
    let strength = 0.5;
    for (let octave = 0, scale = 1; octave < this.octaves; octave++, scale *= 2) {
      total += strength * this.lattice(Math.abs(x) * scale, Math.abs(y) * scale, Math.abs(z) * scale);
      strength *= this.falloff;
    }
    return Math.max(0, Math.min(1, total));
  }

  /** Blends the random values at the eight grid corners around a point. */
  private lattice(x: number, y: number, z: number): number {
    const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [fx, fy, fz] = [smooth(x - ix), smooth(y - iy), smooth(z - iz)];
    const at = (dx: number, dy: number, dz: number) =>
      this.table[((ix + dx) + (iy + dy) * 57 + (iz + dz) * 2531) % SIZE]!;
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    const face = (dz: number) =>
      mix(mix(at(0, 0, dz), at(1, 0, dz), fx), mix(at(0, 1, dz), at(1, 1, dz), fx), fy);
    return mix(face(0), face(1), fz);
  }
}
