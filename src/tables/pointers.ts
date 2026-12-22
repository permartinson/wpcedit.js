import { FIXED_ADDRESS, FIXED_PAGE } from "../rom/layout.js";
import type { RomData } from "../rom/RomData.js";

/** A 2-byte address and a page number. */
export const POINTER_LENGTH = 3;

/** The position that a 3-byte pointer (an address and a page number) refers to. */
export function followPointer(rom: RomData, position: number): number | undefined {
  return rom.addresses.toPosition(rom.wordAt(position), rom.byteAt(position + 2));
}

/**
 * The position that a pointer in a list of tables or images refers to. In
 * these lists, a pointer to the fixed area always has the page number of
 * that area. Anything else is what comes after the list.
 */
export function followListPointer(rom: RomData, position: number): number | undefined {
  const isFixed = rom.wordAt(position) >= FIXED_ADDRESS;
  return isFixed && rom.byteAt(position + 2) !== FIXED_PAGE
    ? undefined
    : followPointer(rom, position);
}
