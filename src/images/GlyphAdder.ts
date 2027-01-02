import type { RomWrite } from "../rom/RomData.js";
import { WpcEditError } from "../WpcEditError.js";
import type { DmdImage } from "./DmdImage.js";
import type { GlyphAddition, GlyphPlanner, NewGlyph } from "./GlyphPlanner.js";
import type { ImageHost, ImageWriter } from "./ImageWriter.js";
import { samePlanes } from "./pixels.js";

/** Adds glyphs with new numbers to font tables. See `Font.addGlyphs()`. */
export class GlyphAdder {
  constructor(
    private readonly host: ImageHost,
    private readonly writer: ImageWriter,
    private readonly planner: GlyphPlanner,
  ) {}

  public add(font: number, glyphs: readonly NewGlyph[]): GlyphAddition {
    const { known } = this.writer;
    const { addition, tableAddress, write } = this.planner.place(font, glyphs);
    const expected = new Map<number, DmdImage | null>([
      ...this.host.fonts()[font],
      ...glyphs.map(({ index, image }) => [index, image] as const),
    ]);
    this.host.write(
      [write, ...this.pointersTo(tableAddress, addition.fonts)],
      () => addition.fonts.forEach((index) => this.check(index, expected)),
      { fonts: addition.fonts },
    );
    this.host.space.reserve(write);
    for (const index of expected.keys()) {
      const info = this.host.fonts()[font].info(index);
      if (info !== null) {
        known.rooms.set(info.address, this.writer.roomAt(info.address, info.size));
        known.glyphStarts.add(info.address);
      }
    }
    return addition;
  }

  /** The new pointers in the list of font tables. */
  private pointersTo(tableAddress: number, fonts: readonly number[]): RomWrite[] {
    const { address, page } = this.host.ctx.rom.addresses.toPointer(tableAddress);
    return fonts.map((font) => ({
      address: this.host.fonts()[font].pointerAddress,
      bytes: new Uint8Array([address >> 8, address & 0xff, page]),
    }));
  }

  /** Throws unless the table has exactly the glyphs. */
  private check(font: number, expected: ReadonlyMap<number, DmdImage | null>) {
    const table = this.host.fonts()[font];
    const isSame =
      table.indices.length === expected.size &&
      [...expected].every(([index, image]) => samePlanes(table.glyph(index), image));
    if (!isSame) {
      throw new WpcEditError(
        "would-lose-data",
        `The glyphs in table ${font} didn't come out as written, so nothing was changed.`,
      );
    }
  }
}
