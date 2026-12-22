/**
 * The Rom API (WPCEdit.load): loading, the end of the graphics table,
 * composing images and changing the checksum. What the images look like
 * is checked by the snapshot test. Skipped when the ROM files are missing.
 */
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import { readRom, graphicRoms } from "./helpers/roms.js";

describe("WPCEdit.load", () => {
  test("throws for data that isn't a WPC ROM", () => {
    expect(() => WPCEdit.load(new Uint8Array(1000))).toThrow();
  });

  test("places a glyph in a frame and merges frames", () => {
    const glyph = new DmdImage({
      width: 2,
      height: 1,
      planes: [new Uint8Array([0b11])],
      encoding: 0,
      address: 0,
    });
    const frame = WPCEdit.placeInFrame(glyph, 127, 31);
    expect(frame.width).toBe(128);
    expect(frame.pixel(127, 31)).toBe(1);
    expect(frame.planes[0].reduce((a, b) => a + b)).toBe(0x80);
    const mask = new Uint8Array(512).fill(0xff);
    const top = new DmdImage({
      width: 128,
      height: 32,
      planes: [new Uint8Array(512)],
      mask,
      encoding: 0,
      address: 0,
    });
    expect(WPCEdit.mergePlanes(frame, top).planes[0]).toEqual(frame.planes[0]);
  });
});

describe.skipIf(graphicRoms.length === 0)("Rom", () => {
  for (const name of graphicRoms) {
    test(`${name} has valid full frames up to count, and glyphs for every index`, () => {
      const rom = WPCEdit.load(readRom(name));
      for (let i = 0; i < rom.fullFrames.count; i++) {
        // The graphics table ends at the first entry that isn't a valid image.
        expect(rom.fullFrames.get(i), `full frame ${i}`).not.toBeNull();
      }
      expect(rom.fullFrames.get(rom.fullFrames.count)).toBeNull();
      for (const font of rom.fonts) {
        expect(font.glyph(256)).toBeNull();
        for (const [, glyph] of font) {
          // Fonts and sprites have no mask or XOR data.
          if (glyph) expect([glyph.mask, glyph.xor, glyph.xorFlags]).toEqual([null, null, null]);
        }
      }
    });
  }

  test("copies a Buffer, which slice() doesn't, so that changes can be undone", () => {
    const data = Buffer.from(readRom(graphicRoms[0]));
    const rom = WPCEdit.load(data);
    const before = rom.toBytes();
    rom.checksum.update(99, true);
    expect(Buffer.compare(data, before)).toBe(0);
    rom.revert();
    expect(Buffer.compare(rom.toBytes(), before)).toBe(0);
    expect(rom.toBytes().constructor).toBe(Uint8Array);
  });

  test("checksum changes the ROM, and revert() undoes it", () => {
    const data = readRom(graphicRoms[0]);
    const rom = WPCEdit.load(data);
    const other = WPCEdit.load(readRom(graphicRoms[graphicRoms.length - 1]));
    const otherBytes = other.toBytes();
    expect(rom.isModified).toBe(false);

    expect(rom.checksum.update(99, true)).toBe(1);
    expect(rom.isModified).toBe(true);
    expect(rom.checksum.isValid).toBe(true);
    expect(rom.checksum.stored & 0xff).toBe(0x99);
    expect(rom.toBytes()).not.toEqual(data);
    expect(data).toEqual(readRom(graphicRoms[0])); // load() copied the data
    expect(other.toBytes()).toEqual(otherBytes); // the other ROM is untouched

    rom.revert();
    expect(rom.isModified).toBe(false);
    expect(rom.toBytes()).toEqual(data);
    expect(rom.fonts.length).toBeGreaterThan(0);

    expect(rom.checksum.disable()).toBe(1);
    expect(rom.checksum.delta).toBe(0x00ff);
    expect(rom.checksum.disable()).toBe(0);
  });
});

describe.skipIf(graphicRoms.length === 0)("Rom table locations", () => {
  for (const name of graphicRoms) {
    test(`${name} knows where the pointers to the graphics and font tables are`, () => {
      const rom = WPCEdit.load(readRom(name));
      const data = rom.toBytes();
      for (const table of [rom.graphicsTable, rom.fontTable]) {
        // The pointer is found through an LDX, from memory (0xBE) or with the address in it (0x8E) ...
        expect([0xbe, 0x8e]).toContain(data[table.codeAddress]);
        // ... and points to the table.
        expect(rom.findReferences(table.address).map((r) => r.address)).toContain(
          table.pointerAddress,
        );
      }
      expect(rom.graphicsTable.address).toBe(rom.context.graphics?.address);
      expect(rom.fontTable.address).toBe(rom.context.fontList?.address);
      rom.fonts.forEach((font, i) =>
        expect(font.pointerAddress).toBe(rom.fontTable.address + 3 * i),
      );
    });
  }
});
