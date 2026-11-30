// Colours are signed 32-bit ARGB numbers. These functions build and take them apart.

const byte = (v: number) => (Number.isNaN(v) ? 0 : Math.max(0, Math.min(255, Math.trunc(v))));

/** Packs channels from 0 to 255. */
export function packColor(r: number, g: number, b: number, a = 255): number {
  return (byte(a) << 24) | (byte(r) << 16) | (byte(g) << 8) | byte(b);
}

export const alphaOf = (c: number) => (c >>> 24) & 255;
export const redOf = (c: number) => (c >>> 16) & 255;
export const greenOf = (c: number) => (c >>> 8) & 255;
export const blueOf = (c: number) => c & 255;

export function cssColor(c: number): string {
  return `rgba(${redOf(c)},${greenOf(c)},${blueOf(c)},${alphaOf(c) / 255})`;
}

/** Hue, saturation and brightness (each 0 to 1) to red, green and blue (0 to 255). */
export function hsbToRgb(h: number, s: number, v: number): [number, number, number] {
  const sector = (((h % 1) + 1) % 1) * 6;
  const part = (n: number) => {
    const k = (n + sector) % 6;
    return v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return [Math.round(part(5)), Math.round(part(3)), Math.round(part(1))];
}

/** Red, green and blue (0 to 255) to hue, saturation and brightness (each 0 to 1). */
export function rgbToHsb(r: number, g: number, b: number): [number, number, number] {
  const high = Math.max(r, g, b);
  const spread = high - Math.min(r, g, b);
  let hue = 0;
  if (spread > 0) {
    if (high === r) hue = (g - b) / spread;
    else if (high === g) hue = 2 + (b - r) / spread;
    else hue = 4 + (r - g) / spread;
    hue /= 6;
    if (hue < 0) hue += 1;
  }
  return [hue, high === 0 ? 0 : spread / high, high / 255];
}

export function lerpColor(a: number, b: number, t: number): number {
  const amount = Math.max(0, Math.min(1, t));
  const mix = (x: number, y: number) => x + (y - x) * amount;
  return packColor(
    mix(redOf(a), redOf(b)), mix(greenOf(a), greenOf(b)), mix(blueOf(a), blueOf(b)), mix(alphaOf(a), alphaOf(b)),
  );
}
