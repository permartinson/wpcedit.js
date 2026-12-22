import { PlaneStatus } from "../decoding/PlaneStatus.js";
import type { RomContext } from "../rom/RomContext.js";
import { DmdImage } from "./DmdImage.js";
import { readGlyphLayout } from "./Glyphs.js";
import type { GlyphInfo } from "./Glyphs.js";
import type { GlyphUsage, ImageEditor } from "./ImageEdits.js";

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
    private readonly editor: ImageEditor | null = null,
  ) {}

  private get edits(): ImageEditor {
    if (this.editor === null) {
      throw new Error("This table can't be changed.");
    }
    return this.editor;
  }

  /**
   * All glyphs, in all font and sprite tables, that point to the same data
   * as the glyph at the index, including itself. `edit()` changes all of them.
   */
  public usages(index: number): GlyphUsage[] {
    return this.edits.glyphUsages(this.index, index);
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
    return this.edits.editGlyph(this.index, index, image);
  }

  /**
   * Writes a new glyph or sprite in free space in the page of the table
   * (glyph pointers are 2 bytes, so the glyph must be in the same page),
   * and returns its ROM position, for `move()`. A marker and a 0x00 are
   * written as for full frame images. Throws if there is no room.
   */
  public add(image: DmdImage): number {
    return this.edits.addGlyph(this.index, image);
  }

  /**
   * Points the glyph at the index to other glyph data in the same page, by
   * changing its 2-byte pointer. `address` must be where a glyph starts:
   * one the library has known since the ROM was loaded, or one from `add()`.
   */
  public move(index: number, address: number) {
    this.edits.moveGlyph(this.index, index, address);
  }

  /**
   * The glyph (or sprite) at the index, or null if it isn't in the table or
   * can't be decoded. Bi-color sprites have two planes. mask, xor and
   * xorFlags are always null, since fonts and sprites have no such data.
   */
  public glyph(index: number): DmdImage | null {
    if (!this.indices.includes(index)) {
      return null;
    }
    const vs = this.ctx.vsData;
    vs.currentTableIndex = this.index;
    vs.currentImageIndex = index;
    vs.currentImageXShift = 0;
    vs.currentImageYShift = 0;
    this.ctx.decoder.decodeVariableSizedImageData();
    const { plane0, plane1 } = vs.planes;
    if (plane0.status != PlaneStatus.valid) {
      return null;
    }
    const planes = [plane0.data.slice()];
    if (plane1.status == PlaneStatus.valid) {
      planes.push(plane1.data.slice());
    }
    return new DmdImage({
      width: vs.currentImageXSize,
      height: vs.currentImageYSize,
      planes,
      // Fonts and sprites have no mask or XOR data in the ROM, so mask,
      // xor and xorFlags are null.
      encoding: plane0.encoding,
      address: vs.address,
    });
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
    const { parser, rom } = this.ctx;
    const pointerAddress = parser.getPointerAddressOfVariableSizedImageIndex(this.index, index);
    const address = parser.getROMAddressOfVariableSizedImageIndex(this.index, index);
    const metadata = parser.getVariableSizedImageTableMetadata(this.index);
    const table = parser.extractWPCAddrAndPageOfImageTable(this.index);
    if (pointerAddress === null || address === null || metadata === null || table === null) {
      return null;
    }
    return readGlyphLayout(
      rom.data,
      address,
      pointerAddress,
      metadata.height,
      (hi, lo) => parser.getROMAddressFrom3ByteWPCAddrPage(hi, lo, table.page) ?? -1,
    );
  }

  /** Goes through the glyphs in the table, with their indices. */
  public *[Symbol.iterator](): IterableIterator<[number, DmdImage | null]> {
    for (const index of this.indices) {
      yield [index, this.glyph(index)];
    }
  }
}
