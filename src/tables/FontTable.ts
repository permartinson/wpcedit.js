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
 */
export class FontTable {
  /** The numbers of the glyphs, in order. A number in more than one range counts once. */
  public readonly indices: readonly number[];
  private readonly ranges: readonly CharacterRange[];
  /** False if the table has a range that ends before it starts, so that its glyphs can't be found. */
  private readonly isValid: boolean;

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
    let isValid = address !== undefined;
    while (isValid && rom.byteAt(position) !== 0) {
      const range = { first: rom.byteAt(position), last: rom.byteAt(position + 1) };
      isValid = range.first <= range.last;
      if (isValid) {
        ranges.push(range);
        position += 2;
      }
    }
    this.ranges = ranges;
    this.isValid = isValid;
    this.indices = FontTable.numbersInOrder(ranges);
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

  /** The height of the glyphs that don't have a height of their own. */
  public get glyphHeight(): number {
    return this.isValid ? this.rom.byteAt(this.pointersAddress - 2) : 0;
  }

  /** The length of the table in bytes, with the pointers. */
  public get byteLength(): number {
    const pointerCount = this.ranges.reduce((sum, { first, last }) => sum + last - first + 1, 0);
    return 2 * this.ranges.length + 3 + 2 * pointerCount;
  }

  /** The position of the pointer to a glyph, or undefined if the glyph can't be found. */
  public glyphPointerAddress(index: number): number | undefined {
    if (!this.isValid) {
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

  private get pointersAddress(): number {
    return (this.address ?? 0) + 2 * this.ranges.length + 3;
  }
}
