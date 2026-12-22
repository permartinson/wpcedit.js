/**
 * The font and graphics tables, with made-up ROMs.
 */
import { describe, expect, test } from "vitest";
import { FontTable } from "../src/tables/FontTable.js";
import { followPointer } from "../src/tables/pointers.js";
import { readTables } from "../src/tables/readTables.js";
import { FIRST_PAGE, makeRom } from "./helpers/madeUpRom.js";
import type { RomContents } from "./helpers/madeUpRom.js";

/** Pointers to glyphs at 0x4180 and on, 8 bytes apart. */
const glyphPointers = (count: number) =>
  Array.from({ length: count }, (_, i) => [0x41, 0x80 + 8 * i]).flat();

const fontLookup = [0xbe, 0x90, 0, 0x3a, 0x58, 0x3a, 0xd6, 0x11, 0x34, 4, 0xf6, 0, 0, 0xbd, 0, 0];

describe("followPointer", () => {
  test("follows a pointer to the fixed area, whatever its page number is", () => {
    expect(followPointer(makeRom([[0x100, [0x81, 0x23, 0xff]]]), 0x100)).toBe(0x38123);
    expect(followPointer(makeRom([[0x100, [0x81, 0x23, 0x00]]]), 0x100)).toBe(0x38123);
  });

  test("follows a pointer to a banked page", () => {
    expect(followPointer(makeRom([[0x100, [0x40, 0x10, FIRST_PAGE + 2]]]), 0x100)).toBe(0x8010);
  });

  test("gives undefined for an address or a page outside the ROM", () => {
    expect(followPointer(makeRom([[0x100, [0x12, 0x34, 0xff]]]), 0x100)).toBeUndefined();
    expect(followPointer(makeRom([[0x100, [0x40, 0x10, 0x20]]]), 0x100)).toBeUndefined();
  });
});

describe("readTables", () => {
  const oneFont: RomContents = [
    [0x38000, fontLookup],
    [0x39000, [0x91, 0x00, 0xff, 0x92, 0x00]], // to the font list and the graphics table
    [0x39100, [0x40, 0x20, FIRST_PAGE]], // the font list, with one font
    [0x20, [0x30, 0x32, 0x00, 7, 1, ...glyphPointers(3)]],
  ];

  test("finds the tables through the code that looks up a font", () => {
    const { fontList, fontTables, graphics } = readTables(makeRom(oneFont));
    expect(fontList).toEqual({ address: 0x39100, pointerAddress: 0x39000, codeAddress: 0x38000 });
    expect(graphics).toEqual({ address: 0x39200, pointerAddress: 0x39003, codeAddress: 0x38000 });
    expect(fontTables.map((table) => table.indices)).toEqual([[0x30, 0x31, 0x32]]);
  });

  test("follows a second pointer in the page to a font table", () => {
    const rom = makeRom([
      ...oneFont,
      [0x20, [0x41, 0x00, 0x00]],
      [0x100, [0x05, 0x06, 0, 9, 1, ...glyphPointers(2)]],
    ]);
    const [table] = readTables(rom).fontTables;
    expect(table.address).toBe(0x100);
    expect(table.indices).toEqual([5, 6]);
  });

  describe("the list of fonts ends", () => {
    const table = [0x30, 0x31, 0x00, 7, 1, ...glyphPointers(2)];
    const toTable = (position: number) => [0x40, position, FIRST_PAGE];
    const countTables = (contents: RomContents) => readTables(makeRom(contents)).fontTables.length;

    test("where the graphics table begins", () => {
      const rom: RomContents = [
        ...oneFont,
        [0x39000, [0x91, 0x00, 0xff, 0x91, 0x06]],
        [0x39100, [...toTable(0x20), ...toTable(0x40), ...toTable(0x20)]],
        [0x40, table],
      ];
      expect(countTables(rom)).toBe(2);
    });

    test("where one of its tables begins", () => {
      const rom: RomContents = [
        ...oneFont,
        [0x39100, [...toTable(0x20), 0x91, 0x06, 0xff, ...table]],
      ];
      expect(countTables(rom)).toBe(2);
    });

    test("at a pointer to the fixed area without the page number of that area", () => {
      const rom: RomContents = [...oneFont, [0x39100, [...toTable(0x20), 0x91, 0x80, 0x00]]];
      expect(countTables(rom)).toBe(1);
    });

    test("with an empty table, but goes on after a table that can't be read", () => {
      const rom: RomContents = [
        ...oneFont,
        [0x39100, [...toTable(0x20), ...toTable(0x40), ...toTable(0x60), ...toTable(0x20)]],
        [0x40, [9, 8, 0x00, 7, 1]],
        [0x60, [0x00, 7, 1]],
      ];
      expect(countTables(rom)).toBe(3);
    });
  });

  test("throws for a ROM without the code or without fonts", () => {
    const [lookup] = oneFont.filter(([, bytes]) => bytes[0] === 0xbe);
    expect(() => readTables(makeRom([lookup]))).toThrow(/Could not determine/);
    expect(() => readTables(makeRom(oneFont.slice(0, 3)))).toThrow(/Could not read the font/);
  });
});

describe("FontTable", () => {
  const ranges = [0x10, 0x12, 0x20, 0x21, 0x00, 8, 1];
  const makeTable = (bytes: number[]) =>
    new FontTable(makeRom([[0x100, bytes]]), 0x100, FIRST_PAGE);

  test("knows its glyphs, height, length and pointers", () => {
    const table = makeTable([...ranges, ...glyphPointers(5)]);
    expect(table.indices).toEqual([0x10, 0x11, 0x12, 0x20, 0x21]);
    expect(table.glyphHeight).toBe(8);
    expect(table.byteLength).toBe(ranges.length + 2 * 5);
    expect(table.glyphPointerAddress(0x10)).toBe(0x107);
    expect(table.glyphPointerAddress(0x21)).toBe(0x107 + 2 * 4);
    expect(table.glyphAddress(0x11)).toBe(0x188);
  });

  test("allows one more number after the ranges, which has no glyph", () => {
    const table = makeTable([1, 2, 5, 0x00, 8, 1, ...glyphPointers(2)]);
    expect(table.indices).toEqual([1, 2]);
    expect(table.glyphAddress(1)).toBe(0x180);
    expect(table.byteLength).toBe(6 + 2 * 2);
  });

  test("ends at the first pointer that leads nowhere", () => {
    const table = makeTable([...ranges, ...glyphPointers(3), 0x00, 0x00]);
    expect(table.indices).toEqual([0x10, 0x11, 0x12]);
    expect(table.byteLength).toBe(ranges.length + 2 * 3);
  });

  test("ends where the first glyph starts", () => {
    const firstGlyph = 0x100 + ranges.length + 2 * 2;
    const pointer = [0x41, firstGlyph & 0xff];
    const table = makeTable([...ranges, ...pointer, ...pointer, ...pointer]);
    expect(table.indices).toEqual([0x10, 0x11]);
  });

  test("finds no glyphs in a table with a range that ends before it starts", () => {
    const table = makeTable([5, 6, 9, 8, 0, 8, 1, ...glyphPointers(4)]);
    expect(table.indices).toEqual([]);
    expect(table.isEmpty).toBe(false);
    expect(table.glyphAddress(5)).toBeUndefined();
  });

  test("is empty if there are no ranges", () => {
    expect(makeTable([0x00, 8, 1]).isEmpty).toBe(true);
  });
});
