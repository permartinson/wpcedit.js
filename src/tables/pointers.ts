import type { RomData } from "../rom/RomData.js";

/** A 2-byte address and a page number. */
export const POINTER_LENGTH = 3;

/** The position that a 3-byte pointer (an address and a page number) refers to. */
export function followPointer(rom: RomData, position: number): number | undefined {
  return rom.addresses.toPosition(rom.wordAt(position), rom.byteAt(position + 2));
}
