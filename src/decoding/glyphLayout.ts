import type { FontTable } from "../tables/FontTable.js";
import { DMD_HEIGHT, DMD_WIDTH } from "./display.js";
import { GlyphHeader } from "./GlyphHeader.js";

/** The header byte, two offsets, the height and the width. */
const HEADER_LENGTH = 5;
const PLANE_POINTER_LENGTH = 2;

/**
 * Where a glyph (a character in a font, or a sprite) is in the ROM, and how
 * it is stored. Glyphs are not compressed: a small header and the rows of
 * the image, `Math.ceil(width / 8)` bytes per row.
 *
 * - No header: the first byte is the width (1-128), and the height is the
 *   height of the table.
 * - 0x00 (and 0xFD, which is read the same way): header byte, two offsets,
 *   height and width, then the rows.
 * - 0xFF: the same header, then plane 1 and plane 0 (a bi-color sprite).
 * - 0xFE: the same header, a 2-byte pointer to plane 1 (in the same page),
 *   then plane 0.
 */
export interface GlyphInfo {
  /** The ROM position of the glyph. */
  readonly address: number;
  /** The ROM position of the 2-byte pointer to the glyph in its table. */
  readonly pointerAddress: number;
  /** The header byte (0x00, 0xFD, 0xFE, 0xFF or another one), or null for none. */
  readonly header: number | null;
  readonly width: number;
  readonly height: number;
  /** The number of bytes from `address`. */
  readonly size: number;
  /** For header 0xFE: the ROM position of plane 1, otherwise -1. */
  readonly plane1Address: number;
  /** The two offset bytes of the header (vertical, horizontal), or [0, 0]. */
  readonly offsets: readonly [number, number];
}

/** How a glyph in a table is stored, or undefined if it can't be found. */
export function readGlyphLayout(
  rom: Uint8Array,
  table: FontTable,
  index: number,
): GlyphInfo | undefined {
  const pointerAddress = table.glyphPointerAddress(index);
  const address = table.glyphAddress(index);
  if (pointerAddress === undefined || address === undefined) {
    return undefined;
  }
  const common = { address, pointerAddress, plane1Address: -1 };
  const first = rom[address];
  if (first > 0 && first <= DMD_WIDTH) {
    const height = table.glyphHeight;
    const size = 1 + planeLength(first, height);
    return { ...common, header: null, width: first, height, size, offsets: [0, 0] };
  }
  const [header, yOffset, xOffset, height, width] = rom.subarray(address, address + HEADER_LENGTH);
  const layout = { ...common, header, width, height, offsets: [yOffset, xOffset] as const };
  const plane = planeLength(width, height);
  switch (header) {
    case GlyphHeader.bicolorDirect:
      return { ...layout, size: HEADER_LENGTH + 2 * plane };
    case GlyphHeader.bicolorIndirect:
      return {
        ...layout,
        size: HEADER_LENGTH + PLANE_POINTER_LENGTH + plane,
        plane1Address: table.followPointer(address + HEADER_LENGTH) ?? -1,
      };
    default:
      return { ...layout, size: HEADER_LENGTH + plane };
  }
}

function planeLength(width: number, height: number): number {
  return Math.ceil(width / 8) * height;
}

/** The planes of a glyph, or undefined if it goes on past the end of the ROM. */
export function decodeGlyphPlanes(rom: Uint8Array, glyph: GlyphInfo): Uint8Array[] | undefined {
  const plane = planeLength(glyph.width, glyph.height);
  // For images taller than the display, the rows that don't fit are skipped once more.
  const reserve = planeLength(glyph.width, Math.max(glyph.height - DMD_HEIGHT, 0));
  const read = (start: number) =>
    start >= 0 && start < rom.length - 1 && start + plane + reserve <= rom.length - 1
      ? rom.slice(start, start + plane)
      : undefined;
  const start = glyph.address + HEADER_LENGTH;
  switch (glyph.header) {
    case null:
      return existing([read(glyph.address + 1)]);
    case GlyphHeader.bicolorDirect:
      return existing([read(start + plane + reserve), read(start)]);
    case GlyphHeader.bicolorIndirect:
      return glyph.plane1Address < 0
        ? undefined
        : existing([read(start + PLANE_POINTER_LENGTH), read(glyph.plane1Address)]);
    default:
      return existing([read(start)]);
  }
}

/** The planes up to the first one that is missing. Undefined if plane 0 is. */
function existing(planes: (Uint8Array | undefined)[]): Uint8Array[] | undefined {
  const [plane0, plane1] = planes;
  if (plane0 === undefined) {
    return undefined;
  }
  return plane1 === undefined ? [plane0] : [plane0, plane1];
}
