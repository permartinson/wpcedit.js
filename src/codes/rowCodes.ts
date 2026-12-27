import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { followAddress, HIGHEST_NUMBER } from "./codeTable.js";
import type { CodeData, CodeTable } from "./codeTable.js";

/** Code that goes through rows with a number for each button: LDX #rows; TFR X,U */
const LOAD_ROWS: BytePattern = [0x8e, null, null, 0x1f, 0x13];
/** Compares a counter with the next number: LDA counter; CMPA ,X+; BNE */
const COMPARE: BytePattern = [0xb6, null, null, 0xa1, 0x80, 0x26, null];
const FEWEST_NUMBERS = 3;
/** Goes to the next row: INCB; CMPB #count; BHI; LEAU length,U; TFR U,X */
// prettier-ignore
const NEXT_ROW: BytePattern = [
  0x5c, 0xc1, null, 0x22, null, 0x33, 0xc9, null, null, 0x1f, 0x31,
];
const COUNT_OFFSET = 2;
const LENGTH_OFFSET = 7;
const NEXT_ROW_WITHIN = 24;

/** Finds the rows with a number for each button. */
export function findRowCodes(rom: RomData): CodeTable[] {
  return [...findPattern(rom, LOAD_ROWS)].flatMap((position) => readRows(rom, position) ?? []);
}

function readRows(rom: RomData, position: number): CodeTable | undefined {
  const firstCompare = position + LOAD_ROWS.length;
  const handlerAddress = afterCompares(rom, firstCompare);
  const numberCount = (handlerAddress - firstCompare) / COMPARE.length;
  const start = followAddress(rom, position, rom.wordAt(position + 1));
  if (numberCount < FEWEST_NUMBERS || start === undefined) {
    return undefined;
  }
  const { value: next } = findPattern(rom, NEXT_ROW, handlerAddress).next();
  if (next === undefined || next > handlerAddress + NEXT_ROW_WITHIN) {
    return undefined;
  }
  const count = rom.byteAt(next + COUNT_OFFSET);
  const length = rom.wordAt(next + LENGTH_OFFSET);
  const counters = Array.from({ length: numberCount }, (_, i) =>
    rom.wordAt(firstCompare + i * COMPARE.length + 1),
  );
  const codes: CodeData[] = [];
  for (let i = 0; i < count; i++) {
    const address = start + i * length;
    const numbers = [...rom.data.subarray(address, address + numberCount)];
    codes.push({ numbers, address, handlerAddress, counters });
  }
  const isRight = codes.every(({ numbers }) => numbers.every((it) => it <= HIGHEST_NUMBER));
  return isRight ? { area: { start, end: start + count * length }, codes } : undefined;
}

/** The position after all the compares that follow each other. */
function afterCompares(rom: RomData, position: number): number {
  let end = position;
  for (const compare of findPattern(rom, COMPARE, position)) {
    if (compare !== end) {
      break;
    }
    end = compare + COMPARE.length;
  }
  return end;
}
