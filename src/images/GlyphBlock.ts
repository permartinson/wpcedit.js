import type { GlyphInfo } from "../decoding/glyphLayout.js";
import { HEADER_LENGTH } from "../decoding/glyphLayout.js";
import { GlyphHeader } from "../decoding/GlyphHeader.js";
import { encodeFontTable, fontTableLength } from "../encoding/encodeFontTable.js";
import type { RomData } from "../rom/RomData.js";
import { endWithZero } from "../space/marker.js";
import type { FontTable } from "../tables/FontTable.js";

const PLANE_POINTER_LENGTH = 2;

/** Bytes that are written after the table. */
interface Piece {
  /** The distance from the end of the table. */
  readonly offset: number;
  readonly bytes: Uint8Array;
}

/**
 * A new font table and the glyphs that are written right after it, put
 * together before it is known where in the ROM they go.
 */
export class GlyphBlock {
  /** The glyph of each number: where it already is in the ROM, or a piece of this block. */
  private readonly glyphs = new Map<number, number | Piece>();
  /** In the order they are written. */
  private readonly pieces = new Map<string, Piece>();
  /** The copied glyphs that have a pointer to their second plane, and the copy of the plane. */
  private readonly planes = new Map<Piece, Piece>();
  private piecesLength = 0;

  constructor(
    private readonly rom: RomData,
    private readonly oldTable: FontTable,
  ) {}

  /** The number of bytes, with the 0x00 that added data ends with. */
  public get length(): number {
    return this.bytesAt(0).length;
  }

  /** Lets the table point to a glyph where it already is. */
  public keepGlyph(index: number, { address }: GlyphInfo) {
    this.glyphs.set(index, address);
  }

  /** Puts a new glyph in the block. */
  public addGlyph(index: number, bytes: Uint8Array) {
    this.glyphs.set(index, this.piece(`new ${bytes.join()}`, bytes));
  }

  /** Puts a copy of a glyph in the block, and of its second plane if that is somewhere else. */
  public copyGlyph(index: number, { address, size, header, plane1Address }: GlyphInfo) {
    const glyph = this.copy(address, size);
    this.glyphs.set(index, glyph);
    if (header === GlyphHeader.bicolorIndirect && !this.rom.addresses.isFixed(plane1Address)) {
      const plane = this.copy(plane1Address, size - HEADER_LENGTH - PLANE_POINTER_LENGTH);
      this.planes.set(glyph, plane);
    }
  }

  private copy(address: number, size: number): Piece {
    return this.piece(`${address} ${size}`, this.rom.data.slice(address, address + size));
  }

  /** Data that several glyphs share is only written once. */
  private piece(key: string, bytes: Uint8Array): Piece {
    const known = this.pieces.get(key);
    if (known !== undefined) {
      return known;
    }
    const piece = { offset: this.piecesLength, bytes };
    this.pieces.set(key, piece);
    this.piecesLength += bytes.length;
    return piece;
  }

  /** The bytes for a position in the ROM, which the addresses in them depend on. */
  public bytesAt(position: number): Uint8Array {
    const { addresses } = this.rom;
    const glyphs = [...this.glyphs].sort(([a], [b]) => a - b);
    const indices = glyphs.map(([index]) => index);
    const start = fontTableLength(indices, this.oldTable);
    const addressOf = (place: number | Piece) =>
      addresses.toPointer(typeof place === "number" ? place : position + start + place.offset)
        .address;
    const entries = glyphs.map(([index, place]) => ({ index, address: addressOf(place) }));
    const bytes = new Uint8Array(start + this.piecesLength);
    bytes.set(encodeFontTable(entries, this.oldTable));
    for (const piece of this.pieces.values()) {
      bytes.set(piece.bytes, start + piece.offset);
    }
    for (const [glyph, plane] of this.planes) {
      const address = addressOf(plane);
      bytes.set([address >> 8, address & 0xff], start + glyph.offset + HEADER_LENGTH);
    }
    return endWithZero(bytes);
  }
}
