import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { followPointer } from "../tables/pointers.js";
import { ADJUSTMENT_LENGTH } from "./directory.js";
import type { DirectoryTable, GameDirectory } from "./directory.js";

/**
 * An adjustment: default, lowest, highest and step (2 bytes each), a 0x00 or
 * the page of a list of choices, and a 3-byte pointer to the function that
 * shows the value.
 */
export interface AdjustmentEntry {
  /** The position in the ROM. The default comes first. */
  readonly address: number;
  readonly defaultValue: number;
  readonly lowest: number;
  readonly highest: number;
  readonly step: number;
  /**
   * The list of what the values are called: a 2-byte string number for each,
   * from the lowest. Undefined if the value is a number.
   */
  readonly choices: number | undefined;
  /** The function that shows the value. */
  readonly showFunction: number | undefined;
}

/** The step, or the pointer to the list of choices, is in the same place. */
const STEP = 6;
const CHOICES = STEP;

/** In the game's code and lists, this bit in a number means one of the adjustments all games have. */
export const SYSTEM_ADJUSTMENT = 0x80;

export function readAdjustment(rom: RomData, address: number): AdjustmentEntry {
  const hasChoices = rom.byteAt(address + CHOICES + 2) !== 0;
  return {
    address,
    defaultValue: rom.wordAt(address),
    lowest: rom.wordAt(address + 2),
    highest: rom.wordAt(address + 4),
    step: hasChoices ? 1 : rom.wordAt(address + STEP),
    choices: hasChoices ? followPointer(rom, address + CHOICES) : undefined,
    showFunction: followPointer(rom, address + 9),
  };
}

/** The adjustments that all games have, in order, as the system code has them. */
export function readSystemAdjustments(rom: RomData, directory: GameDirectory): AdjustmentEntry[] {
  return readTable(rom, directory.adjustments);
}

/** The game's own adjustments, in the same way. */
export function readGameAdjustments(rom: RomData, directory: GameDirectory): AdjustmentEntry[] {
  return readTable(rom, directory.gameAdjustments);
}

/** Entry 0 isn't an adjustment, so the position in the list is the number of the adjustment. */
function readTable(rom: RomData, { entries, count }: DirectoryTable): AdjustmentEntry[] {
  return Array.from({ length: count }, (_, number) =>
    readAdjustment(rom, entries + ADJUSTMENT_LENGTH * number),
  );
}

/**
 * The game's function that is asked for another version of an adjustment:
 *
 *   LDY #list; CMPA ,Y; BEQ; LEAY 3,Y; CMPY #end; BCS; ANDCC #$FE; BRA;
 *   LDX 1,Y; LDB #page; ORCC #1; PULS Y,PC
 *
 * An entry in the list is the number and a 2-byte address.
 */
// prettier-ignore
const REPLACEMENT_LIST: BytePattern = [
  0x10, 0x8e, null, null, 0xa1, 0xa4, 0x27, null, 0x31, 0x23, 0x10, 0x8c, null, null,
  0x25, null, 0x1c, 0xfe, 0x20, null, 0xae, 0x21, 0xc6, null, 0x1a, 0x01, 0x35, 0xa0,
];
const LIST_START = 2;
const LIST_END = 12;
const LIST_PAGE = 23;
const LIST_ENTRY_LENGTH = 3;

/** The same in the oldest games, one number at a time: CMPA #number; BNE; LDX #address; LDB #page */
const REPLACEMENT_CODE: BytePattern = [0x81, null, 0x26, 0x07, 0x8e, null, null, 0xc6, null];

/** The adjustments that the game has its own version of: their numbers and where that version is. */
export function findReplacements(rom: RomData): ReadonlyMap<number, number> {
  const found = new Map<number, number>();
  const add = (number: number, wpcAddress: number, page: number) => {
    const position = rom.addresses.toPosition(wpcAddress, page);
    if (position !== undefined && number & SYSTEM_ADJUSTMENT) {
      found.set(number & ~SYSTEM_ADJUSTMENT, position);
    }
  };
  for (const code of findPattern(rom, REPLACEMENT_CODE)) {
    add(rom.byteAt(code + 1), rom.wordAt(code + 5), rom.byteAt(code + 8));
  }
  for (const code of findPattern(rom, REPLACEMENT_LIST)) {
    const page = rom.byteAt(code + LIST_PAGE);
    const start = rom.addresses.toPosition(rom.wordAt(code + LIST_START), page);
    const length = rom.wordAt(code + LIST_END) - rom.wordAt(code + LIST_START);
    for (let i = 0; start !== undefined && i < length; i += LIST_ENTRY_LENGTH) {
      add(rom.byteAt(start + i), rom.wordAt(start + i + 1), page);
    }
  }
  return found;
}
