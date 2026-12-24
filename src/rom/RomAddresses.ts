import { WpcEditError } from "../WpcEditError.js";
import type { AddressMap, WpcPointer } from "./AddressMap.js";
import { hex } from "./hex.js";

/**
 * Translates between positions in the ROM file, which the rest of the
 * library uses, and the addresses that the game's code uses: a page and an
 * address in it. "Page" is here the number that the game uses, or 0xFF for
 * the fixed area at $8000-$FFFF. In `rom.space` and `rom.strings.add()`,
 * `page` is instead the ROM position divided by 0x4000.
 */
export class RomAddresses {
  constructor(private readonly map: () => AddressMap) {}

  /** The page and address of a ROM position. Throws if it is outside the ROM. */
  public toGame(position: number): WpcPointer {
    const map = this.map();
    if (!Number.isInteger(position) || position < 0 || position >= map.romSize) {
      throw new WpcEditError("invalid-address", `${position} is not a position in the ROM.`);
    }
    return map.toPointer(position);
  }

  /**
   * The ROM position of an address in a page. The page doesn't matter for
   * the fixed area, which the game always sees. Throws if the address isn't
   * in the ROM, such as the game's memory at $0000-$3FFF.
   */
  public toFile(page: number, address: number): number {
    const position = [page, address].every(Number.isInteger)
      ? this.map().toPosition(address, page)
      : undefined;
    if (position === undefined) {
      throw new WpcEditError(
        "invalid-address",
        `There is no address ${hex(address)} in page ${hex(page)} of the ROM.`,
      );
    }
    return position;
  }

  /** The page and address of a ROM position as text, always in the same way: `22:640d`. */
  public format(position: number): string {
    const { page, address } = this.toGame(position);
    return `${digits(page, 2)}:${digits(address, 4)}`;
  }
}

function digits(value: number, length: number): string {
  return value.toString(16).padStart(length, "0");
}
