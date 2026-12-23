import { runInstruction } from "../processor/instructions.js";
import { Processor } from "../processor/Processor.js";
import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";

/** Asks a show function to print the value, and not to change it. */
const PRINT = 2;
/** No show function is this long. It stops one that never ends. */
const MOST_INSTRUCTIONS = 2000;
/** The address the function returns to when it is done. */
const END = 0;

/**
 * The function through which code calls another page. The address and the
 * page come after the JSR. LEAS -1,S; PSHS CC,A,B,X (or U); LDX 6,S (or U)
 */
const FAR_CALLS: readonly BytePattern[] = [
  [0x32, 0x7f, 0x34, 0x17, 0xae, 0x66, 0xec, 0x81, 0xdd],
  [0x32, 0x7f, 0x34, 0x47, 0xee, 0x66, 0x37, 0x06, 0xdd],
];

/**
 * The functions that print a text keep every register, and then take some
 * of the stack or, for a date, call another function: PSHS A,B,X,Y,U; LEAS
 * or JSR
 */
const PRINT_FUNCTIONS: readonly number[] = [0x347632, 0x3476bd];

/** What a show function prints for a value. */
export interface Printed {
  /** The number of the string that it prints. */
  readonly stringNumber: number;
  /** The registers and stack that the format takes its values from. */
  readonly processor: Processor;
}

/** The function that calls another page, and where it keeps the number of the current page. */
export interface FarCall {
  readonly address: number;
  readonly pageVariable: number;
}

/** Finds the function that calls another page, or gives undefined if there isn't exactly one. */
export function findFarCall(rom: RomData): FarCall | undefined {
  const { addresses } = rom;
  const found = FAR_CALLS.flatMap((pattern) => {
    const [position, ...others] = findPattern(rom, pattern, addresses.fixedStart);
    return position === undefined || others.length > 0
      ? []
      : [
          {
            address: addresses.toPointer(position).address,
            pageVariable: rom.byteAt(position + pattern.length) - 1,
          },
        ];
  });
  return found.length === 1 ? found[0] : undefined;
}

/**
 * Runs the function that shows an adjustment until it prints, and tells
 * what it prints. Undefined if that depends on more than the value.
 */
export function runShowFunction(
  rom: RomData,
  farCall: FarCall,
  position: number,
  value: number,
): Printed | undefined {
  const processor = new Processor(rom);
  const { address, page } = rom.addresses.toPointer(position);
  processor.programCounter = address;
  processor.page = page;
  processor.write(farCall.pageVariable, page);
  processor.u = value;
  processor.b = PRINT;
  processor.pushWord(END);
  for (let i = 0; i < MOST_INSTRUCTIONS && !processor.hasFailed; i++) {
    if (processor.programCounter === END) {
      return undefined;
    }
    if (processor.programCounter === farCall.address && callsPrint(rom, processor)) {
      return { stringNumber: processor.x, processor };
    }
    runInstruction(processor);
  }
  return undefined;
}

/** The pointer to the function in the other page comes right after the JSR. */
function callsPrint(rom: RomData, processor: Processor): boolean {
  const pointer = processor.readWord(processor.s);
  const target = rom.addresses.toPosition(processor.readWord(pointer), processor.read(pointer + 2));
  return (
    target !== undefined &&
    PRINT_FUNCTIONS.includes((rom.wordAt(target) << 8) | rom.byteAt(target + 2))
  );
}
