/**
 * Full frame images with new numbers, in a made-up ROM and in the ROM files. Those tests are
 * skipped when the files are missing.
 */
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { codeOf } from "./helpers/codeOf.js";
import { drawWithGameCode, drawWithLibrary, noise } from "./helpers/gameCode.js";
import { FIRST_PAGE, makeBytes } from "./helpers/madeUpRom.js";
import { graphicRoms, hasRom, loadRom } from "./helpers/roms.js";

const PAGE = 0x4000;

/** An image that isn't like another with a different number. */
const picture = (number: number) =>
  DmdImage.fromPixels(
    128,
    32,
    Uint8Array.from({ length: 128 * 32 }, (_, i) => (((i % 128) + number * 9) % 40 < 12 ? 1 : 0)),
  );

/** An image without any pattern, so that it takes more than 512 bytes. */
const dots = (number: number) =>
  DmdImage.fromPixels(
    128,
    32,
    Uint8Array.from(
      { length: 128 * 32 },
      (_, i) => (Math.imul((i + 1) * (number + 3), 0x9e3779b1) >>> 29) & 1,
    ),
  );

const planeOf = (rom: Rom, index: number) => rom.fullFrames.get(index)?.planes[0];
const addressesOf = (rom: Rom) => rom.context.frames.map(({ address }) => address);
const othersOf = (rom: Rom) => ({
  glyphs: rom.fonts.map(({ indices }) => indices),
  strings: rom.strings.tables().map(({ entries }) => entries.map(({ text }) => text)),
});

/** Adds images, or gives the code of the error, and then nothing may have changed. */
function tryAppend(rom: Rom, images: readonly DmdImage[]): number[] | string {
  const before = Buffer.from(rom.toBytes());
  let added: number[] = [];
  const code = codeOf(() => (added = rom.fullFrames.append(images)));
  if (code === "no error") {
    return added;
  }
  expect(before.equals(rom.toBytes())).toBe(true);
  return code;
}

describe.each(graphicRoms)("new full frame images in %s", (name) => {
  test("come last, and leave everything else as it was", () => {
    const rom = loadRom(name);
    const before = rom.toBytes();
    const { count } = rom.fullFrames;
    const { address, pointerAddress } = rom.graphicsTable;
    const old = { addresses: addressesOf(rom), others: othersOf(rom), free: rom.space.free() };
    const countAddresses = rom.context.drawingCode!.imageCountAddresses;
    const added = tryAppend(rom, [picture(1), picture(2)]);
    if (typeof added === "string") {
      expect(added).toBe(countAddresses.length === 0 ? "not-found" : "no-free-space");
      return;
    }
    expect(added).toEqual([count, count + 1]);
    // Only the free space, the pointer and the two numbers have changed, so the old table is there.
    const mayChange = [
      ...old.free,
      { start: pointerAddress, end: pointerAddress + 3 },
      ...countAddresses.map((start) => ({ start, end: start + 2 })),
    ];
    const isElsewhere = (at: number) =>
      mayChange.every(({ start, end }) => at < start || at >= end);
    const after = rom.toBytes();
    expect(after.findIndex((byte, at) => byte !== before[at] && isElsewhere(at))).toBe(-1);
    expect(rom.graphicsTable.address).not.toBe(address);
    expect(rom.space.free().every(({ start, end }) => address >= end || address < start)).toBe(
      true,
    );

    // The next ones go after them, also when the ROM has been saved.
    const table = rom.graphicsTable.address;
    expect(rom.fullFrames.append([picture(3)])).toEqual([count + 2]);
    const loaded = WPCEdit.load(rom.toBytes());
    expect(loaded.fullFrames.append([picture(4)])).toEqual([count + 3]);
    expect(loaded.graphicsTable.address).toBe(table);
    expect(addressesOf(loaded).slice(0, count)).toEqual(old.addresses);
    expect(othersOf(loaded)).toEqual(old.others);
    for (const number of [1, 2, 3, 4]) {
      const index = count + number - 1;
      expect(planeOf(loaded, index)).toEqual(picture(number).planes[0]);
      expect(drawWithGameCode(loaded, index, noise)).toEqual(drawWithLibrary(loaded, index, noise));
    }
    rom.revert();
    expect(Buffer.from(rom.toBytes()).equals(before)).toBe(true);
    expect(rom.fullFrames.count).toBe(count);
  });
});

describe.skipIf(!hasRom("jy_g11.1_2.rom"))("new full frame images in Junk Yard", () => {
  const load = () => loadRom("jy_g11.1_2.rom");

  test("can be changed like all others", () => {
    const rom = load();
    const [first, second] = rom.fullFrames.append([picture(1), picture(2)]);
    const loaded = WPCEdit.load(rom.toBytes());
    for (const one of [rom, loaded]) {
      expect(one.fullFrames.usages(first)).toEqual([first]);
      one.fullFrames.edit(first, picture(5));
      expect(planeOf(one, first)).toEqual(picture(5).planes[0]);
      expect(codeOf(() => one.fullFrames.edit(first, dots(3)))).toBe("does-not-fit");
      one.fullFrames.move(first, one.fullFrames.add(dots(3)));
      expect(planeOf(one, first)).toEqual(dots(3).planes[0]);
      expect(planeOf(one, second)).toEqual(picture(2).planes[0]);
    }
  });

  test("move the table again if something comes after it", () => {
    const rom = load();
    rom.fullFrames.append([picture(1)]);
    const { address } = rom.graphicsTable;
    rom.space.add(new Uint8Array([1, 2, 3]), Math.floor(address / PAGE));
    expect(rom.fullFrames.append([picture(2)])).toEqual([911]);
    expect(rom.graphicsTable.address).not.toBe(address);
    expect(planeOf(rom, 910)).toEqual(picture(1).planes[0]);
    expect(planeOf(rom, 911)).toEqual(picture(2).planes[0]);
  });

  test("don't get a part of the images in if there isn't room for all", () => {
    const many = Array.from({ length: 250 }, (_, i) => dots(i));
    expect(tryAppend(load(), many)).toBe("no-free-space");
  });
});

/** Two images with nothing but one byte, and the code and the tables that lead to them. */
function madeUp(imagesInCode = 2): Rom {
  const graphics = 0x100;
  const count = [imagesInCode >> 8, imagesInCode & 0xff];
  const image = [0x00, ...new Array<number>(512).fill(0x55)];
  const glyphs = [0x41, 0x80, 0x41, 0x88];
  const bytes = makeBytes([
    // The code that looks up a font, and the pointers to the fonts and to the images.
    [0x38000, [0xbe, 0x90, 0, 0x3a, 0x58, 0x3a, 0xd6, 0x11, 0x34, 4, 0xf6, 0, 0, 0xbd, 0, 0]],
    [0x39000, [0x91, 0x00, 0xff, 0x41, 0x00, FIRST_PAGE]],
    [0x39100, [0x40, 0x20, FIRST_PAGE]],
    [0x20, [0x30, 0x31, 0x00, 7, 1, ...glyphs]],
    // The code that reads the type byte, and the two checks of the number.
    [0x3a000, [0xe6, 0x80, 0xc1, 12, 0x25]],
    [0x3a100, [0x34, 0x76, 0x10, 0x8c, ...count, 0x25, 6, 0xbd]],
    [0x3a200, [0xc3, 0, 2, 0x10, 0x83, ...count, 0x25, 4, 0x1a, 1, 0x20]],
    [graphics, [0x42, 0x00, FIRST_PAGE, 0x45, 0x00, FIRST_PAGE]],
    [0x200, image],
    [0x500, image],
  ]);
  bytes.fill(0xff, 0x800, PAGE);
  bytes.fill(0xff, PAGE + 0x100, 2 * PAGE);
  return WPCEdit.load(bytes);
}

describe("new full frame images in a made-up ROM", () => {
  const options = { encodings: [0x00, 0x01] };

  test("come after the two that it has", () => {
    const rom = madeUp();
    expect(rom.fullFrames.count).toBe(2);
    expect(rom.fullFrames.append([picture(1), picture(2)], options)).toEqual([2, 3]);
    expect(rom.fullFrames.append([], options)).toEqual([]);
    const { address } = rom.graphicsTable;
    expect(rom.fullFrames.append([picture(3)], options)).toEqual([4]);
    expect(rom.graphicsTable.address).toBe(address);
    const loaded = WPCEdit.load(rom.toBytes());
    expect(loaded.fullFrames.count).toBe(5);
    expect([2, 3, 4].map((index) => planeOf(loaded, index))).toEqual(
      [1, 2, 3].map((number) => picture(number).planes[0]),
    );
    expect(loaded.graphicsTable.pointerAddress).toBe(0x39003);
  });

  test("are refused if the game's code has another number of images", () => {
    expect(tryAppend(madeUp(3), [picture(1)])).toBe("not-found");
  });

  test("are refused if the code isn't found", () => {
    const bytes = madeUp().toBytes();
    bytes.fill(0, 0x3a200, 0x3a210);
    expect(tryAppend(WPCEdit.load(bytes), [picture(1)])).toBe("not-found");
  });

  test("don't let any other change give the ROM more images", () => {
    const rom = madeUp();
    rom.fullFrames.append([picture(1)], options);
    const at = 0x3a104;
    const change = () =>
      rom.patch(at, { expected: new Uint8Array([0, 3]), bytes: new Uint8Array([0, 2]) });
    expect(codeOf(change)).toBe("would-lose-data");
  });
});
