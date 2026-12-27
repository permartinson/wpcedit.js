import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { branchTarget, HIGHEST_NUMBER } from "./codeTable.js";
import type { CodeTable } from "./codeTable.js";

/** CMPA #number; BNE */
const FIRST: BytePattern = [0x81, null, 0x26, null];
/** LDA counter; CMPA #number; BNE */
const NEXT: BytePattern = [0xb6, null, null, 0x81, null, 0x26, null];
/** INC counter; LDA counter; CMPA #number; BNE: the counter of the button that was pressed last */
const COUNTED: BytePattern = [0x7c, null, null, ...NEXT];
/** The three compares, with the counter of the first loaded somewhere before. */
const CODES: readonly BytePattern[] = [
  [...FIRST, ...NEXT, ...NEXT],
  [...FIRST, ...NEXT, ...COUNTED],
];

/** LDA counter */
const LOAD: BytePattern = [0xb6, null, null];

/**
 * Finds the codes with numbers that are a part of the game's code: three
 * compares, each with a counter of its own. The first counter is loaded once
 * for several codes, so the code before a compare is either the load or
 * another code.
 */
export function findComparedCodes(rom: RomData): CodeTable[] {
  // Where the next code starts, and the counter that is loaded there.
  const chained = new Map<number, number>();
  const found: CodeTable[] = [];
  const positions = CODES.flatMap((pattern) =>
    [...findPattern(rom, pattern)].map((address) => ({ address, end: address + pattern.length })),
  );
  for (const { address, end } of positions.sort((a, b) => a.address - b.address)) {
    const loaded = isLoad(rom, address - LOAD.length) ? rom.wordAt(address - 2) : undefined;
    const first = loaded ?? chained.get(address);
    if (first === undefined) {
      continue;
    }
    const second = address + FIRST.length;
    const third = end - NEXT.length;
    const counters = [first, rom.wordAt(second + 1), rom.wordAt(third + 1)];
    const numbers = [address + 1, second + 4, third + 4].map((at) => rom.byteAt(at));
    chained.set(branchTarget(rom, address + FIRST.length - 1), first);
    if (new Set(counters).size === counters.length && areNumbers(numbers)) {
      found.push({ area: undefined, codes: [{ numbers, address, handlerAddress: end, counters }] });
    }
  }
  return found;
}

function isLoad(rom: RomData, position: number): boolean {
  return rom.byteAt(position) === LOAD[0];
}

/** Zero is what a counter starts with, so it is something else than a code. */
function areNumbers(numbers: readonly number[]): boolean {
  return numbers.every((number) => number > 0 && number <= HIGHEST_NUMBER);
}
