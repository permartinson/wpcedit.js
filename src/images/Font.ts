import { decodeGlyphPlanes, readGlyphLayout } from "../decoding/glyphLayout.js";
import type { GlyphInfo } from "../decoding/glyphLayout.js";
import type { RomContext } from "../rom/RomContext.js";
import { DmdImage } from "./DmdImage.js";
import type { GlyphEditor, GlyphUsage } from "./GlyphEditor.js";
import type { GlyphAddition, NewGlyph } from "./GlyphPlanner.js";

/** The `encoding` of a glyph, since glyphs have a header instead. */
const NO_ENCODING = 255;

/** A font or sprite table in a ROM. */
export class Font {
  constructor(
    private readonly ctx: RomContext,
    /** The index of the table. */
    public readonly index: number,
    /** The glyph indices that the table holds. */
    public readonly indices: readonly number[],
    /** The ROM address of the table, or -1. */
    public readonly address: number,
    /** The ROM position of the 3-byte pointer to the table in the list of tables (`rom.fontTable`). */
    public readonly pointerAddress: number,
    private readonly editor: GlyphEditor,
  ) {}

  /**
   * All glyphs, in all font and sprite tables, that point to the same data
   * as the glyph at the index, including itself. `edit()` changes all of them.
   */
  public usages(index: number): GlyphUsage[] {
    return this.editor.usages(this.index, index);
  }

  /**
   * Writes a new glyph or sprite where the glyph at the index is. It is
   * stored without a header if it has one plane and the table's height,
   * otherwise with a 0x00 header (0xFF for two planes); a glyph that had a
   * header keeps it if it fits. The width and the height can change (at
   * most 128 x 32). Every glyph that shares the data changes too, and is
   * returned. Throws, and changes nothing, if it doesn't fit (use `add()`
   * and `move()`), the glyph has an unknown header, the image has a mask,
   * or bytes of anything else the library knows would change.
   */
  public edit(index: number, image: DmdImage): GlyphUsage[] {
    return this.editor.edit(this.index, index, image);
  }

  /**
   * Writes a new glyph or sprite in free space in the page of the table
   * (glyph pointers are 2 bytes, so the glyph must be in the same page),
   * and returns its ROM position, for `move()`. A marker and a 0x00 are
   * written as for full frame images. Throws if there is no room.
   */
  public add(image: DmdImage): number {
    return this.editor.add(this.index, image);
  }

  /**
   * Points the glyph at the index to other glyph data in the same page, by
   * changing its 2-byte pointer. `address` must be where a glyph starts:
   * one the library has known since the ROM was loaded, or one from `add()`.
   */
  public move(index: number, address: number) {
    this.editor.move(this.index, index, address);
  }

  /**
   * Finds out if glyphs with new numbers can be added to the table, and
   * where it would go then, without changing anything. The game reads a
   * table and its glyphs from one page, so a table with no room for the new
   * glyphs in its page has to be moved, with copies of all its glyphs, to
   * one that has. Throws a `WpcEditError` if the glyphs can't be added:
   *
   * - `invalid-index`: a number is taken, lower than the first glyph's (the
   *   glyph the game shows for the numbers that are missing) or above 255,
   * - `too-many-glyphs`: the game can't use more than 128 glyphs in a table,
   * - `no-free-space`: no page has room,
   * - `invalid-address`: the game finds the table through a second pointer,
   *   as some sprite tables.
   */
  public planGlyphs(glyphs: readonly NewGlyph[]): GlyphAddition {
    return this.editor.planGlyphs(this.index, glyphs);
  }

  /**
   * Adds glyphs with new numbers (character codes) to the table, so that
   * the game can show them in its texts. Writes a new table and the glyphs
   * in free space, in the page of the table if there is room and otherwise
   * in another page together with copies of the old glyphs, and changes the
   * pointer in the list of tables. The old table stays, unused. Each call
   * writes a whole table, so add all glyphs in one call.
   *
   * A glyph should have the height of the table (that of its other glyphs):
   * the game doesn't draw a taller one that sticks out above the display.
   * Returns where the table went. Throws as `planGlyphs()`, and changes
   * nothing, if it isn't possible or if anything else would change.
   */
  public addGlyphs(glyphs: readonly NewGlyph[]): GlyphAddition {
    return this.editor.addGlyphs(this.index, glyphs);
  }

  /**
   * The glyph (or sprite) at the index, or null if it isn't in the table or
   * can't be decoded. Bi-color sprites have two planes. mask, xor and
   * xorFlags are always null, since fonts and sprites have no such data.
   */
  public glyph(index: number): DmdImage | null {
    const info = this.info(index);
    const planes = info && decodeGlyphPlanes(this.ctx.rom.data, info);
    if (!info || !planes) {
      return null;
    }
    const { width, height, address } = info;
    return new DmdImage({ width, height, planes, encoding: NO_ENCODING, address });
  }

  /**
   * Where the glyph at the index is in the ROM and how it is stored: its
   * header, size in bytes and the place of its pointer. Null if it isn't
   * in the table.
   */
  public info(index: number): GlyphInfo | null {
    if (!this.indices.includes(index)) {
      return null;
    }
    return readGlyphLayout(this.ctx.rom.data, this.ctx.fontTables[this.index], index) ?? null;
  }

  /** Goes through the glyphs in the table, with their indices. */
  public *[Symbol.iterator](): IterableIterator<[number, DmdImage | null]> {
    for (const index of this.indices) {
      yield [index, this.glyph(index)];
    }
  }
}
