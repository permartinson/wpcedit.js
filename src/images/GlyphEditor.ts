import type { GlyphInfo } from "../decoding/glyphLayout.js";
import { EDITABLE_HEADERS, encodeGlyph } from "../encoding/encodeGlyph.js";
import { hex } from "../rom/hex.js";
import type { DmdImage } from "./DmdImage.js";
import type { Font } from "./Font.js";
import { GlyphAdder } from "./GlyphAdder.js";
import { GlyphPlanner } from "./GlyphPlanner.js";
import type { GlyphAddition, NewGlyph } from "./GlyphPlanner.js";
import type { ImageHost, ImageWriter } from "./ImageWriter.js";
import { samePlanes } from "./pixels.js";
import { WpcEditError } from "../WpcEditError.js";

/** A glyph in a font or sprite table: the table's index and the glyph's. */
export interface GlyphUsage {
  readonly font: number;
  readonly index: number;
}

/** Changes glyphs in the font and sprite tables. The methods are described in `Font`. */
export class GlyphEditor {
  private readonly planner: GlyphPlanner;
  private readonly adder: GlyphAdder;

  constructor(
    private readonly host: ImageHost,
    private readonly writer: ImageWriter,
  ) {
    this.planner = new GlyphPlanner(host);
    this.adder = new GlyphAdder(host, writer, this.planner);
  }

  public usages(font: number, index: number): GlyphUsage[] {
    const address = this.font(font).info(index)?.address;
    if (address === undefined) {
      return [];
    }
    return this.host
      .fonts()
      .flatMap((table) =>
        table.indices
          .filter((other) => table.info(other)?.address === address)
          .map((other) => ({ font: table.index, index: other })),
      );
  }

  public edit(font: number, index: number, image: DmdImage): GlyphUsage[] {
    const { rooms } = this.writer.known;
    const info = this.require(font, index);
    if (info.header !== null && !EDITABLE_HEADERS.includes(info.header)) {
      throw new WpcEditError(
        "unknown-header",
        `Glyph ${index} in table ${font} has an unknown header (${hex(info.header)}), so it can't be changed.`,
      );
    }
    const { address } = info;
    const bytes = encodeGlyph(image, this.tableHeight(font), info);
    const room = Math.max(info.size, rooms.get(address) ?? 0);
    if (bytes.length > room) {
      throw new WpcEditError(
        "does-not-fit",
        `The glyph needs ${bytes.length} bytes, but only ${room} fit where glyph ${index} in table ${font} is (${hex(address)}). Use add() and move().`,
      );
    }
    const usages = this.usages(font, index);
    this.writer.refuseOverlap(address, bytes, ["font"]);
    this.host.write([{ address, bytes }], () => {
      for (const usage of usages) {
        this.check(usage, image);
      }
    });
    return usages;
  }

  public add(font: number, image: DmdImage): number {
    const { addresses } = this.host.ctx.rom;
    const { glyphStarts } = this.writer.known;
    this.font(font);
    const tableAddress = this.host.ctx.fontTables[font].address;
    if (tableAddress === undefined || addresses.isFixed(tableAddress)) {
      throw new WpcEditError(
        "no-free-space",
        `Table ${font} is in the fixed area, where there is no free space.`,
      );
    }
    const bytes = encodeGlyph(image, this.tableHeight(font), null);
    // The glyph pointers have no page number, so a glyph is in the same page as its table.
    const address = this.writer.add(bytes, [addresses.pageOf(tableAddress)]);
    glyphStarts.add(address);
    return address;
  }

  public move(font: number, index: number, address: number) {
    const { addresses } = this.host.ctx.rom;
    const { glyphStarts } = this.writer.known;
    const info = this.require(font, index);
    const canReach = addresses.isFixed(address) || addresses.inSameArea(address, info.address);
    if (!canReach || !glyphStarts.has(address)) {
      throw new WpcEditError(
        "invalid-address",
        `${hex(address)} is not where a glyph starts in the same page as table ${font}: use the address of a glyph or one from add().`,
      );
    }
    const pointer = addresses.toPointer(address).address;
    const bytes = new Uint8Array([pointer >> 8, pointer & 0xff]);
    this.host.write([{ address: info.pointerAddress, bytes }], () => {
      const table = this.font(font);
      if (table.info(index)?.address !== address || table.glyph(index) === null) {
        throw new WpcEditError(
          "would-lose-data",
          `Glyph ${index} can't point to ${hex(address)}: the library would stop finding it.`,
        );
      }
    });
  }

  public planGlyphs(font: number, glyphs: readonly NewGlyph[]): GlyphAddition {
    return this.planner.place(font, glyphs).addition;
  }

  public addGlyphs(font: number, glyphs: readonly NewGlyph[]): GlyphAddition {
    return this.adder.add(font, glyphs);
  }

  private font(font: number): Font {
    const table = this.host.fonts()[font];
    if (table === undefined) {
      throw new WpcEditError("not-found", `There is no font or sprite table ${font}.`);
    }
    return table;
  }

  private require(font: number, index: number): GlyphInfo {
    const table = this.font(font);
    const info = table.info(index);
    if (info === null || table.glyph(index) === null) {
      throw new WpcEditError("not-found", `Table ${font} has no glyph ${index}.`);
    }
    return info;
  }

  private tableHeight(font: number): number {
    return this.host.ctx.fontTables[font].glyphHeight;
  }

  /** Throws if a glyph isn't the image. */
  private check({ font, index }: GlyphUsage, image: DmdImage) {
    if (!samePlanes(this.font(font).glyph(index), image)) {
      throw new WpcEditError(
        "would-lose-data",
        `Glyph ${index} in table ${font} didn't come out as written, so nothing was changed.`,
      );
    }
  }
}
