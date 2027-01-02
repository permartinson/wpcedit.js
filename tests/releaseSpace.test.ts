/** The places of old tables as free space, in the ROM files. Skipped when they are missing. */
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { codeOf } from "./helpers/codeOf.js";
import { hasRom, loadRom } from "./helpers/roms.js";

const PAGE = 0x4000;
const pixels = (number: number) =>
  Uint8Array.from({ length: 128 * 32 }, (_, i) => (((i % 128) + number * 9) % 40 < 12 ? 1 : 0));
const picture = (number: number) => DmdImage.fromPixels(128, 32, pixels(number));

describe.skipIf(!hasRom("jy_g11.1_2.rom"))("rom.space.release", () => {
  /** A ROM with a moved table, and where the old one is. */
  function moved() {
    const rom = loadRom("jy_g11.1_2.rom");
    const start = rom.graphicsTable.address;
    const end = start + 3 * rom.fullFrames.count;
    rom.fullFrames.append([picture(1)]);
    return { rom, start, end, page: Math.floor(start / PAGE) };
  }
  const isFree = (rom: Rom, position: number) =>
    rom.space.free().some(({ start, end }) => position >= start && position < end);

  test("gives the place of an old table to new data, without a marker", () => {
    const { rom, start, end, page } = moved();
    expect(isFree(rom, start)).toBe(false);
    const marker = rom.space.marker(page);
    const before = rom.space.summary().free;
    rom.space.release(start, end);
    expect(rom.space.summary().free).toBe(before + end - start);
    const bytes = new Uint8Array(1000).fill(7);
    const added = rom.space.add(bytes, page);
    expect(added).toBe(start);
    expect(rom.space.marker(page)).toBe(marker);
    expect(isFree(rom, start + 1000)).toBe(false); // the 0x00 after it
    expect(isFree(rom, start + 1001)).toBe(true);
    expect(rom.space.add(bytes, page)).toBe(start + 1001);

    // An image there is known in the saved ROM, and the rest isn't free.
    const [index] = rom.fullFrames.append([picture(2)]);
    rom.fullFrames.move(index, rom.fullFrames.add(picture(3), page));
    const loaded = WPCEdit.load(rom.toBytes());
    expect(loaded.fullFrames.get(index)?.toPixels()).toEqual(pixels(3));
    expect(isFree(loaded, end - 1)).toBe(false);
    rom.revert();
    expect(isFree(rom, start)).toBe(false);
  });

  test("follows when the ROM gets larger", () => {
    const { rom, start, end } = moved();
    rom.space.release(start, end);
    const length = rom.expand(rom.expandableTo[0]);
    expect(isFree(rom, start + length)).toBe(true);
    expect(isFree(rom, end + length)).toBe(false);
  });

  test("refuses what is used, and what isn't in one page", () => {
    const { rom, start, end } = moved();
    const { address } = rom.graphicsTable;
    const size = rom.size;
    const areas: [string, number, number][] = [
      ["would-overwrite", address, address + 3],
      ["invalid-address", start, start],
      ["invalid-address", end, start],
      ["invalid-address", -1, 5],
      ["invalid-address", 0.5, 5],
      ["invalid-address", PAGE - 1, PAGE + 1],
      ["invalid-address", size - 100, size - 50],
    ];
    for (const [code, from, to] of areas) {
      expect(codeOf(() => rom.space.release(from, to))).toBe(code);
    }
  });
});
