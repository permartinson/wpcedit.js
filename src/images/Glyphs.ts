import { GlyphHeader } from "../decoding/GlyphHeader.js";
import { DMD_HEIGHT, DMD_WIDTH } from "../decoding/display.js";
import type { DmdImage } from "./DmdImage.js";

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
  planeAddress: (hi: number, lo: number) => number,
): GlyphInfo {
  const first = data[address];
  if (first > 0 && first <= DMD_WIDTH) {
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
  if (first == GlyphHeader.bicolorDirect) {
    return {
      address,
      pointerAddress,
      header: first,
      width,
      height,
      size: 5 + 2 * bytes,
      plane1Address: -1,
      offsets,
    };
  }
  if (first == GlyphHeader.bicolorIndirect) {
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
  return {
    address,
    pointerAddress,
    header: first,
    width,
    height,
    size: 5 + bytes,
    plane1Address: -1,
    offsets,
  };
}

/** Headers the encoder can write over: the ones the decoder knows. */
export const EDITABLE_HEADERS: readonly (number | null)[] = [
  null,
  GlyphHeader.monochrome,
  GlyphHeader.fd,
  GlyphHeader.bicolorIndirect,
  GlyphHeader.bicolorDirect,
];

/**
 * Encodes a glyph or sprite in the smallest form that holds it: without a
 * header when it has one plane and the table's height, otherwise with a
 * 0x00 header (0xFD if the glyph had that), or 0xFF for two planes. The
 * offsets of the old header are kept, and a glyph that had a header keeps
 * it if it still fits in the old glyph's place. Throws for an image the
 * ROM can't hold.
 */
export function encodeGlyph(
  image: DmdImage,
  tableHeight: number,
  old: GlyphInfo | null,
): Uint8Array {
  const { width, height } = image;
  if (width < 1 || width > DMD_WIDTH || height < 1 || height > DMD_HEIGHT) {
    throw new Error(
      `A glyph or sprite can be 1-128 pixels wide and 1-32 high, not ${width} x ${height}.`,
    );
  }
  if (image.mask !== null && image.mask.some((b) => b != 0)) {
    throw new Error("Fonts and sprites have no mask in the ROM, so the image can't have one.");
  }
  if (image.planes.length > 2) {
    throw new Error("A sprite has at most two planes.");
  }
  const rowBytes = Math.ceil(width / 8) * height;
  const plane = (i: number) => {
    const p = image.planes[i];
    if (p.length != rowBytes) {
      throw new Error(
        `Plane ${i} has ${p.length} bytes, but a ${width} x ${height} image has ${rowBytes}.`,
      );
    }
    return Array.from(p);
  };
  const [yOffset, xOffset] = old?.offsets ?? [0, 0];
  if (image.planes.length == 2) {
    return new Uint8Array([
      GlyphHeader.bicolorDirect,
      yOffset,
      xOffset,
      height,
      width,
      ...plane(1),
      ...plane(0),
    ]);
  }
  const headerByte = old?.header == GlyphHeader.fd ? GlyphHeader.fd : GlyphHeader.monochrome;
  const withHeader = [headerByte, yOffset, xOffset, height, width, ...plane(0)];
  if (height != tableHeight) {
    return new Uint8Array(withHeader);
  }
  const noHeader = [width, ...plane(0)];
  // Without a header is 4 bytes smaller. A glyph that had a header keeps
  // it if it still fits where the glyph is, so that fewer bytes change.
  if (old !== null && old.header !== null && withHeader.length <= old.size) {
    return new Uint8Array(withHeader);
  }
  return new Uint8Array(noHeader);
}
