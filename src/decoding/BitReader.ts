import { BitStream } from "./BitStream.js";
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
  private readonly bits: BitStream;

  constructor(
    source: RomReader,
    private readonly commonValues: readonly number[],
  ) {
    this.bits = new BitStream(source);
  }

  public next(): number {
    return this.bits.next() ? this.commonValues[this.nextPlace()] : this.nextByte();
  }

  /** Moves past the current byte if some of its bits have been read. */
  public finishByte() {
    this.bits.finishByte();
  }

  private nextPlace(): number {
    let place = 0;
    while (place < COMMON_VALUE_COUNT - 1 && this.bits.next()) {
      place++;
    }
    return place;
  }

  private nextByte(): number {
    let value = 0;
    for (let i = 0; i < 8; i++) {
      value = (value << 1) | (this.bits.next() ? 1 : 0);
    }
    return value;
  }
}
