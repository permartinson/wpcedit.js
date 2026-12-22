/**
 * Glyphs can be changed where they are (phase 7). The area of a font table
 * in rom.space must end where the table ends (ranges, 0x00, height,
 * spacing and a 2-byte pointer per character). It used to be counted with
 * 3 bytes per character, so it covered the data of the first glyphs after
 * the table, and edit() refused them, saying the new bytes would change
 * the font table. Tests that need ROM files are skipped when they are
 * missing.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir)
      .filter((name) => !name.startsWith(".") && statSync(join(romDir, name)).isFile())
      .sort()
  : [];

function load(name: string): Rom | null {
  try {
    return WPCEdit.load(new Uint8Array(readFileSync(join(romDir, name))));
  } catch {
    return null; // Funhouse and other ROMs without DMD graphics can't be loaded.
  }
}

/** A glyph with the first pixel of each plane flipped. */
function flipped(glyph: DmdImage): DmdImage {
  const planes = glyph.planes.map((p) => {
    const copy = p.slice();
    copy[0] ^= 0x01;
    return copy;
  });
  return new DmdImage({
    width: glyph.width,
    height: glyph.height,
    planes,
    encoding: 255,
    address: -1,
  });
}

// Without ROM files (as on GitHub) the file has one skipped test, since
// Vitest fails a file that has none.
if (romFiles.length === 0) {
  test.skip(`no ROM files found in ${romDir}`, () => {});
}

describe.each(romFiles)("glyphs in %s", (name) => {
  test("the first glyph of each of the first tables can be changed where it is", () => {
    const rom = load(name);
    if (rom === null) {
      return;
    }
    const original = rom.toBytes();
    for (const font of rom.fonts.slice(0, 3)) {
      const index = font.indices.find((i) => {
        const glyph = font.glyph(i);
        const info = font.info(i);
        return (
          glyph !== null &&
          info !== null &&
          (info.header === null || info.header == 0) &&
          glyph.planes.length == 1
        );
      });
      if (index === undefined) {
        continue;
      }
      const next = flipped(font.glyph(index)!);
      try {
        font.edit(index, next);
      } catch (e) {
        // A glyph that shares its last bytes with the next one can't always
        // change, but the font table must never be in the way.
        expect(String(e), `table ${font.index} glyph ${index}`).not.toMatch(/fontTable/);
        continue;
      }
      expect(rom.fonts[font.index].glyph(index)!.planes[0]).toEqual(next.planes[0]);
      rom.revert();
    }
    expect(rom.toBytes()).toEqual(original);
  }, 60_000);
});
