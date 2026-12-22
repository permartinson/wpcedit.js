/**
 * The font and graphics tables, with made-up 256 KB ROMs. In a 256 KB ROM
 * the fixed WPC addresses 0x8000-0xFFFF are at ROM positions 0x38000-0x3FFFF.
 */
import { describe, expect, test } from "vitest";
import { RomData } from "../src/rom/RomData.js";
import { FontTable } from "../src/tables/FontTable.js";
import { followPointer, readTables } from "../src/tables/readTables.js";

const FIRST_PAGE = 0xf0;

function makeRom(contents: [position: number, bytes: number[]][]) {
  const data = new Uint8Array(0x40000);
  data[0] = FIRST_PAGE;
  for (const [position, bytes] of contents) {
    data.set(bytes, position);
  }
  const rom = new RomData();
  rom.setRom(data);
  return rom;
}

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
  const oneFont: [number, number[]][] = [
    [0x38000, fontLookup],
    [0x39000, [0x91, 0x00, 0xff, 0x92, 0x00]], // to the font list and the graphics table
    [0x39100, [0x40, 0x20, FIRST_PAGE]], // the font list, with one font
    [0x20, [0x30, 0x32, 0x00, 7, 1]],
  ];

  test("finds the tables through the code that looks up a font", () => {
    const { fontList, fontTables, graphics } = readTables(makeRom(oneFont));
    expect(fontList).toEqual({ address: 0x39100, pointerAddress: 0x39000, codeAddress: 0x38000 });
    expect(graphics).toEqual({ address: 0x39200, pointerAddress: 0x39003, codeAddress: 0x38000 });
    expect(fontTables.map((table) => table.indices)).toEqual([[0x30, 0x31, 0x32]]);
  });

  test("follows a second pointer in the page to a font table", () => {
    const rom = makeRom([...oneFont, [0x20, [0x41, 0x00, 0x00]], [0x100, [0x05, 0x06, 0, 9, 1]]]);
    const [table] = readTables(rom).fontTables;
    expect(table.address).toBe(0x100);
    expect(table.indices).toEqual([5, 6]);
  });

  test("throws for a ROM without the code or without fonts", () => {
    expect(() => readTables(makeRom([]))).toThrow(/Could not determine/);
    expect(() => readTables(makeRom(oneFont.slice(0, 3)))).toThrow(/Could not read the font/);
  });
});

describe("FontTable", () => {
  const ranges = [0x10, 0x12, 0x20, 0x21, 0x00, 8, 1];

  test("knows its glyphs, height, length and pointers", () => {
    const table = new FontTable(makeRom([[0x100, ranges]]), 0x100, FIRST_PAGE);
    expect(table.indices).toEqual([0x10, 0x11, 0x12, 0x20, 0x21]);
    expect(table.glyphHeight).toBe(8);
    expect(table.byteLength).toBe(ranges.length + 2 * 5);
    expect(table.glyphPointerAddress(0x10)).toBe(0x107);
    expect(table.glyphPointerAddress(0x21)).toBe(0x107 + 2 * 4);
  });

  test("finds no glyphs in a table with a range that ends before it starts", () => {
    const table = new FontTable(makeRom([[0x100, [5, 6, 9, 8, 0, 8, 1]]]), 0x100, FIRST_PAGE);
    expect(table.indices).toEqual([5, 6]);
    expect(table.glyphAddress(5)).toBeUndefined();
  });
});
