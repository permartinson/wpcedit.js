import { COMMON_VALUE_COUNT } from "../decoding/BitReader.js";
import type { CommonValues } from "./CommonValues.js";

/** Writes the bit stream that `BitReader` reads. */
export class BitWriter {
  public readonly bytes: number[] = [];
  /** The bit to write next in the last byte, or 0 to start a new byte. */
  private mask = 0;

  constructor(private readonly commonValues: CommonValues) {}

  public write(value: number) {
    const place = this.commonValues.placeOf(value);
    if (place === undefined) {
      this.writeBit(false);
      this.writeByte(value);
    } else {
      this.writeBit(true);
      this.writePlace(place);
    }
  }

  private writePlace(place: number) {
    for (let i = 0; i < place; i++) {
      this.writeBit(true);
    }
    if (place < COMMON_VALUE_COUNT - 1) {
      this.writeBit(false);
    }
  }

  private writeByte(value: number) {
    for (let mask = 0x80; mask !== 0; mask >>= 1) {
      this.writeBit((value & mask) !== 0);
    }
  }

  private writeBit(isSet: boolean) {
    if (this.mask === 0) {
      this.bytes.push(0);
      this.mask = 0x80;
    }
    if (isSet) {
      this.bytes[this.bytes.length - 1] |= this.mask;
    }
    this.mask >>= 1;
  }
}
