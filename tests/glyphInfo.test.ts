/**
 * font.info(): where each glyph is and how it is stored. With ROM files,
 * every glyph's info must agree with what the decoder reads. (Glyphs can
 * share bytes with the next one: the tools that built the ROMs let a glyph
 * end in the first bytes of the next when they are the same. Some tables
 * also have entries that aren't real glyphs. So overlaps are allowed.)
 */
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import { loadRom, romFiles } from "./helpers/roms.js";

describe.skipIf(romFiles.length === 0)("font.info() for every glyph in the ROMs", () => {
  test.each(romFiles)("%s", (name) => {
    const rom = loadRom(name);
    if (rom === null) {
      return;
    }
    const data = rom.toBytes();
    for (const font of rom.fonts) {
      expect(font.info(-1)).toBeNull();
      for (const index of font.indices) {
        const glyph = font.glyph(index);
        const info = font.info(index);
        if (glyph === null) {
          continue;
        }
        expect(info).not.toBeNull();
        expect(info!.address).toBe(glyph.address);
        expect([info!.width, info!.height]).toEqual([glyph.width, glyph.height]);
        // The pointer points to the glyph: same page, 2 bytes, high byte first.
        const wpc = (data[info!.pointerAddress] << 8) | data[info!.pointerAddress + 1];
        expect(wpc & 0x3fff).toBe(info!.address & 0x3fff);
        if (info!.header === null) {
          expect(data[info!.address]).toBe(info!.width);
        }
      }
    }
  });
});
