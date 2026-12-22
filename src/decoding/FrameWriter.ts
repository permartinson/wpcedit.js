import { FULL_FRAME_BYTES, planePosition } from "./display.js";
import type { Direction } from "./display.js";

/**
 * The planes of a full frame image while it is decoded. Each byte of the
 * display is written, skipped, or changed with XOR.
 */
export class FrameWriter {
  public readonly data = new Uint8Array(FULL_FRAME_BYTES);
  /** 0xFF for bytes that keep what the display shows. */
  public readonly skipped = new Uint8Array(FULL_FRAME_BYTES);
  /** 0xFF for bytes where `xorBits` flips pixels of what the display shows. */
  public readonly xorFlags = new Uint8Array(FULL_FRAME_BYTES);
  public readonly xorBits = new Uint8Array(FULL_FRAME_BYTES);
  private count = 0;

  constructor(private readonly direction: Direction) {}

  public get isFull(): boolean {
    return this.count >= FULL_FRAME_BYTES;
  }

  public write(value: number) {
    this.data[this.nextPosition()] = value;
  }

  public skip() {
    this.skipped[this.nextPosition()] = 0xff;
  }

  public xor(value: number) {
    const position = this.nextPosition();
    this.xorFlags[position] = 0xff;
    this.xorBits[position] = value;
  }

  private nextPosition(): number {
    return planePosition(this.count++, this.direction);
  }
}
