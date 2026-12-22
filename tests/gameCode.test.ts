/**
 * Compares the full frame images with what the game's own drawing code
 * shows, run on the processor of WPC-EMU: a sample of the images as they are
 * in the ROM, and some after a change. Skipped when the ROM files are missing.
 */
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { drawWithGameCode, drawWithLibrary, noise } from "./helpers/gameCode.js";
import { graphicRoms, loadRom, romDir } from "./helpers/roms.js";

const IMAGES_PER_ENCODING = 6;
const CHANGED_IMAGES = 6;

/** Some images in each encoding that the game can draw, spread over the ROM. */
function sample(rom: Rom): number[] {
  const { frames, drawingCode } = rom.context;
  const kinds = new Map<string, number[]>();
  frames.forEach(({ storage }, index) => {
    const { encoding } = rom.context.decodeFullFrame(index)!;
    if (!drawingCode!.undrawable.includes(encoding)) {
      const kind = `${encoding} ${storage.hasTypeByte}`;
      kinds.set(kind, [...(kinds.get(kind) ?? []), index]);
    }
  });
  return [...kinds.values()].flatMap((indices) => spread(indices, IMAGES_PER_ENCODING));
}

function spread(indices: readonly number[], count: number): number[] {
  const step = Math.max(1, Math.floor(indices.length / count));
  return indices.filter((_, i) => i % step === 0).slice(0, count);
}

/** Flips 8 pixels of the image and writes it, where it is or in free space. */
function change(rom: Rom, index: number): boolean {
  const image = rom.fullFrames.get(index)!;
  const at = image.mask?.indexOf(0) ?? 0;
  if (at < 0 || image.xorFlags?.some((flag) => flag !== 0)) {
    return false;
  }
  const plane = image.planes[0].slice();
  plane[at] ^= 0xff;
  const { width, height, mask, encoding, address } = image;
  const changed = new DmdImage({ width, height, planes: [plane], mask, encoding, address });
  try {
    rom.fullFrames.edit(index, changed);
  } catch {
    try {
      rom.fullFrames.move(index, rom.fullFrames.add(changed));
    } catch (error) {
      expect(String(error)).toMatch(/no free space|with other code|other images or glyphs/);
      return false;
    }
  }
  expect(rom.fullFrames.get(index)!.planes[0][at]).toBe(plane[at]);
  return true;
}

if (graphicRoms.length === 0) {
  test.skip(`no ROM files found in ${romDir}`, () => {});
}

describe.each(graphicRoms)("the drawing code of %s", (name) => {
  test("shows the images as the library does", () => {
    const rom = loadRom(name);
    for (const index of sample(rom)) {
      expect(drawWithGameCode(rom, index, noise), `image ${index}`).toEqual(
        drawWithLibrary(rom, index, noise),
      );
    }
  });

  test("shows changed images as the library does", () => {
    const rom = loadRom(name);
    const all = Array.from({ length: rom.fullFrames.count }, (_, i) => i);
    for (const index of spread(all, CHANGED_IMAGES)) {
      rom.revert();
      if (change(rom, index)) {
        const saved = WPCEdit.load(rom.toBytes());
        expect(drawWithGameCode(saved, index, noise), `image ${index}`).toEqual(
          drawWithLibrary(saved, index, noise),
        );
      }
    }
  }, 30_000);
});
