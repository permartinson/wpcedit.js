/** rom.expand(): the ROM gets new pages of free space, and everything else is as before. */
import { describe, expect, test } from "vitest";
import { RomChecksum } from "../src/rom/Checksum.js";
import { WPCEdit } from "../src/WPCEdit.js";
import type { DmdImage, Rom } from "../src/WPCEdit.js";
import { codeOf } from "./helpers/codeOf.js";
import { makeRom } from "./helpers/madeUpRom.js";
import { makeRandom } from "./helpers/random.js";
import { graphicRoms, loadRom, readRom, romFiles } from "./helpers/roms.js";

const PAGE = 0x4000;
const LARGEST = 0x100000;
const FIXED_LENGTH = 0x8000;

const expandable = romFiles.filter((name) => readRom(name).length < LARGEST);
const withImages = expandable.filter((name) => graphicRoms.includes(name));

const imageOf = (image: DmdImage | null, moved: number) =>
  image && { ...image, address: image.address - moved };

/** Everything that the library finds, with the positions as they were before the ROM was expanded. */
function contents(rom: Rom, moved = 0) {
  return {
    fullFrames: [...rom.fullFrames].map((image) => imageOf(image, moved)),
    fonts: rom.fonts.map((font) => [...font].map(([i, glyph]) => [i, imageOf(glyph, moved)])),
    strings: rom.strings
      .tables()
      .map(({ source, group, language, entries }) => [
        source,
        group,
        language,
        entries.map(({ address, text }) => [address - moved, text]),
      ]),
    game: [rom.game.name, rom.game.number, rom.game.version],
    highScores: [...rom.highScores],
    adjustments: JSON.stringify([rom.adjustments.game, rom.adjustments.standard]),
    scores: [...rom.scores],
    soundCalls: [...rom.soundCalls].map(({ tracks }) => tracks),
  };
}

const freeBytes = (rom: Rom) => rom.space.summary().free;

describe.skipIf(expandable.length === 0)("expand()", () => {
  test.each(expandable)("%s: only adds pages, and can go back", (name) => {
    const original = readRom(name);
    const rom = WPCEdit.load(original);
    const before = contents(rom);
    const free = freeBytes(rom);

    const moved = rom.expand(LARGEST);

    expect(moved).toBe(LARGEST - original.length);
    expect(rom.size).toBe(LARGEST);
    expect(rom.expandableTo).toEqual([]);
    expect(rom.isModified).toBe(true);
    expect(rom.toBytes().subarray(moved)).toEqual(original);
    expect(contents(rom, moved)).toEqual(before);
    const margin = 32 * (moved / PAGE);
    expect(freeBytes(rom)).toBeGreaterThan(free + moved - margin - PAGE);

    expect(contents(WPCEdit.load(rom.toBytes()), moved)).toEqual(before);
    expect(WPCEdit.load(rom.toBytes()).space.areas()).toEqual(rom.space.areas());

    rom.revert();
    expect(rom.toBytes()).toEqual(original);
    expect(rom.isModified).toBe(false);
    expect(freeBytes(rom)).toBe(free);
  });

  test.each(expandable)("%s: finds the same when the new pages are full", (name) => {
    const rom = loadRom(name);
    const before = contents(rom);
    const moved = rom.expand(LARGEST);
    const random = makeRandom(1);
    for (const { start, end } of rom.space.free().filter((area) => area.start < moved)) {
      rom.space.add(random.bytes(end - start - 9), Math.floor(start / PAGE));
    }
    expect(rom.space.free().filter(({ start }) => start < moved)).toEqual([]);
    rom.checksum.update();
    expect(rom.checksum.isValid).toBe(true);
    expect(contents(rom, moved)).toEqual(before);
    expect(contents(WPCEdit.load(rom.toBytes()), moved)).toEqual(before);
  });

  test.each(expandable)("%s: can be expanded in steps", (name) => {
    const rom = loadRom(name);
    const atOnce = loadRom(name);
    const sizes = [...rom.expandableTo];
    sizes.forEach((size) => rom.expand(size));
    atOnce.expand(LARGEST);
    expect(rom.toBytes()).toEqual(atOnce.toBytes());
    expect(rom.space.areas()).toEqual(atOnce.space.areas());
  });

  test("refuses a size that isn't larger, or that no game has", () => {
    const rom = loadRom(expandable[0]);
    for (const size of [rom.size, 0, 0xc0000, 0x200000, NaN]) {
      expect(codeOf(() => rom.expand(size))).toBe("invalid-size");
    }
    expect(rom.isModified).toBe(false);
  });
});

describe.skipIf(withImages.length === 0)("expand() after changes", () => {
  const [name] = withImages;

  test("keeps the changes, and knows what was free", () => {
    const rom = loadRom(name);
    const image = rom.fullFrames.get(0)!;
    const added = rom.fullFrames.add(image);
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const [{ start }] = rom.space.free();
    const code = rom.space.add(bytes, Math.floor(start / PAGE));
    const areas = rom.space.areas().filter(({ kind }) => kind === "free");

    const moved = rom.expand(LARGEST);

    rom.fullFrames.move(0, added + moved);
    expect(rom.fullFrames.get(0)!.planes).toEqual(image.planes);
    expect(rom.toBytes().subarray(code + moved, code + moved + 4)).toEqual(bytes);
    const old = rom.space.free().filter((area) => area.start >= moved);
    expect(old).toEqual(
      areas.map((area) => ({ ...area, start: area.start + moved, end: area.end + moved })),
    );
  });

  test("gives room for new images and characters", () => {
    const rom = loadRom(name);
    const moved = rom.expand(LARGEST);
    const image = rom.fullFrames.get(5)!;
    const address = rom.fullFrames.add(image, 3);
    rom.fullFrames.move(7, address);
    expect(address).toBeLessThan(moved);
    expect(WPCEdit.load(rom.toBytes()).fullFrames.get(7)!.planes).toEqual(image.planes);
  });
});

describe("the checksum of an expanded ROM", () => {
  /** A 256 KB ROM with bytes in the first and the last page, and with code that adds up pages. */
  const checksumOf = (code: number[]) =>
    new RomChecksum(
      makeRom([
        [0x10, [1, 1]],
        [0x40000 - FIXED_LENGTH, code],
      ]),
      () => undefined,
    ).calculated;
  const sum = (bytes: number[]) => bytes.reduce((total, byte) => total + byte, 0);

  test.each([
    ["all pages, if the game reads how many there are", [0x20, 0xa5, 0x1e, 3, 0xb3, 0xff, 0xee], 2],
    [
      "the pages from the one the game stops at",
      [0xc1, 0x38, 0x24, 0xc3, 0x1e, 3, 0xb3, 0xff, 0xee],
      0,
    ],
    [
      "all pages, if the game stops at the first",
      [0xc1, 0x30, 0x24, 0xc3, 0x1e, 3, 0xb3, 0xff, 0xee],
      2,
    ],
  ])("is the sum of %s", (_, code, firstPages) => {
    expect(checksumOf(code)).toBe(sum(code) + firstPages);
  });
});
