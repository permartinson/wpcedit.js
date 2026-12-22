import type { RomData } from "./RomData.js";

/** Reads bytes from the ROM and remembers its position. */
export class RomReader {
  constructor(
    private readonly rom: RomData,
    public pos: number,
  ) {}

  /** The byte at the current position, without moving. */
  public peek(): number {
    return this.rom.byteAt(this.pos);
  }

  /** The byte at the current position. Moves one byte forward. */
  public u8(): number {
    const value = this.peek();
    this.pos++;
    return value;
  }

  /** Moves one byte forward without reading. */
  public skip() {
    this.pos++;
  }

  /** True at the last byte of the ROM, which is never part of an image (it is a 6809 vector). */
  public get atEnd(): boolean {
    return this.pos >= this.rom.size - 1;
  }
}
