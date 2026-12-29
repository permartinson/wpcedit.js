/** Stops the decoding of an image that goes on past the end of the ROM. */
export class EndOfRomError extends Error {}

/** Reads bytes from the ROM and remembers its position. */
export class RomReader {
  constructor(
    private readonly data: Uint8Array,
    public position: number,
  ) {}

  /** True if next() would throw. The last byte is part of the 6809 reset vector, never of an image. */
  public get isAtEnd(): boolean {
    return this.position + 1 >= this.data.length - 1;
  }

  /** The byte at the current position, without moving. */
  public peek(): number {
    return this.data[this.position] ?? 0;
  }

  /** Reads a byte. Throws an EndOfRomError if it was the last one before the end of the ROM. */
  public next(): number {
    const value = this.peek();
    this.skip();
    return value;
  }

  /** Moves one byte forward, like next(). */
  public skip() {
    const { isAtEnd } = this;
    this.position++;
    if (isAtEnd) {
      throw new EndOfRomError();
    }
  }
}
