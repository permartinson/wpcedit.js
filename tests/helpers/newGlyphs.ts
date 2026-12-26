/** Glyphs to add to the fonts of a ROM, for the tests. */
import { DmdImage } from "../../src/WPCEdit.js";
import type { Font, NewGlyph } from "../../src/WPCEdit.js";

/** A glyph with a diagonal line, that no font has. */
export function makeGlyph(width: number, height: number): DmdImage {
  const pixels = Array.from({ length: width * height }, (_, i) =>
    (i % width) % height === Math.floor(i / width) || i < width ? 1 : 0,
  );
  return DmdImage.fromPixels(width, height, pixels);
}

/** Glyphs of the font's height for the first numbers from 128 that the font doesn't have. */
export function newGlyphs(font: Font, count: number): NewGlyph[] {
  const height = font.glyph(font.indices[0])?.height ?? 8;
  return Array.from({ length: 128 }, (_, i) => 128 + i)
    .filter((index) => !font.indices.includes(index))
    .slice(0, count)
    .map((index, i) => ({ index, image: makeGlyph(5 + i, height) }));
}

/** True if the font has the capital letters, each with one plane. */
export const isTextFont = (font: Font) =>
  Array.from({ length: 26 }, (_, i) => font.glyph(65 + i)).every(
    (glyph) => glyph?.planes.length === 1,
  );
