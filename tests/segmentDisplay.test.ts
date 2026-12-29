/**
 * Games without full frame images: those with a segment display (Funhouse,
 * Harley-Davidson, Bride of Pin-Bot), which have no fonts either, and Addams
 * Family Values. The tests of strings and space run with these ROMs too.
 */
import { describe, expect, test } from "vitest";
import { DmdImage, WPCEdit } from "../src/WPCEdit.js";
import type { RomString } from "../src/WPCEdit.js";
import { makeBytes } from "./helpers/madeUpRom.js";
import type { RomContents } from "./helpers/madeUpRom.js";
import { graphicRoms, loadRom, romFiles } from "./helpers/roms.js";

const SIZE = 0x20000;
const FIXED_START = SIZE - 0x8000;
const FIRST_PAGE = 0x38;
const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

/** A string table in the first page, with one string. */
const table: RomContents = [
  [0x100, [0, 1, 2, 0x42, 0x00]],
  [0x200, [...ascii("GAME OVER"), 0]],
];
/** The function that looks up strings, with the same list (at 0x8200) for all three sources. */
// prettier-ignore
const lookup: RomContents = [
  [FIXED_START + 0x100, [
    0x1f, 0x10, 0x4d, 0x2b, 5, 0x8e, 0x82, 0x00, 0x20, 0, 0x8e, 0x82, 0x00,
    0x85, 0x40, 0x26, 0, 0x8e, 0x82, 0x00, 0x84, 0x3f, 0x8d, 0,
  ]],
  [FIXED_START + 0x200, [0x41, 0x00, FIRST_PAGE]],
];

const blackImage = DmdImage.fromPixels(128, 32, new Uint8Array(128 * 32));

describe("a ROM without code that looks up fonts", () => {
  test("is loaded if it has the function that looks up strings", () => {
    const rom = WPCEdit.load(makeBytes([...table, ...lookup], SIZE));
    expect(rom.size).toBe(SIZE);
    expect(rom.strings.get(0)?.text).toBe("GAME OVER");
    expect(rom.fonts).toEqual([]);
    expect(rom.fullFrames.count).toBe(0);
  });

  test("is refused otherwise", () => {
    expect(() => WPCEdit.load(makeBytes(table, SIZE))).toThrow(/Could not determine/);
  });
});

const otherRoms = romFiles.filter((name) => !graphicRoms.includes(name));

describe.skipIf(otherRoms.length === 0).each(otherRoms)("%s", (name) => {
  test("has no images, and says so when one is written", () => {
    const rom = loadRom(name);
    const hasFonts = rom.fonts.length > 0;
    expect(rom.fontTable.address >= 0).toBe(hasFonts);
    expect(rom.graphicsTable.address >= 0).toBe(hasFonts);
    expect([...rom.fullFrames]).toEqual([]);
    expect(rom.fullFrames.encodings).toEqual([]);
    expect(rom.fullFrames.get(0)).toBeNull();
    expect(rom.fullFrames.info(0)).toBeNull();
    expect(() => rom.fullFrames.add(blackImage)).toThrow(/no full frame images/);
    expect(() => rom.fullFrames.edit(0, blackImage)).toThrow(/no full frame image 0/);
    expect(rom.isModified).toBe(false);
  });

  test("can have its strings changed, moved and saved", () => {
    const rom = loadRom(name);
    const pageOf = ({ address }: RomString) => Math.floor(address / 0x4000);
    const hasRoom = (page: number) => rom.space.free(page).some((a) => a.end - a.start > 100);
    const table = rom.strings.tables().find(({ entries }) => hasRoom(pageOf(entries[0])))!;
    const [string] = table.entries;
    const page = pageOf(string);
    rom.strings.edit(string, "A");
    expect(rom.strings.usages(string)[0].entry.text).toBe("A");
    rom.strings.move(string, rom.strings.add("A LONGER TEXT", page));
    expect(rom.checksum.update(10)).toBe(1);
    const saved = WPCEdit.load(rom.toBytes());
    const savedTable = saved.strings.table(table.source, table.group, table.language);
    expect(savedTable?.entries[0].text).toBe("A LONGER TEXT");
    expect(saved.checksum.isValid).toBe(true);
    expect(saved.space.marker(page)).toBeGreaterThan(0);
  });
});
