import type { GameDirectory } from "../game/directory.js";
import type { Font } from "../images/Font.js";
import type { KnownArea, SpaceUse } from "../space/SpaceArea.js";
import type { StringTable } from "../strings/StringTable.js";
import type { RomContext } from "./RomContext.js";
import type { RomData } from "./RomData.js";
import { readTableLayout } from "../tables/romTable.js";

/** The checksum, the delta and the 6809 vectors at the end of the ROM. */
const SYSTEM_LENGTH = 0x14;

/** The area of `length` bytes from `start`, or no area if there is nothing there. */
function area(start: number, length: number, use: SpaceUse): KnownArea[] {
  return start >= 0 && length > 0 ? [{ start, end: start + length, use }] : [];
}

/** The string tables, the pointers to them and their strings. */
export function stringAreas(rom: RomData, tables: readonly StringTable[]): KnownArea[] {
  return tables.flatMap((table) => [
    ...tableArea(rom, table.address, "stringTable"),
    ...area(table.pointerAddress, 3, "pointerList"),
    ...table.entries.flatMap((entry) => area(entry.address, entry.maxLength + 1, "string")),
  ]);
}

function tableArea(rom: RomData, address: number, use: SpaceUse): KnownArea[] {
  return area(address, readTableLayout(rom, address).end - address, use);
}

/** The table of scores. */
export function scoreAreas(rom: RomData, directory: GameDirectory | undefined): KnownArea[] {
  return directory ? tableArea(rom, directory.scores.start, "scoreTable") : [];
}

export function systemArea(rom: RomData): KnownArea[] {
  return area(rom.size - SYSTEM_LENGTH, SYSTEM_LENGTH, "system");
}

/** The graphics table and the full frame images it points to. */
export function fullFrameAreas(ctx: RomContext, count: number): KnownArea[] {
  const areas = area(ctx.graphics?.address ?? -1, 3 * count, "graphicsTable");
  for (let index = 0; index < count; index++) {
    const image = ctx.decodeFullFrame(index);
    if (image) {
      areas.push(...area(image.address, image.size, "image"));
    }
  }
  return areas;
}

/** The font tables, the pointers to them and their glyphs. */
export function fontAreas(ctx: RomContext, fonts: readonly Font[]): KnownArea[] {
  return [
    ...area(ctx.fontList?.address ?? -1, 3 * fonts.length, "fontTable"),
    ...area(ctx.afterFontTables ?? -1, 2, "fontTable"),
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
