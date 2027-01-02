/**
 * Lists of images that were added outside the graphics table, in the ROM files. The tests are
 * skipped when the files are missing.
 */
import { describe, expect, test } from "vitest";
import { DmdImage, IMAGE_LIST_HEADER_LENGTH, imageListHeader, WPCEdit } from "../src/WPCEdit.js";
import type { Rom } from "../src/WPCEdit.js";
import { codeOf } from "./helpers/codeOf.js";
import { graphicRoms, hasRom, loadRom } from "./helpers/roms.js";

const SIZE = 128 * 32;
const ROW = 6;

/** Wide stripes, which take few bytes. */
const stripes = (number: number) =>
  Uint8Array.from({ length: SIZE }, (_, i) => (((i % 128) + number * 9) % 40 < 12 ? 1 : 0));
/** Pixels without any pattern, which take more than 512 bytes. */
const dots = (number: number) =>
  Uint8Array.from(
    { length: SIZE },
    (_, i) => (Math.imul((i + 1) * (number + 3), 0x9e3779b1) >>> 29) & 1,
  );
const picture = (pixels: Uint8Array, plane1?: Uint8Array) =>
  DmdImage.fromPixels(128, 32, pixels, { plane1 });
const both = (image: DmdImage | null | undefined) => image?.planes;
const pixelsOf = (image: DmdImage | null | undefined) => [image?.toPixels(0), image?.toPixels(1)];

/** Writes a list in the page with the most room. Each image has two planes. */
function addList(rom: Rom, images: readonly (readonly [Uint8Array, Uint8Array])[]) {
  const [largest] = rom.space.free().sort((a, b) => b.end - b.start - (a.end - a.start));
  const page = Math.floor(largest.start / 0x4000);
  const pointers = images.flat().flatMap((pixels) => {
    const { address, page: number } = rom.addresses.toGame(rom.fullFrames.add(picture(pixels)));
    return [address >> 8, address & 0xff, number];
  });
  const empty = new Uint8Array(IMAGE_LIST_HEADER_LENGTH + pointers.length).fill(1);
  const start = rom.space.add(empty, page);
  const header = imageListHeader(rom.addresses.toGame(start).address, images.length);
  rom.patch(start, { expected: empty, bytes: Uint8Array.of(...header, ...pointers) });
  return start + IMAGE_LIST_HEADER_LENGTH;
}

describe.each(graphicRoms)("added image lists in %s", (name) => {
  test("are found and can be changed", () => {
    const rom = loadRom(name);
    expect(rom.imageLists).toEqual([]);
    const { count } = rom.fullFrames;
    const code = codeOf(() => {
      addList(rom, [
        [stripes(1), stripes(2)],
        [stripes(3), stripes(3)],
      ]);
    });
    if (code !== "no error") {
      expect(["no-free-space", "not-found"]).toContain(code);
      return;
    }
    const loaded = WPCEdit.load(rom.toBytes());
    for (const one of [rom, loaded]) {
      const [list] = one.imageLists;
      expect(one.imageLists).toHaveLength(1);
      expect([...list].map(pixelsOf)).toEqual([
        [stripes(1), stripes(2)],
        [stripes(3), stripes(3)],
      ]);
      list.edit(0, picture(stripes(4), stripes(5)));
      expect(pixelsOf(list.get(0))).toEqual([stripes(4), stripes(5)]);
      expect(pixelsOf(list.get(1))).toEqual([stripes(3), stripes(3)]);
      expect(one.fullFrames.count).toBe(count);
    }
  });
});

describe.skipIf(!hasRom("jy_g11.1_2.rom"))("added image lists in Junk Yard", () => {
  const load = () => loadRom("jy_g11.1_2.rom");

  test("write an image where the old one was, or in free space if it doesn't fit", () => {
    const rom = load();
    addList(rom, [[dots(1), dots(2)]]);
    const [list] = rom.imageLists;
    const free = () => rom.space.summary().free;
    const before = free();
    list.edit(0, picture(stripes(1)));
    expect(pixelsOf(list.get(0))).toEqual([stripes(1), stripes(1)]);
    // There is still room for the larger ones.
    list.edit(0, picture(dots(3)));
    expect(free()).toBe(before);

    const loaded = WPCEdit.load(rom.toBytes());
    const freeAfter = loaded.space.summary().free;
    loaded.imageLists[0].edit(0, picture(dots(4), dots(5)));
    expect(pixelsOf(loaded.imageLists[0].get(0))).toEqual([dots(4), dots(5)]);
    expect(loaded.space.summary().free).toBeLessThan(freeAfter);
    const again = WPCEdit.load(loaded.toBytes());
    expect(both(again.imageLists[0].get(0))).toEqual(both(loaded.imageLists[0].get(0)));
  });

  test("don't change another image with the same data", () => {
    const rom = load();
    const address = addList(rom, [
      [stripes(1), stripes(1)],
      [stripes(2), stripes(2)],
    ]);
    // Both images get the pointers of the first one.
    const bytes = rom.toBytes();
    const [row, other] = [0, ROW].map((at) => bytes.slice(address + at, address + at + ROW));
    rom.patch(address + ROW, { expected: other, bytes: row });
    rom.imageLists[0].edit(1, picture(stripes(3)));
    expect([...rom.imageLists[0]].map(pixelsOf)).toEqual([
      [stripes(1), stripes(1)],
      [stripes(3), stripes(3)],
    ]);
  });

  test("refuse what can't be done, and change nothing", () => {
    const rom = load();
    addList(rom, [[stripes(1), stripes(2)]]);
    const before = Buffer.from(rom.toBytes());
    const [list] = rom.imageLists;
    const mask = new Uint8Array(SIZE).fill(1);
    const edits: [string, () => void][] = [
      ["not-found", () => list.edit(1, picture(stripes(3)))],
      ["not-found", () => list.edit(-1, picture(stripes(3)))],
      ["invalid-image", () => list.edit(0, DmdImage.fromPixels(8, 8, new Uint8Array(64)))],
      ["invalid-image", () => list.edit(0, DmdImage.fromPixels(128, 32, stripes(3), { mask }))],
    ];
    for (const [code, edit] of edits) {
      expect(codeOf(edit)).toBe(code);
    }
    for (const { start, end } of rom.space.free()) {
      const length = end - start - 1 - 8;
      if (length > 0) rom.space.add(new Uint8Array(length).fill(1), Math.floor(start / 0x4000));
    }
    const full = Buffer.from(rom.toBytes());
    expect(codeOf(() => list.edit(0, picture(dots(1))))).toBe("no-free-space");
    expect(full.equals(rom.toBytes())).toBe(true);
    expect(list.get(1)).toBeNull();
    expect(codeOf(() => imageListHeader(0x4000, 0))).toBe("invalid-index");
    rom.revert();
    expect(rom.imageLists).toEqual([]);
    expect(before.equals(rom.toBytes())).toBe(false);
  });

  test("keep their images when the ROM gets larger", () => {
    const rom = load();
    addList(rom, [[stripes(1), stripes(2)]]);
    const { expandableTo } = rom;
    if (expandableTo.length === 0) return;
    rom.expand(expandableTo[0]);
    rom.imageLists[0].edit(0, picture(dots(1), stripes(3)));
    expect(pixelsOf(rom.imageLists[0].get(0))).toEqual([dots(1), stripes(3)]);
  });
});
