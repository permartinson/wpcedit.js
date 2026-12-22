import type { RomReader } from "./RomReader.js";

/** The number of common values in the header of an image with a bit stream. */
export const COMMON_VALUE_COUNT = 8;

/**
 * Reads the bit stream of encodings 0x04, 0x05, 0x0A and 0x0B, where the 8
 * most common values take fewer bits. A value is one of:
 *
 * - a 0 bit, then the 8 bits of the value, the highest first,
 * - a 1 bit, then the place (0-7) of a common value: as many 1 bits, then a
 *   0 bit unless the place is 7.
 */
export class BitReader {
  /** The bit to read next in the current byte, from 0x80 down to 0x01. */
  private mask = 0x80;

  constructor(
    private readonly source: RomReader,
    private readonly commonValues: readonly number[],
  ) {}

  public next(): number {
    return this.nextBit() ? this.commonValues[this.nextPlace()] : this.nextByte();
  }

  /** Moves past the current byte if some of its bits have been read. */
  public finishByte() {
    if (this.mask !== 0x80) {
      this.source.position++;
      this.mask = 0x80;
    }
  }

  private nextPlace(): number {
    let place = 0;
    while (place < COMMON_VALUE_COUNT - 1 && this.nextBit()) {
      place++;
    }
    return place;
  }

  private nextByte(): number {
    let value = 0;
    for (let i = 0; i < 8; i++) {
      value = (value << 1) | (this.nextBit() ? 1 : 0);
    }
    return value;
  }

  private nextBit(): boolean {
    const isSet = (this.source.peek() & this.mask) !== 0;
    this.mask >>= 1;
    if (this.mask === 0) {
      this.mask = 0x80;
      this.source.skip();
    }
    return isSet;
  }
}
