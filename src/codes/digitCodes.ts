import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { readTableLayout } from "../tables/romTable.js";
import { branchTarget, followAddress } from "./codeTable.js";
import type { CodeData, CodeTable } from "./codeTable.js";

/**
 * The code that makes 2 bytes of the 4 digits that the player has entered,
 * one digit in each half of a byte, before it looks for them in a list:
 * ASLA x 4; ORA ,X+; LDB ,X+; ASLB x 4; ORB ,X
 */
// prettier-ignore
const PACK_DIGITS: BytePattern = [
  0x48, 0x48, 0x48, 0x48, 0xaa, 0x80, 0xe6, 0x80, 0x58, 0x58, 0x58, 0x58, 0xea, 0x84,
];

/**
 * A list with only the digits and 0xFFFF at the end:
 * LDX #list; LDY ,X; CMPY #$FFFF; BEQ; INC ,S; CMPD ,X++; BNE
 */
// prettier-ignore
const SEARCH_LIST: BytePattern = [
  0x8e, null, null, 0x10, 0xae, 0x84, 0x10, 0x8c, 0xff, 0xff, 0x27, null, 0x6c, 0xe4,
  0x10, 0xa3, 0x81, 0x26, null,
];
const LIST_END = 0xffff;

/** A table where the digits are the first 2 bytes of each entry: STD 1,S; LDX #table; JSR */
const SEARCH_TABLE: BytePattern = [0xed, 0x61, 0x8e, null, null, 0xbd];
/** CMPY 1,S; BEQ, when an entry is compared with the digits */
const COMPARE_ENTRY: BytePattern = [0x10, 0xac, 0x61, 0x27, null];
const COMPARE_WITHIN = 40;

const DIGITS_LENGTH = 2;
const MOST_CODES = 100;

/** Finds the lists and tables with codes of 4 digits. */
export function findDigitCodes(rom: RomData): CodeTable[] {
  return [...findPattern(rom, PACK_DIGITS)].flatMap((position) => {
    const search = position + PACK_DIGITS.length;
    return readList(rom, search) ?? readTable(rom, search) ?? [];
  });
}

function readList(rom: RomData, search: number): CodeTable | undefined {
  if (!isPatternAt(rom, SEARCH_LIST, search)) {
    return undefined;
  }
  const start = followAddress(rom, search, rom.wordAt(search + 1));
  if (start === undefined) {
    return undefined;
  }
  const handlerAddress = search + SEARCH_LIST.length;
  const codes: CodeData[] = [];
  let address = start;
  for (; rom.wordAt(address) !== LIST_END; address += DIGITS_LENGTH) {
    const numbers = digitsAt(rom, address);
    if (numbers === undefined || codes.length === MOST_CODES) {
      return undefined;
    }
    codes.push({ numbers, address, handlerAddress });
  }
  return { area: { start, end: address + DIGITS_LENGTH }, codes };
}

function readTable(rom: RomData, search: number): CodeTable | undefined {
  if (!isPatternAt(rom, SEARCH_TABLE, search)) {
    return undefined;
  }
  const start = followAddress(rom, search, rom.wordAt(search + 3));
  const { value: compare } = findPattern(rom, COMPARE_ENTRY, search).next();
  if (start === undefined || compare === undefined || compare > search + COMPARE_WITHIN) {
    return undefined;
  }
  const handlerAddress = branchTarget(rom, compare + COMPARE_ENTRY.length - 1);
  const { count, entryLength, firstEntry, end } = readTableLayout(rom, start);
  if (count > MOST_CODES || entryLength < DIGITS_LENGTH) {
    return undefined;
  }
  const codes: CodeData[] = [];
  for (let i = 0; i < count; i++) {
    const address = firstEntry + i * entryLength;
    const numbers = digitsAt(rom, address);
    if (numbers === undefined) {
      return undefined;
    }
    codes.push({ numbers, address, handlerAddress });
  }
  return { area: { start, end }, codes };
}

function isPatternAt(rom: RomData, pattern: BytePattern, position: number): boolean {
  return findPattern(rom, pattern, position).next().value === position;
}

/** 0x1165 as 1, 1, 6, 5, or undefined if it has something else than digits. */
function digitsAt(rom: RomData, position: number): number[] | undefined {
  const word = rom.wordAt(position);
  const digits = [word >> 12, (word >> 8) & 0xf, (word >> 4) & 0xf, word & 0xf];
  return digits.every((digit) => digit <= 9) ? digits : undefined;
}
