import { PlaneStatus } from "../decoding/PlaneStatus.js";
import type { Font } from "../images/Font.js";
import type { KnownArea, SpaceUse } from "../space/Space.js";
import type { StringTable } from "../strings/Strings.js";
import type { RomContext } from "./RomContext.js";
import type { RomData } from "./RomData.js";

/** The checksum, the delta and the 6809 vectors at the end of the ROM. */
const SYSTEM_LENGTH = 0x14;

/** The area of `length` bytes from `start`, or no area if there is nothing there. */
function area(start: number, length: number, use: SpaceUse): KnownArea[] {
  return start >= 0 && length > 0 ? [{ start, end: start + length, use }] : [];
}

/** The string tables, the pointers to them and their strings. */
export function stringAreas(rom: RomData, tables: readonly StringTable[]): KnownArea[] {
  return tables.flatMap((table) => [
    ...area(table.address, stringTableLength(rom, table.address), "stringTable"),
    ...area(table.pointerAddress, 3, "pointerList"),
    ...table.entries.flatMap((entry) => area(entry.address, entry.maxLength + 1, "string")),
  ]);
}

/** A string table has 2 bytes count, 1 byte entry width and the entries. */
function stringTableLength(rom: RomData, address: number): number {
  return 3 + rom.wordAt(address) * rom.byteAt(address + 2);
}

export function systemArea(rom: RomData): KnownArea[] {
  return area(rom.size - SYSTEM_LENGTH, SYSTEM_LENGTH, "system");
}

/** The graphics table and the full frame images it points to. */
export function fullFrameAreas(ctx: RomContext, count: number): KnownArea[] {
  const { decoder, ffData } = ctx;
  const areas = area(ffData.tableAddress, 3 * count, "graphicsTable");
  for (let index = 0; index < count; index++) {
    decoder.decodeFullFrameGraphic(index);
    const plane = ffData.planes.plane0;
    if (plane.status === PlaneStatus.valid) {
      areas.push(...area(plane.address, Math.max(plane.size, 1), "image"));
    }
  }
  return areas;
}

/** The font tables, the pointers to them and their glyphs. */
export function fontAreas(ctx: RomContext, fonts: readonly Font[]): KnownArea[] {
  return [
    ...area(ctx.fontList?.address ?? -1, 3 * fonts.length, "fontTable"),
    ...fonts.flatMap((font) => [
      ...area(font.address, ctx.fontTables[font.index].byteLength, "fontTable"),
      ...font.indices.flatMap((index) => glyphAreas(font, index)),
    ]),
  ];
}

function glyphAreas(font: Font, index: number): KnownArea[] {
  const info = font.info(index);
  if (info === null || font.glyph(index) === null) {
    return [];
  }
  // A plane 1 of its own has the same length as plane 0, which follows a 7-byte header.
  return [
    ...area(info.address, info.size, "font"),
    ...area(info.plane1Address, info.size - 7, "font"),
  ];
}
