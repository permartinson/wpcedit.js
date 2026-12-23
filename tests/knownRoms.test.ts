/**
 * Checks that what the library finds in a ROM is reasonable, and for the
 * ROMs in helpers/knownRoms.ts that it finds as much as it should. The
 * snapshots only show that nothing has changed, not that it is right.
 */
import { describe, expect, test } from "vitest";
import type { Rom } from "../src/WPCEdit.js";
import { knownRoms } from "./helpers/knownRoms.js";
import type { Counts } from "./helpers/knownRoms.js";
import { graphicRoms, loadRom, readRom, romDir, romFiles, romId } from "./helpers/roms.js";

const MOST_WIDTH = 128;
/** Some sprites are higher than the display, and move over it. */
const MOST_HEIGHT = 80;

/** Entries in font tables with a size that no sprite has, as "table/number". */
const ODD_GLYPHS: Readonly<Record<string, readonly string[]>> = {
  "1356758fd7": ["34/1", "34/2"], // Congo
  f68bca3c21: ["27/1"], // Corvette
  "830c1a7eab": ["17/1", "40/5", "40/6"], // Terminator 2
  "4ef8b78777": ["20/1"], // World Cup Soccer
  a265110170: ["24/23"], // WHO dunnit
  "90094d207d": ["22/1"], // Slugfest
};

/**
 * Images whose last bytes are also the first bytes of another image. The
 * game's own code draws them the same way.
 */
const SHARES_BYTES: Readonly<Record<string, readonly number[]>> = {
  "733740645f": [123], // Junk Yard, prototype
  fbd8b37c12: [116], // Junk Yard
};

function count(rom: Rom): Counts {
  return {
    fontTables: rom.fonts.length,
    glyphs: rom.fonts.reduce((sum, font) => sum + font.indices.length, 0),
    fullFrames: rom.fullFrames.count,
    languages: rom.strings.languages,
    strings: rom.strings.tables().reduce((sum, { entries }) => sum + entries.length, 0),
    gameAdjustments: rom.adjustments.game.length,
    standardAdjustments: rom.adjustments.standard.length,
  };
}

/** The glyphs that can't be decoded, or have a size that a sprite can't have. */
function oddGlyphs(rom: Rom): string[] {
  return rom.fonts.flatMap((font) =>
    [...font].flatMap(([index, glyph]) => {
      const isReasonable =
        glyph !== null &&
        glyph.width >= 1 &&
        glyph.width <= MOST_WIDTH &&
        glyph.height >= 1 &&
        glyph.height <= MOST_HEIGHT;
      return isReasonable ? [] : [`${font.index}/${index}`];
    }),
  );
}

/** The images that end after the place where the next one starts. */
function overlappingImages(rom: Rom): number[] {
  const images = Array.from({ length: rom.fullFrames.count }, (_, index) => ({
    index,
    ...rom.fullFrames.info(index)!,
  }));
  const starts = [...new Set(images.map(({ address }) => address))].sort((a, b) => a - b);
  const next = new Map(starts.map((start, i) => [start, starts[i + 1] ?? Infinity]));
  return images
    .filter(({ address, size }) => address + size > next.get(address)!)
    .map(({ index }) => index);
}

if (romFiles.length === 0) {
  test.skip(`no ROM files found in ${romDir}`, () => {});
}

describe.each(romFiles)("%s", (name) => {
  const id = romId(readRom(name));
  const rom = loadRom(name);
  const known = knownRoms.get(id);

  test.skipIf(known === undefined)(
    "has as many images, fonts, strings and adjustments as it should",
    () => {
      expect(count(rom)).toEqual(known?.counts);
    },
  );

  test("has reasonable images, fonts and strings", () => {
    expect(oddGlyphs(rom)).toEqual(ODD_GLYPHS[id] ?? []);
    expect(overlappingImages(rom)).toEqual(SHARES_BYTES[id] ?? []);
    expect(rom.fullFrames.count > 0).toBe(graphicRoms.includes(name));
    expect(rom.strings.languages).toBeGreaterThan(0);
    expect(rom.checksum.isValid).toBe(true);
  });
});
