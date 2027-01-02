import { FIXED_PAGE } from "../rom/layout.js";
import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";

/**
 * The system's check that there aren't more adjustments than the memory has room for. X and Y are
 * the numbers of adjustments that all games have and that only this game has:
 *
 *   LDX #adjustments; JSR count; TFR Y,D; LDA #2; MUL; LDX #memory; LEAX D,X; STX;
 *   TFR Y,D; LDX #game adjustments; JSR count; LEAY D,Y; CMPY #most
 */
// prettier-ignore
const CHECK: BytePattern = [
  0x8e, null, null, 0xbd, null, null, 0x1f, 0x20, 0x86, 0x02, 0x3d, 0x8e, null, null,
  0x30, 0x8b, 0xbf, null, null, 0x1f, 0x20, 0x8e, null, null, 0xbd, null, null,
  0x31, 0xab, 0x10, 0x8c, null, null,
];
const MEMORY = 12;
const GAME_ADJUSTMENTS = 22;
const MOST = 31;

/** Every value has 2 bytes. */
export const VALUE_LENGTH = 2;

/** Where the game keeps the values of the adjustments. */
export interface AdjustmentMemory {
  /** The address in the memory of the value of entry 0. The game's own come after all the others. */
  readonly address: number;
  /** The most entries that the two tables can have together. */
  readonly most: number;
  /** The position of the pointer to the game's own adjustments. */
  readonly gamePointer: number;
}

/** Finds the memory, or gives undefined if there isn't exactly one such check. */
export function findAdjustmentMemory(rom: RomData): AdjustmentMemory | undefined {
  const [position, ...others] = findPattern(rom, CHECK, rom.addresses.fixedStart);
  if (position === undefined || others.length > 0) {
    return undefined;
  }
  const gamePointer = rom.addresses.toPosition(rom.wordAt(position + GAME_ADJUSTMENTS), FIXED_PAGE);
  return gamePointer === undefined
    ? undefined
    : { address: rom.wordAt(position + MEMORY), most: rom.wordAt(position + MOST), gamePointer };
}
