import type { RomReader } from "./RomReader.js";

/** Reads bits from the ROM, the highest bit of each byte first. */
export class BitStream {
  /** The bit to read next in the current byte, from 0x80 down to 0x01. */
  private mask = 0x80;

  constructor(private readonly source: RomReader) {}

  public next(): boolean {
    const isSet = (this.source.peek() & this.mask) !== 0;
    this.mask >>= 1;
    if (this.mask === 0) {
      this.mask = 0x80;
      this.source.skip();
    }
    return isSet;
  }

  /** Moves past the current byte if some of its bits have been read. */
  public finishByte() {
    if (this.mask !== 0x80) {
      this.source.position++;
      this.mask = 0x80;
    }
  }
}
