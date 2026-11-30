// Images as plain arrays of ARGB pixels, and the work done on them.
import { alphaOf, blueOf, greenOf, packColor, redOf } from "./color.ts";

export type PImage = {
  width: number;
  height: number;
  pixels: number[];
  version: number; // grows when the pixels change, so a surface knows to redraw its copy
};

/** An error in an image operation, such as a size that is too large. */
export class ImageError extends Error {}

const MAX_PIXELS = 4096 * 4096;

export const FILTERS = { THRESHOLD: 16, GRAY: 12, OPAQUE: 14, INVERT: 13, POSTERIZE: 15, BLUR: 11, ERODE: 17, DILATE: 18 };
export const BLENDS = {
  BLEND: 200, ADD: 201, SUBTRACT: 202, LIGHTEST: 203, DARKEST: 204, DIFFERENCE: 205, EXCLUSION: 206, MULTIPLY: 207,
  SCREEN: 208, OVERLAY: 209, HARD_LIGHT: 210, SOFT_LIGHT: 211, DODGE: 212, BURN: 213, REPLACE: 214,
};

export function newImage(width: number, height: number, fill = 0): PImage {
  if (width < 1 || height < 1 || width * height > MAX_PIXELS) {
    throw new ImageError(`an image cannot be ${width} by ${height}`);
  }
  return { width, height, pixels: new Array<number>(width * height).fill(fill), version: 0 };
}

const inside = (img: PImage, x: number, y: number) => x >= 0 && y >= 0 && x < img.width && y < img.height;

/** Outside the image the colour is transparent black. */
export const getPixel = (img: PImage, x: number, y: number) => (inside(img, x, y) ? img.pixels[y * img.width + x]! : 0);

export function setPixel(img: PImage, x: number, y: number, color: number): void {
  if (!inside(img, x, y)) return;
  img.pixels[y * img.width + x] = color;
  img.version++;
}

export function region(img: PImage, x: number, y: number, w: number, h: number): PImage {
  const out = newImage(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.pixels[j * w + i] = getPixel(img, x + i, y + j);
  return out;
}

export const copyImage = (img: PImage): PImage => ({ ...img, pixels: img.pixels.slice(), version: 0 });

export function resizeImage(img: PImage, width: number, height: number): void {
  // As in Processing, 0 for one side keeps the proportions.
  if (width === 0) width = Math.max(1, Math.round((img.width * height) / img.height));
  if (height === 0) height = Math.max(1, Math.round((img.height * width) / img.width));
  const out = newImage(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out.pixels[y * width + x] = getPixel(img, Math.floor((x * img.width) / width), Math.floor((y * img.height) / height));
    }
  }
  img.width = width;
  img.height = height;
  img.pixels = out.pixels;
  img.version++;
}

type Box = [number, number, number, number]; // x, y, width, height

/** Copies a box of one image onto a box of another, scaling it, mixing as `mode` says. */
export function blit(from: PImage, source: Box, to: PImage, dest: Box, mode: number): void {
  const [sx, sy, sw, sh] = source;
  const [dx, dy, dw, dh] = dest;
  if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
  const read = from === to ? copyImage(from) : from;
  for (let y = Math.max(0, dy); y < Math.min(to.height, dy + dh); y++) {
    for (let x = Math.max(0, dx); x < Math.min(to.width, dx + dw); x++) {
      const color = getPixel(read, sx + Math.floor(((x - dx) * sw) / dw), sy + Math.floor(((y - dy) * sh) / dh));
      const at = y * to.width + x;
      to.pixels[at] = mode === BLENDS.REPLACE ? color : blendColor(to.pixels[at]!, color, mode);
    }
  }
  to.version++;
}

/** Mixes colour `top` onto colour `base`. */
export function blendColor(base: number, top: number, mode: number): number {
  if (mode === BLENDS.REPLACE) return top;
  const amount = alphaOf(top) / 255;
  const mix = (a: number, b: number): number => {
    const target = (() => {
      switch (mode) {
        case BLENDS.ADD: return Math.min(255, a + b);
        case BLENDS.SUBTRACT: return Math.max(0, a - b);
        case BLENDS.LIGHTEST: return Math.max(a, b);
        case BLENDS.DARKEST: return Math.min(a, b);
        case BLENDS.DIFFERENCE: return Math.abs(a - b);
        case BLENDS.EXCLUSION: return a + b - (2 * a * b) / 255;
        case BLENDS.MULTIPLY: return (a * b) / 255;
        case BLENDS.SCREEN: return 255 - ((255 - a) * (255 - b)) / 255;
        case BLENDS.OVERLAY: return a < 128 ? (2 * a * b) / 255 : 255 - (2 * (255 - a) * (255 - b)) / 255;
        case BLENDS.HARD_LIGHT: return b < 128 ? (2 * a * b) / 255 : 255 - (2 * (255 - a) * (255 - b)) / 255;
        case BLENDS.SOFT_LIGHT: return ((255 - 2 * b) * a * a) / 65025 + (2 * b * a) / 255;
        case BLENDS.DODGE: return b >= 255 ? 255 : Math.min(255, (a * 255) / (255 - b));
        case BLENDS.BURN: return b <= 0 ? 0 : Math.max(0, 255 - ((255 - a) * 255) / b);
        default: return b;
      }
    })();
    return a + (target - a) * amount;
  };
  return packColor(
    mix(redOf(base), redOf(top)), mix(greenOf(base), greenOf(top)), mix(blueOf(base), blueOf(top)),
    Math.min(255, alphaOf(base) + alphaOf(top)),
  );
}

/** Uses the blue of each mask pixel (or a number) as the transparency. */
export function mask(img: PImage, by: number[]): void {
  if (by.length !== img.pixels.length) throw new ImageError("the mask must have the same number of pixels as the image");
  img.pixels = img.pixels.map((c, i) => (c & 0x00ffffff) | ((by[i]! & 255) << 24));
  img.version++;
}

export function tinted(img: PImage, tint: number): PImage {
  const scale = (a: number, b: number) => (a * b) / 255;
  const pixels = img.pixels.map((c) =>
    packColor(scale(redOf(c), redOf(tint)), scale(greenOf(c), greenOf(tint)), scale(blueOf(c), blueOf(tint)), scale(alphaOf(c), alphaOf(tint))),
  );
  return { width: img.width, height: img.height, pixels, version: 0 };
}

const gray = (c: number) => (redOf(c) * 77 + greenOf(c) * 151 + blueOf(c) * 28) >> 8;
const eachChannel = (c: number, f: (v: number) => number) => packColor(f(redOf(c)), f(greenOf(c)), f(blueOf(c)), alphaOf(c));

/** Replaces each pixel by a combination of itself and its neighbours within `reach`. */
function neighbours(img: PImage, reach: number, combine: (colors: number[], own: number) => number): number[] {
  return img.pixels.map((own, at) => {
    const [x, y] = [at % img.width, Math.floor(at / img.width)];
    const found: number[] = [];
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) if (inside(img, x + dx, y + dy)) found.push(img.pixels[(y + dy) * img.width + x + dx]!);
    }
    return combine(found, own);
  });
}

export function applyFilter(img: PImage, kind: number, amount?: number): void {
  const map = (f: (c: number) => number) => img.pixels.map(f);
  switch (kind) {
    case FILTERS.INVERT: img.pixels = map((c) => eachChannel(c, (v) => 255 - v)); break;
    case FILTERS.GRAY: img.pixels = map((c) => packColor(gray(c), gray(c), gray(c), alphaOf(c))); break;
    case FILTERS.OPAQUE: img.pixels = map((c) => c | (0xff000000 | 0)); break;
    case FILTERS.THRESHOLD: {
      const limit = (amount ?? 0.5) * 255;
      img.pixels = map((c) => {
        const v = Math.max(redOf(c), greenOf(c), blueOf(c)) >= limit ? 255 : 0;
        return packColor(v, v, v, alphaOf(c));
      });
      break;
    }
    case FILTERS.POSTERIZE: {
      const levels = Math.max(2, Math.min(255, Math.trunc(amount ?? 4)));
      img.pixels = map((c) => eachChannel(c, (v) => (Math.floor((v * levels) / 256) * 255) / (levels - 1)));
      break;
    }
    case FILTERS.BLUR: {
      const reach = Math.max(1, Math.min(8, Math.round(amount ?? 1)));
      img.pixels = neighbours(img, reach, (colors) => {
        const average = (part: (c: number) => number) => colors.reduce((sum, c) => sum + part(c), 0) / colors.length;
        return packColor(average(redOf), average(greenOf), average(blueOf), average(alphaOf));
      });
      break;
    }
    case FILTERS.ERODE:
    case FILTERS.DILATE: {
      // Erode grows the dark areas, dilate the light ones.
      const darker = kind === FILTERS.ERODE;
      img.pixels = neighbours(img, 1, (colors, own) =>
        colors.reduce((best, c) => ((darker ? gray(c) < gray(best) : gray(c) > gray(best)) ? c : best), own),
      );
      break;
    }
    default: throw new ImageError("unknown filter");
  }
  img.version++;
}
