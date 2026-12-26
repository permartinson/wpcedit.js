import { EDITABLE_HEADERS, encodeGlyph } from "../encoding/encodeGlyph.js";
import { hex } from "../rom/hex.js";
import type { RomWrite } from "../rom/RomData.js";
import { WpcEditError } from "../WpcEditError.js";
import type { DmdImage } from "./DmdImage.js";
import type { Font } from "./Font.js";
import { GlyphBlock } from "./GlyphBlock.js";
import type { ImageHost } from "./ImageWriter.js";

/** A glyph to add to a font, and the number (the character code) that it gets. */
export interface NewGlyph {
  readonly index: number;
  readonly image: DmdImage;
}

/** Where a font table goes when glyphs are added to it. */
export interface GlyphAddition {
  /** The tables in `rom.fonts` that get the glyphs: more than one if the game lists a table twice. */
  readonly fonts: readonly number[];
  /** The page (ROM position / 0x4000) that the table is in afterwards. */
  readonly page: number;
  /** True if there is no room in the page of the table, so that all its glyphs go to another page. */
  readonly isMoved: boolean;
  /** The number of bytes of free space that are used. */
  readonly byteLength: number;
}

/** A table with new glyphs, before it is written. */
export interface PlacedTable {
  readonly addition: GlyphAddition;
  readonly tableAddress: number;
  readonly write: RomWrite;
}

/** The game counts the glyphs in a table with one byte, for addresses of 2 bytes each. */
const MOST_GLYPHS = 128;
const HIGHEST_INDEX = 0xff;

/** Finds out where a font table can go when glyphs with new numbers are added to it. */
export class GlyphPlanner {
  constructor(private readonly host: ImageHost) {}

  /** Finds room in the page of the table, or else in the page with the least room that is enough. */
  public place(index: number, glyphs: readonly NewGlyph[]): PlacedTable {
    const font = this.checkedFont(index, glyphs);
    const { addresses } = this.host.ctx.rom;
    const ownPage = addresses.pageOf(font.address);
    if (!addresses.isFixed(font.address)) {
      const placed = this.placeIn(font, this.makeBlock(font, glyphs, false), ownPage);
      if (placed !== undefined) {
        return placed;
      }
    }
    const block = this.makeBlock(font, glyphs, true);
    for (const page of this.pagesByRoom().filter((other) => other !== ownPage)) {
      const placed = this.placeIn(font, block, page);
      if (placed !== undefined) {
        return placed;
      }
    }
    throw new WpcEditError(
      "no-free-space",
      `There is no page with free space for ${block.length} bytes, which table ${index} needs with the new glyphs.`,
    );
  }

  private placeIn(font: Font, block: GlyphBlock, page: number): PlacedTable | undefined {
    const { space, ctx } = this.host;
    const placement = space.place(new Uint8Array(block.length), page);
    if (placement === undefined) {
      return undefined;
    }
    const { address: tableAddress, write } = placement;
    const bytes = block.bytesAt(tableAddress);
    space.refuseMarker(bytes, tableAddress);
    write.bytes.set(bytes, tableAddress - write.address);
    const fonts = this.host.fonts().filter(({ address }) => address === font.address);
    return {
      tableAddress,
      write,
      addition: {
        fonts: fonts.map(({ index }) => index),
        page,
        isMoved: page !== ctx.rom.addresses.pageOf(font.address),
        byteLength: write.bytes.length,
      },
    };
  }

  /** The banked pages with free space, the one with the least first. */
  private pagesByRoom(): number[] {
    const { space, ctx } = this.host;
    const rooms = new Map<number, number>();
    for (const { start, end } of space.free()) {
      const page = ctx.rom.addresses.pageOf(start);
      rooms.set(page, Math.max(rooms.get(page) ?? 0, end - start));
    }
    return [...rooms].sort(([, a], [, b]) => a - b).map(([page]) => page);
  }

  /** @param copies If the old glyphs go with the table. Those in the fixed area never have to. */
  private makeBlock(font: Font, glyphs: readonly NewGlyph[], copies: boolean): GlyphBlock {
    const { rom } = this.host.ctx;
    const table = this.host.ctx.fontTables[font.index];
    const block = new GlyphBlock(rom, table);
    for (const index of font.indices) {
      const info = font.info(index);
      if (info !== null && (!copies || rom.addresses.isFixed(info.address))) {
        block.keepGlyph(index, info);
        continue;
      }
      if (info === null || !EDITABLE_HEADERS.includes(info.header) || font.glyph(index) === null) {
        throw new WpcEditError(
          "unknown-header",
          `Table ${font.index} has no room in its page, and can't be moved since the library can't read its glyph ${index}.`,
        );
      }
      block.copyGlyph(index, info);
    }
    for (const { index, image } of glyphs) {
      block.addGlyph(index, encodeGlyph(image, table.glyphHeight, null));
    }
    return block;
  }

  private checkedFont(index: number, glyphs: readonly NewGlyph[]): Font {
    const font = this.host.fonts()[index];
    if (font === undefined || font.indices.length === 0) {
      throw new WpcEditError("not-found", `There is no font or sprite table ${index} with glyphs.`);
    }
    this.checkPointer(font);
    this.checkIndices(font, glyphs);
    return font;
  }

  /**
   * Some sprite tables are found through a second pointer. The code that
   * uses them isn't the code that draws text, and can read them in another way.
   */
  private checkPointer({ index, address, pointerAddress }: Font) {
    const { rom } = this.host.ctx;
    const target = rom.addresses.toPosition(
      rom.wordAt(pointerAddress),
      rom.byteAt(pointerAddress + 2),
    );
    if (target !== address) {
      throw new WpcEditError(
        "invalid-address",
        `Table ${index} is found through a second pointer at ${hex(target ?? pointerAddress)}, so glyphs can't be added to it.`,
      );
    }
  }

  private checkIndices(font: Font, glyphs: readonly NewGlyph[]) {
    const [first] = font.indices;
    const used = new Set(font.indices);
    if (glyphs.length === 0) {
      throw new WpcEditError("invalid-index", "There are no glyphs to add.");
    }
    for (const { index } of glyphs) {
      if (!Number.isInteger(index) || index < first || index > HIGHEST_INDEX) {
        // The game shows the first glyph for a number that isn't in the table.
        throw new WpcEditError(
          "invalid-index",
          `A new glyph in table ${font.index} must have a number from ${first}, its first glyph, to ${HIGHEST_INDEX}, not ${index}.`,
        );
      }
      if (used.has(index)) {
        throw new WpcEditError(
          "invalid-index",
          `Table ${font.index} already has a glyph ${index}. Use edit(), or add() and move().`,
        );
      }
      used.add(index);
    }
    if (used.size > MOST_GLYPHS) {
      throw new WpcEditError(
        "too-many-glyphs",
        `Table ${font.index} would have ${used.size} glyphs, but the game can only use ${MOST_GLYPHS}.`,
      );
    }
  }
}
