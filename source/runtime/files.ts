// The files a sketch can see. There is no disk: images and text are given to the
// program before it starts, and what it saves is handed back to the surroundings.
import type { PImage } from "./image.ts";

export type SavedFile = { name: string; content: string | number[] | PImage };

export type Files = {
  images: Map<string, PImage>;
  data: Map<string, string | number[]>; // text, or the bytes of a file
  saved: SavedFile[];
  onSave(file: SavedFile): void;
};

export const MAX_SAVED = 200;

export const newFiles = (): Files => ({ images: new Map(), data: new Map(), saved: [], onSave: () => {} });

export type Writer = { name: string; text: string; closed: boolean };
export type Reader = { lines: string[]; next: number };

export function asText(content: string | number[]): string {
  return typeof content === "string" ? content : new TextDecoder().decode(new Uint8Array(content.map((b) => b & 255)));
}

export function asBytes(content: string | number[]): number[] {
  const bytes = typeof content === "string" ? [...new TextEncoder().encode(content)] : content;
  return bytes.map((b) => (b << 24) >> 24); // a byte runs from -128 to 127
}

export function lines(text: string): string[] {
  const all = text.split(/\r\n|\r|\n/);
  if (all[all.length - 1] === "") all.pop();
  return all;
}
