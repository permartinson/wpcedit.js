/**
 * Bi-color sprites, with a pointer to their other plane (header byte 0xFE)
 * or with both planes included (0xFF). The tests with Attack from Mars
 * (mars1_1) are skipped when the ROM file is missing.
 */
import { describe, expect, test } from "vitest";
import { decodeGlyphPlanes, readGlyphLayout } from "../src/decoding/glyphLayout.js";
import { RomData } from "../src/rom/RomData.js";
import { FontTable } from "../src/tables/FontTable.js";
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

describe("bi-color sprites (0xFF) in a made-up ROM", () => {
  // A sprite of 8 x `height` pixels, with 0x11 in plane 1 and 0x22 in plane 0.
  function decode(height: number) {
    const data = new Uint8Array(0x40000);
    data[0] = 0xf0; // the number of the first page
    data.set([1, 1, 0, height, 1, 0x42, 0x00], 0x100); // a table with a pointer to 0x200
    data.set([0xff, 0, 0, height, 8], 0x200);
    data.fill(0x11, 0x205, 0x205 + height);
    data.fill(0x22, 0x205 + height, 0x205 + 2 * height);
    const rom = new RomData();
    rom.setRom(data);
    return decodeGlyphPlanes(data, readGlyphLayout(data, new FontTable(rom, 0x100, 0xf0), 1)!);
  }

  test.each([31, 32, 33, 64])("have plane 0 right after plane 1 with %i rows", (height) => {
    const [plane1, plane0] = [0x11, 0x22].map((byte) => new Uint8Array(height).fill(byte));
    expect(decode(height)).toEqual([plane0, plane1]);
  });
});
