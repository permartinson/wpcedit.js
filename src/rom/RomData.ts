import { AddressMap } from "./AddressMap.js";
import { ROM_SIZES } from "./layout.js";
import { WpcEditError } from "../WpcEditError.js";

/** Bytes to write at a ROM position. */
export interface RomWrite {
  readonly address: number;
  readonly bytes: Uint8Array;
}

/** The bytes of a ROM. */
export class RomData {
  private bytes: Uint8Array = new Uint8Array(0);
  private addressMap = AddressMap.of(this.bytes);

  /** Uses the data, without copying it. Throws if it doesn't have the size of a WPC ROM. */
  public setRom(data: Uint8Array) {
    if (!ROM_SIZES.includes(data.length)) {
      throw new WpcEditError("not-a-wpc-rom", "The file doesn't appear to be a WPC rom image.");
    }
    this.bytes = data;
    this.addressMap = AddressMap.of(data);
  }

  public get data(): Uint8Array {
    return this.bytes;
  }

  public get size(): number {
    return this.bytes.length;
  }

  public get addresses(): AddressMap {
    return this.addressMap;
  }

  /** The byte at a position, or 0 outside the ROM. */
  public byteAt(position: number): number {
    return this.bytes[position] ?? 0;
  }

  /** The 2 bytes at a position as a number, high byte first. */
  public wordAt(position: number): number {
    return (this.byteAt(position) << 8) | this.byteAt(position + 1);
  }

  /** The 4 bytes at a position as a number, high byte first. */
  public longAt(position: number): number {
    return this.wordAt(position) * 0x10000 + this.wordAt(position + 2);
  }
}
