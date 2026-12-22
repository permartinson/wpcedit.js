import { decodeFullFrame } from "../decoding/decodeFullFrame.js";
import type { RomData } from "../rom/RomData.js";
import { followPointer, POINTER_LENGTH } from "./pointers.js";

/** A full frame image in the graphics table. */
export interface FrameEntry {
  readonly address: number;
}

/**
 * The full frame images in the graphics table. The table has no length in
 * the ROM. It ends at the first entry that doesn't lead to an image.
 */
export function readFrameTable(rom: RomData, tableAddress: number): FrameEntry[] {
  const entries: FrameEntry[] = [];
  for (;;) {
    const address = followPointer(rom, tableAddress + POINTER_LENGTH * entries.length);
    if (address === undefined || decodeFullFrame(rom.data, address) === undefined) {
      return entries;
    }
    entries.push({ address });
  }
}
