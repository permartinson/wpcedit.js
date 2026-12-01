import { ImageCodes, WPC } from "../resources/Constants.js";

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

/**
 * The number of rows stored for an image of this height. (For images
 * taller than the display, the decoder reads past them, see the NOTE in
 * decodeVariableSizedImageToBits; the next glyph starts after `height` rows.)
 */
function rowsRead(height: number): number {
  return height;
}

/**
 * How the glyph at `address` is stored. `tableHeight` is the height from
 * the table, for glyphs without a header. `planeAddress` turns the 2-byte
 * pointer of a 0xFE header into a ROM position.
 */
export function readGlyphLayout(
  data: Uint8Array,
  address: number,
  pointerAddress: number,
  tableHeight: number,
  planeAddress: (hi: number, lo: number) => number
): GlyphInfo {
  const first = data[address];
  if (first > 0 && first <= WPC.DmdCols) {
    const width = first;
    const bytes = Math.ceil(width / 8) * rowsRead(tableHeight);
    return {
      address,
      pointerAddress,
      header: null,
      width,
      height: tableHeight,
      size: 1 + bytes,
      plane1Address: -1,
      offsets: [0, 0],
    };
  }
  const height = data[address + 3];
  const width = data[address + 4];
  const bytes = Math.ceil(width / 8) * rowsRead(height);
  const offsets: [number, number] = [data[address + 1], data[address + 2]];
  if (first == ImageCodes.BicolorDirect) {
    return { address, pointerAddress, header: first, width, height, size: 5 + 2 * bytes, plane1Address: -1, offsets };
  }
  if (first == ImageCodes.BicolorIndirect) {
    return {
      address,
      pointerAddress,
      header: first,
      width,
      height,
      size: 7 + bytes,
      plane1Address: planeAddress(data[address + 5], data[address + 6]),
      offsets,
    };
  }
  return { address, pointerAddress, header: first, width, height, size: 5 + bytes, plane1Address: -1, offsets };
}
