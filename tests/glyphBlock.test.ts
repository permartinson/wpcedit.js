/**
 * A font table with new glyphs, as it is put together before it is written:
 * the bytes of the table, and where its glyphs and their planes are.
 */
import { describe, expect, test } from "vitest";
import { decodeGlyphPlanes, readGlyphLayout } from "../src/decoding/glyphLayout.js";
import { encodeFontTable, fontTableLength } from "../src/encoding/encodeFontTable.js";
import { GlyphBlock } from "../src/images/GlyphBlock.js";
import type { RomData } from "../src/rom/RomData.js";
import { FontTable } from "../src/tables/FontTable.js";
import { FIRST_PAGE, makeRom } from "./helpers/madeUpRom.js";
import type { RomContents } from "./helpers/madeUpRom.js";

const TABLE = 0x100;
const FIXED_GLYPH = 0x38010;
const NEW_PLACE = 0x4000 + 0x200;

/** Glyphs 0x20 (no header), 0x41 (0xFE, with its second plane further on) and 0x42 (in the fixed area). */
const contents: RomContents = [
  [TABLE, [0x20, 0x20, 0x41, 0x42, 0x00, 2, 1, 0x41, 0x40, 0x41, 0x50, 0x80, 0x10]],
  [0x140, [3, 0x05, 0x02]],
  [0x150, [0xfe, 4, 5, 2, 8, 0x41, 0x80, 0x11, 0x22]],
  [0x180, [0x33, 0x44]],
  [FIXED_GLYPH, [8, 0x55, 0x66]],
];

/** The numbers of a table's glyphs, with their planes. */
function planesOf(rom: RomData, table: FontTable) {
  return table.indices.map((index) => {
    const info = readGlyphLayout(rom.data, table, index);
    return [index, info && decodeGlyphPlanes(rom.data, info)?.map((plane) => [...plane])];
  });
}

const allPlanes = [
  [0x20, [[0x05, 0x02]]],
  [
    0x41,
    [
      [0x11, 0x22],
      [0x33, 0x44],
    ],
  ],
  [0x42, [[0x55, 0x66]]],
  [0xc5, [[0x77, 0x08]]],
];

/** Adds glyph 0xC5, and copies the glyphs in the page of the table if it is moved. */
function makeBlock(rom: RomData, isMoved: boolean) {
  const table = new FontTable(rom, TABLE, FIRST_PAGE);
  const block = new GlyphBlock(rom, table);
  block.addGlyph(0xc5, new Uint8Array([8, 0x77, 0x08]));
  for (const index of table.indices) {
    const info = readGlyphLayout(rom.data, table, index);
    if (info !== undefined) {
      if (isMoved && !rom.addresses.isFixed(info.address)) {
        block.copyGlyph(index, info);
      } else {
        block.keepGlyph(index, info);
      }
    }
  }
  return block;
}

describe("a font table that is written", () => {
  test("has the numbers as ranges, the old height and spacing, and the addresses", () => {
    const old = new FontTable(makeRom(contents), TABLE, FIRST_PAGE);
    const entries = [
      { index: 0x20, address: 0x4140 },
      { index: 0x41, address: 0x4150 },
      { index: 0x42, address: 0x8010 },
      { index: 0x43, address: 0x4160 },
    ];
    const bytes = encodeFontTable(entries, old);
    expect(bytes.slice(0, 7)).toEqual([0x20, 0x20, 0x41, 0x43, 0x00, 2, 1]);
    expect(bytes.slice(7)).toEqual([0x41, 0x40, 0x41, 0x50, 0x80, 0x10, 0x41, 0x60]);
    expect(fontTableLength([0x20, 0x41, 0x42, 0x43], old)).toBe(bytes.length);
  });
});

describe("a font table with new glyphs", () => {
  test("in the same page uses the old glyphs where they are", () => {
    const rom = makeRom(contents);
    const block = makeBlock(rom, false);
    const bytes = block.bytesAt(0x300);
    expect(bytes.length).toBe(block.length);
    // 3 ranges, 0x00, the height and the spacing, 4 addresses, the new glyph and the 0x00 at the end.
    expect(block.length).toBe(6 + 3 + 8 + 3 + 1);
    rom.data.set(bytes, 0x300);
    expect(planesOf(rom, new FontTable(rom, 0x300, FIRST_PAGE))).toEqual(allPlanes);
  });

  test("in another page has copies of the glyphs and their planes, but not of those in the fixed area", () => {
    const rom = makeRom(contents);
    const block = makeBlock(rom, true);
    rom.data.set(block.bytesAt(NEW_PLACE), NEW_PLACE);
    // What is left in the old page isn't used.
    rom.data.fill(0xff, TABLE, 0x200);
    const table = new FontTable(rom, NEW_PLACE, FIRST_PAGE + 1);
    expect(planesOf(rom, table)).toEqual(allPlanes);
    expect(table.glyphAddress(0x42)).toBe(FIXED_GLYPH);
    expect(readGlyphLayout(rom.data, table, 0x41)?.offsets).toEqual([4, 5]);
  });

  test("has data that several glyphs share only once", () => {
    const rom = makeRom(contents);
    const one = makeBlock(rom, true);
    const two = makeBlock(rom, true);
    two.addGlyph(0xc6, new Uint8Array([8, 0x77, 0x08]));
    // Only the address of the glyph is new, since 0xC5-0xC6 is one range.
    expect(two.length).toBe(one.length + 2);
  });
});
