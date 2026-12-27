import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { readTableLayout } from "../tables/romTable.js";
import type { TableLayout } from "../tables/romTable.js";
import { followAddress, HIGHEST_NUMBER } from "./codeTable.js";
import type { CodeData, CodeTable } from "./codeTable.js";

/**
 * A table with an entry of 4 bytes for each code: the address of its numbers,
 * and that of the function that runs when it has been entered. The numbers
 * come right after the table, in the same order. All codes have three
 * numbers, or each has a 0x00 at the end. Then the first entry is empty,
 * with two of them.
 */
const TABLE: BytePattern = [0x00, null, 0x04];
const FEWEST_CODES = 2;
const MOST_CODES = 40;
const FIXED_COUNT = 3;
const LONGEST_CODE = 12;

/** Finds the tables with a function for each code. */
export function findPointerCodes(rom: RomData): CodeTable[] {
  const found: CodeTable[] = [];
  for (const start of findPattern(rom, TABLE)) {
    const layout = readTableLayout(rom, start);
    // Most of what looks like a table is something else, and stops here.
    const isPossible = layout.count >= FEWEST_CODES && layout.count <= MOST_CODES;
    const table =
      isPossible && followAddress(rom, start, rom.wordAt(layout.firstEntry)) === layout.end
        ? readTable(rom, layout)
        : undefined;
    if (table !== undefined) {
      found.push(table);
    }
  }
  return found;
}

function readTable(rom: RomData, layout: TableLayout): CodeTable | undefined {
  return (
    readCodes(rom, layout, (start) => lengthBeforeZero(rom, start)) ??
    readCodes(rom, layout, () => ({ count: FIXED_COUNT, length: FIXED_COUNT }))
  );
}

/** How many numbers a code has, and the bytes that they take. */
interface CodeLength {
  readonly count: number;
  readonly length: number;
}

function readCodes(
  rom: RomData,
  { start, firstEntry, entryLength, count: codeCount, end }: TableLayout,
  lengthAt: (start: number) => CodeLength | undefined,
): CodeTable | undefined {
  const codes: CodeData[] = [];
  let address = end;
  for (let entry = firstEntry; entry < firstEntry + codeCount * entryLength; entry += entryLength) {
    const handlerAddress = followAddress(rom, start, rom.wordAt(entry + 2));
    const code = lengthAt(address);
    if (
      followAddress(rom, start, rom.wordAt(entry)) !== address ||
      handlerAddress === undefined ||
      code === undefined
    ) {
      return undefined;
    }
    const numbers = [...rom.data.subarray(address, address + code.count)];
    if (numbers.some((number) => number > HIGHEST_NUMBER)) {
      return undefined;
    }
    if (code.count > 0) {
      codes.push({ numbers, address, handlerAddress });
    }
    address += code.length;
  }
  return { area: { start, end: address }, codes };
}

/** The length of a code with a 0x00 at the end, or undefined if there is none nearby. */
function lengthBeforeZero(rom: RomData, start: number): CodeLength | undefined {
  const count = rom.data.subarray(start, start + LONGEST_CODE + 1).indexOf(0);
  return count < 0 ? undefined : { count, length: Math.max(count, 1) + 1 };
}
