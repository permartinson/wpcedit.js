/**
 * Bi-color sprites, with a pointer to their other plane (header byte 0xFE)
 * or with both planes included (0xFF). Uses Attack from Mars (mars1_1). Skipped when the ROM file is missing.
 */
import { describe, expect, test } from "vitest";
import { WPCEdit } from "../src/WPCEdit.js";
import { hasRom, readRom } from "./helpers/roms.js";

const romFile = "mars1_1.rom";

describe.skipIf(!hasRom(romFile))("bi-color sprites (0xFE)", () => {
  test("decode both planes of sprite 34/2 in Attack from Mars", () => {
    const sprite = WPCEdit.load(readRom(romFile)).fonts[34].glyph(2)!;
    expect([sprite.width, sprite.height]).toEqual([42, 31]);
    expect(sprite.planes).toHaveLength(2);
    for (const plane of sprite.planes) {
      expect(plane.some((byte) => byte !== 0)).toBe(true);
    }
  });
});

describe.skipIf(!hasRom(romFile))("bi-color sprites (0xFF)", () => {
  test("read plane 0 right after plane 1", () => {
    const rom = WPCEdit.load(readRom(romFile));
    const bytes = rom.toBytes();
    const sprite = rom.fonts[34].glyph(1)!;
    expect(bytes[sprite.address]).toBe(0xff);
    expect([sprite.width, sprite.height]).toEqual([42, 31]);
    const size = sprite.bytesPerRow * sprite.height;
    const start = sprite.address + 5; // after the header
    expect(sprite.planes[1]).toEqual(bytes.slice(start, start + size));
    expect(sprite.planes[0]).toEqual(bytes.slice(start + size, start + 2 * size));
  });
});
