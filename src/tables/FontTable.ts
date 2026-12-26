import type { RomData } from "../rom/RomData.js";

/** The numbers of a group of characters in a font table. */
interface CharacterRange {
  readonly first: number;
  readonly last: number;
}

/**
 * A table with the characters of a font, or with sprites:
 *
 * - the ranges of character numbers: the first and the last, 1 byte each,
 * - 0x00 after the last range,
 * - the height in pixels, then the spacing, 1 byte each,
 * - a 2-byte address for each number in the ranges, to a glyph in the same page.
 *
 * Some tables have one more number before the 0x00, without a last number.
 * The game finds no glyph for it. Some have ranges with more numbers than
 * there are glyphs: the table ends at the first address that leads nowhere,
 * and where the first glyph starts.
 */
export class FontTable {
  /** The numbers of the glyphs, in order. A number in more than one range counts once. */
  public readonly indices: readonly number[];
  private readonly ranges: readonly CharacterRange[];
  /** The numbers in the ranges, also those without a glyph. */
  private readonly numbers: readonly number[];
  /** The position of the first pointer, or undefined if this isn't a font table. */
  private readonly pointersAddress: number | undefined;

  /**
   * @param address The position of the table, or undefined if the pointer to it leads nowhere.
   * @param wpcPage The page the game selects to read the table and its glyphs.
   */
  constructor(
    private readonly rom: RomData,
    public readonly address: number | undefined,
    private readonly wpcPage: number,
  ) {
    const ranges: CharacterRange[] = [];
    let position = address ?? 0;
    while (rom.byteAt(position) !== 0 && rom.byteAt(position + 1) !== 0) {
      ranges.push({ first: rom.byteAt(position), last: rom.byteAt(position + 1) });
      position += 2;
    }
    const end = rom.byteAt(position) === 0 ? position : position + 1;
    const isTable = address !== undefined && ranges.every(({ first, last }) => first <= last);
    this.ranges = isTable ? ranges : [];
    this.pointersAddress = isTable ? end + 3 : undefined;
    this.numbers = FontTable.numbersInOrder(this.ranges);
    this.indices = this.withGlyphs(this.numbers);
  }

  /** The numbers before the first one whose pointer leads nowhere, or is where a glyph starts. */
  private withGlyphs(numbers: readonly number[]): readonly number[] {
    let firstGlyph = Infinity;
    const end = numbers.findIndex((number) => {
      const pointerAddress = this.glyphPointerAddress(number) ?? Infinity;
      const glyph = this.glyphAddress(number);
      if (glyph === undefined || pointerAddress >= firstGlyph) {
        return true;
      }
      firstGlyph = glyph > pointerAddress ? Math.min(firstGlyph, glyph) : firstGlyph;
      return false;
    });
    return end < 0 ? numbers : numbers.slice(0, end);
  }

  private static numbersInOrder(ranges: readonly CharacterRange[]): number[] {
    const numbers: number[] = [];
    let previous = 0;
    for (const { first, last } of ranges) {
      for (let number = Math.max(first, previous + 1); number <= last; number++) {
        numbers.push(number);
        previous = number;
      }
    }
    return numbers;
  }

  /** True if the table starts with the 0x00 that ends the ranges. */
  public get isEmpty(): boolean {
    return this.pointersAddress !== undefined && this.ranges.length === 0;
  }

  /** The height of the glyphs that don't have a height of their own. */
  public get glyphHeight(): number {
    return this.pointersAddress === undefined ? 0 : this.rom.byteAt(this.pointersAddress - 2);
  }

  /** The spacing between the glyphs. */
  public get spacing(): number {
    return this.pointersAddress === undefined ? 0 : this.rom.byteAt(this.pointersAddress - 1);
  }

  /** The length of the table in bytes, with the pointers. */
  public get byteLength(): number {
    const { address, pointersAddress, indices, numbers } = this;
    if (address === undefined || pointersAddress === undefined) {
      return 0;
    }
    const isCut = indices.length < numbers.length;
    const end = isCut ? this.glyphPointerAddress(numbers[indices.length]) : undefined;
    return (end ?? pointersAddress + 2 * this.pointerCount) - address;
  }

  private get pointerCount(): number {
    return this.ranges.reduce((sum, { first, last }) => sum + last - first + 1, 0);
  }

  /** The position of the pointer to a glyph, or undefined if the glyph can't be found. */
  public glyphPointerAddress(index: number): number | undefined {
    if (this.pointersAddress === undefined) {
      return undefined;
    }
    let glyphsBefore = 0;
    for (const { first, last } of this.ranges) {
      if (index <= last) {
        return this.pointersAddress + 2 * (glyphsBefore + Math.max(index - first, 0));
      }
      glyphsBefore += last - first + 1;
    }
    return this.pointersAddress + 2 * glyphsBefore;
  }

  /** The position of a glyph, or undefined if it can't be found. */
  public glyphAddress(index: number): number | undefined {
    const pointerAddress = this.glyphPointerAddress(index);
    return pointerAddress === undefined ? undefined : this.followPointer(pointerAddress);
  }

  /** The position that a 2-byte address refers to, when the game has selected the page of the table. */
  public followPointer(pointerAddress: number): number | undefined {
    return this.rom.addresses.toPosition(this.rom.wordAt(pointerAddress), this.wpcPage);
  }
}
