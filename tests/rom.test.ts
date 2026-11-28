/**
 * The new Rom API (WPCEdit.load) must decode exactly what the old static
 * API decodes. Compares every full frame and glyph in every ROM in the ROM
 * folder. Skipped when the ROM files are missing.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";

const romDir = resolve(process.env.WPCEDIT_ROMS ?? join(__dirname, "..", "roms"));
const romFiles = existsSync(romDir)
  ? readdirSync(romDir).filter((name) => !name.startsWith(".")).sort()
  : [];
const read = (name: string) => new Uint8Array(readFileSync(join(romDir, name)));

describe("WPCEdit.load", () => {
  test("throws for data that isn't a WPC ROM", () => {
    expect(() => WPCEdit.load(new Uint8Array(1000))).toThrow();
  });

  test("places a glyph in a frame and merges frames", () => {
    const glyph = new DmdImage({ width: 2, height: 1, planes: [new Uint8Array([0b11])], encoding: 0, address: 0 });
    const frame = WPCEdit.placeInFrame(glyph, 127, 31);
    expect(frame.width).toBe(128);
    expect(frame.pixel(127, 31)).toBe(1);
    expect(frame.planes[0].reduce((a, b) => a + b)).toBe(0x80);
    const mask = new Uint8Array(512).fill(0xff);
    const top = new DmdImage({ width: 128, height: 32, planes: [new Uint8Array(512)], mask, encoding: 0, address: 0 });
    expect(WPCEdit.mergePlanes(frame, top).planes[0]).toEqual(frame.planes[0]);
  });
});

describe.skipIf(romFiles.length === 0)("Rom", () => {
  for (const name of romFiles) {
    test(`${name} decodes the same as the old API`, () => {
      const data = read(name);
      WPCEdit.init();
      WPCEdit.setRom(data.slice());
      const rom = WPCEdit.load(data);

      expect(rom.size).toBe(data.length);
      expect(rom.checksum.isValid).toBe(WPCEdit.checksum.isValid);
      expect(rom.checksum.stored).toBe(WPCEdit.checksum.stored);
      expect(rom.fullFrames.count).toBe(WPCEdit.fullFrameImage.maxImageIndex);

      for (let i = 0; i < rom.fullFrames.count; i++) {
        const image = rom.fullFrames.get(i);
        const old = WPCEdit.fullFrameImage.getPlaneAt(i);
        // The graphics table ends at the first entry that isn't a valid image.
        if (!image) throw new Error(`full frame ${i} is not valid`);
        expect(image.planes[0]).toEqual(old.image);
        expect(image.mask).toEqual(old.mask);
        expect(image.xor).toEqual(old.xor);
        expect(image.xorFlags).toEqual(old.flags);
        expect([image.encoding, image.address]).toEqual([old.type, old.address]);
      }

      expect(rom.fullFrames.get(rom.fullFrames.count)).toBeNull();

      const map = WPCEdit.variableSizedImage.indexMap;
      expect(rom.fonts.map((font) => font.indices)).toEqual(map);
      for (const font of rom.fonts) {
        for (const [index, glyph] of font) {
          const old = WPCEdit.variableSizedImage.getImageAt(font.index, index);
          expect(font.address).toBe(old.tableAddress);
          if (!glyph) {
            expect(old.width * old.height).toBe(0);
            continue;
          }
          expect(glyph.planes[0]).toEqual(old.image);
          // Fonts and sprites have no mask or XOR data: null in the new API, zeros in the old.
          expect([glyph.mask, glyph.xor, glyph.xorFlags]).toEqual([null, null, null]);
          for (const zeros of [old.mask, old.xor, old.flags]) expect(zeros.every((v) => v == 0)).toBe(true);
          expect([glyph.width, glyph.height, glyph.encoding, glyph.address]).toEqual([
            old.width, old.height, old.type, old.address,
          ]);
        }
      }
    });
  }

  test("checksum changes the ROM, and revert() undoes it", () => {
    const data = read(romFiles[0]);
    const rom = WPCEdit.load(data);
    const other = WPCEdit.load(read(romFiles[romFiles.length - 1]));
    const otherBytes = other.toBytes();
    expect(rom.isModified).toBe(false);

    expect(rom.checksum.update(99, true)).toBe(1);
    expect(rom.isModified).toBe(true);
    expect(rom.checksum.isValid).toBe(true);
    expect(rom.checksum.stored & 0xff).toBe(0x99);
    expect(rom.toBytes()).not.toEqual(data);
    expect(data).toEqual(read(romFiles[0])); // load() copied the data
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
