import { signed } from "./Processor.js";
import type { ByteRegister, Processor, WordRegister } from "./Processor.js";

type Instruction = (processor: Processor) => void;
type Address = (processor: Processor) => number;
/** What an instruction does with a register and its operand. The flags are set for the result. */
type Operation = (processor: Processor, value: number, operand: number) => number;

/** The offset of an operand in the code, where nothing can be stored. */
const IMMEDIATE = 0x00;
/**
 * Where instructions find their operand: right after themselves, at an
 * address in the first 256 bytes, through an index register, or at any
 * address. Each way has its own code: the first one's plus `offset`.
 */
const ADDRESSING: readonly { offset: number; ofByte: Address; ofWord: Address }[] = [
  { offset: IMMEDIATE, ofByte: (p) => p.skip(1), ofWord: (p) => p.skip(2) },
  { offset: 0x10, ofByte: (p) => p.nextByte(), ofWord: (p) => p.nextByte() },
  { offset: 0x20, ofByte: (p) => p.indexedAddress(), ofWord: (p) => p.indexedAddress() },
  { offset: 0x30, ofByte: (p) => p.nextWord(), ofWord: (p) => p.nextWord() },
];

const load: Operation = (_, _value, operand) => operand;
const add =
  (limit: number): Operation =>
  (p, value, operand) => {
    p.carry = value + operand >= limit;
    return value + operand;
  };
const subtract: Operation = (p, value, operand) => {
  p.carry = value < operand;
  return value - operand;
};

/** The instructions for A, and what they do. The ones for B come `B_OFFSET` later. */
const BYTE_OPERATIONS: readonly (readonly [number, Operation])[] = [
  [0x80, subtract],
  [0x82, (p, value, operand) => subtract(p, value, operand + Number(p.carry))],
  [0x84, (_, value, operand) => value & operand],
  [0x86, load],
  [0x88, (_, value, operand) => value ^ operand],
  [0x89, (p, value, operand) => add(0x100)(p, value, operand + Number(p.carry))],
  [0x8a, (_, value, operand) => value | operand],
  [0x8b, add(0x100)],
];
/** The ones that only set the flags. */
const BYTE_TESTS: readonly (readonly [number, Operation])[] = [
  [0x81, subtract],
  [0x85, (_, value, operand) => value & operand],
];
const STORE_BYTE = 0x87;
const B_OFFSET = 0x40;

const WORD_OPERATIONS: readonly (readonly [number, WordRegister, Operation])[] = [
  [0x83, "d", subtract],
  [0xc3, "d", add(0x10000)],
  [0xcc, "d", load],
  [0x8e, "x", load],
  [0x108e, "y", load],
  [0xce, "u", load],
  [0x10ce, "s", load],
];
const WORD_COMPARES: readonly (readonly [number, WordRegister])[] = [
  [0x1083, "d"],
  [0x8c, "x"],
  [0x108c, "y"],
  [0x1183, "u"],
  [0x118c, "s"],
];
const WORD_STORES: readonly (readonly [number, WordRegister])[] = [
  [0xcd, "d"],
  [0x8f, "x"],
  [0x108f, "y"],
  [0xcf, "u"],
  [0x10cf, "s"],
];

function* byteInstructions(
  register: ByteRegister,
  registerOffset: number,
): Generator<[number, Instruction]> {
  for (const { offset, ofByte } of ADDRESSING) {
    const code = registerOffset + offset;
    for (const [first, operation] of BYTE_OPERATIONS) {
      yield [
        first + code,
        (p) => (p[register] = p.byteResult(operation(p, p[register], p.read(ofByte(p))))),
      ];
    }
    for (const [first, operation] of BYTE_TESTS) {
      yield [first + code, (p) => p.byteResult(operation(p, p[register], p.read(ofByte(p))))];
    }
    if (offset !== IMMEDIATE) {
      yield [STORE_BYTE + code, (p) => p.write(ofByte(p), p.byteResult(p[register]))];
    }
  }
}

function* wordInstructions(): Generator<[number, Instruction]> {
  for (const { offset, ofWord } of ADDRESSING) {
    for (const [first, register, operation] of WORD_OPERATIONS) {
      yield [
        first + offset,
        (p) => (p[register] = p.wordResult(operation(p, p[register], p.readWord(ofWord(p))))),
      ];
    }
    for (const [first, register] of WORD_COMPARES) {
      yield [first + offset, (p) => p.wordResult(subtract(p, p[register], p.readWord(ofWord(p))))];
    }
    for (const [first, register] of offset === IMMEDIATE ? [] : WORD_STORES) {
      yield [first + offset, (p) => p.writeWord(ofWord(p), p.wordResult(p[register]))];
    }
  }
}

/** Sets the carry to a bit that is moved out of a byte. */
const moveOut = (p: Processor, bit: number, value: number) => {
  p.carry = bit !== 0;
  return value;
};
/** What is done with one byte, in A, B or the memory, by the last digit of the instruction. */
const SINGLE_OPERATIONS: readonly (readonly [number, (p: Processor, value: number) => number])[] = [
  [0x3, (p, value) => moveOut(p, 1, ~value)],
  [0x4, (p, value) => moveOut(p, value & 1, value >> 1)],
  [0x6, (p, value) => moveOut(p, value & 1, (value >> 1) | (p.carry ? 0x80 : 0))],
  [0x7, (p, value) => moveOut(p, value & 1, (value >> 1) | (value & 0x80))],
  [0x8, (p, value) => moveOut(p, value & 0x80, value << 1)],
  [0x9, (p, value) => moveOut(p, value & 0x80, (value << 1) | Number(p.carry))],
  [0xa, (_, value) => value - 1],
  [0xc, (_, value) => value + 1],
  [0xd, (_, value) => value],
];
/** CLR has to be on its own, since what was in the memory before doesn't matter. */
const CLEAR = 0xf;
const SINGLE_A = 0x40;
const SINGLE_B = 0x50;
const SINGLE_MEMORY: readonly (readonly [number, Address])[] = [
  [0x00, (p) => p.nextByte()],
  [0x60, (p) => p.indexedAddress()],
  [0x70, (p) => p.nextWord()],
];

function* singleInstructions(): Generator<[number, Instruction]> {
  yield [SINGLE_A + CLEAR, (p) => (p.a = p.byteResult(moveOut(p, 0, 0)))];
  yield [SINGLE_B + CLEAR, (p) => (p.b = p.byteResult(moveOut(p, 0, 0)))];
  for (const [first, addressOf] of SINGLE_MEMORY) {
    yield [first + CLEAR, (p) => p.write(addressOf(p), p.byteResult(moveOut(p, 0, 0)))];
  }
  for (const [digit, operation] of SINGLE_OPERATIONS) {
    yield [SINGLE_A + digit, (p) => (p.a = p.byteResult(operation(p, p.a)))];
    yield [SINGLE_B + digit, (p) => (p.b = p.byteResult(operation(p, p.b)))];
    for (const [first, addressOf] of SINGLE_MEMORY) {
      yield [
        first + digit,
        (p) => {
          const address = addressOf(p);
          p.write(address, p.byteResult(operation(p, p.read(address))));
        },
      ];
    }
  }
}

/** The long branch that always branches has a code of its own. */
const BRANCH_ALWAYS = 0x20;
/** The conditions of the short branches. The ones that need an overflow flag aren't here. */
const CONDITIONS: readonly (readonly [number, (p: Processor) => boolean])[] = [
  [BRANCH_ALWAYS, () => true],
  [0x21, () => false],
  [0x22, (p) => !p.carry && !p.zero],
  [0x23, (p) => p.carry || p.zero],
  [0x24, (p) => !p.carry],
  [0x25, (p) => p.carry],
  [0x26, (p) => !p.zero],
  [0x27, (p) => p.zero],
  [0x2a, (p) => !p.negative],
  [0x2b, (p) => p.negative],
];
/** The code of a long branch is that of the short one after this byte. */
const LONG_BRANCH = 0x1000;

const nextByteAhead: Address = (p) => {
  const distance = signed(p.nextByte(), 8);
  return (p.programCounter + distance) & 0xffff;
};
const nextWordAhead: Address = (p) => {
  const distance = p.nextWord();
  return (p.programCounter + distance) & 0xffff;
};

function* branches(): Generator<[number, Instruction]> {
  for (const [code, condition] of CONDITIONS) {
    const branchTo = (target: Address) => (p: Processor) => {
      const address = target(p);
      p.programCounter = condition(p) ? address : p.programCounter;
    };
    yield [code, branchTo(nextByteAhead)];
    if (code !== BRANCH_ALWAYS) {
      yield [LONG_BRANCH + code, branchTo(nextWordAhead)];
    }
  }
}

const jump =
  (target: Address): Instruction =>
  (p) => {
    p.programCounter = target(p);
  };
const call =
  (target: Address): Instruction =>
  (p) => {
    const address = target(p);
    p.pushWord(p.programCounter);
    p.programCounter = address;
  };

/** The registers that TFR moves between, as they are numbered in it. */
const TRANSFER_WORDS: readonly WordRegister[] = ["d", "x", "y", "u", "s"];
const TRANSFER_BYTES: readonly ByteRegister[] = ["a", "b"];
const FIRST_TRANSFER_BYTE = 8;

function transfer(p: Processor) {
  const numbers = p.nextByte();
  const from = numbers >> 4;
  const to = numbers & 0x0f;
  const [fromWord, toWord] = [TRANSFER_WORDS[from], TRANSFER_WORDS[to]];
  const [fromByte, toByte] = [from, to].map((n) => TRANSFER_BYTES[n - FIRST_TRANSFER_BYTE]);
  if (fromWord && toWord) {
    p[toWord] = p[fromWord];
  } else if (fromByte && toByte) {
    p[toByte] = p[fromByte];
  } else {
    p.hasFailed = true;
  }
}

/** MUL sets the flags in its own way. */
function multiply(p: Processor) {
  p.d = p.a * p.b;
  p.zero = p.d === 0;
  p.carry = (p.d & 0x80) !== 0;
}

const CARRY = 0x01;
const ZERO = 0x04;
const NEGATIVE = 0x08;

const flags = (p: Processor) =>
  (p.carry ? CARRY : 0) | (p.zero ? ZERO : 0) | (p.negative ? NEGATIVE : 0);

function setFlags(p: Processor, value: number) {
  p.carry = (value & CARRY) !== 0;
  p.zero = (value & ZERO) !== 0;
  p.negative = (value & NEGATIVE) !== 0;
}

/** PSHS and PULS have a byte with one bit for each register. PSHU and PULU use U as the stack. */
type Stack = "s" | "u";
const STACKED: readonly {
  push: (p: Processor, stack: Stack) => void;
  pull: (p: Processor, stack: Stack) => void;
}[] = [
  { push: (p, stack) => p.push(flags(p), stack), pull: (p, stack) => setFlags(p, p.pull(stack)) },
  { push: (p, stack) => p.push(p.a, stack), pull: (p, stack) => (p.a = p.pull(stack)) },
  { push: (p, stack) => p.push(p.b, stack), pull: (p, stack) => (p.b = p.pull(stack)) },
  { push: (p) => (p.hasFailed = true), pull: (p) => (p.hasFailed = true) },
  { push: (p, stack) => p.pushWord(p.x, stack), pull: (p, stack) => (p.x = p.pullWord(stack)) },
  { push: (p, stack) => p.pushWord(p.y, stack), pull: (p, stack) => (p.y = p.pullWord(stack)) },
  {
    push: (p, stack) => p.pushWord(p[otherStack(stack)], stack),
    pull: (p, stack) => (p[otherStack(stack)] = p.pullWord(stack)),
  },
  {
    push: (p, stack) => p.pushWord(p.programCounter, stack),
    pull: (p, stack) => (p.programCounter = p.pullWord(stack)),
  },
];

const otherStack = (stack: Stack): Stack => (stack === "s" ? "u" : "s");

const pushTo =
  (stack: Stack): Instruction =>
  (p) => {
    const registers = p.nextByte();
    for (let bit = STACKED.length - 1; bit >= 0; bit--) {
      if (registers & (1 << bit)) {
        STACKED[bit].push(p, stack);
      }
    }
  };
const pullFrom =
  (stack: Stack): Instruction =>
  (p) => {
    const registers = p.nextByte();
    for (const [bit, { pull }] of STACKED.entries()) {
      if (registers & (1 << bit)) {
        pull(p, stack);
      }
    }
  };

/**
 * The instructions that short functions use, by their code. An instruction
 * of two bytes has both in its code.
 */
export const INSTRUCTIONS: ReadonlyMap<number, Instruction> = new Map([
  ...byteInstructions("a", 0),
  ...byteInstructions("b", B_OFFSET),
  ...wordInstructions(),
  ...singleInstructions(),
  ...branches(),
  [0x0e, jump((p) => p.nextByte())],
  [0x6e, jump((p) => p.indexedAddress())],
  [0x7e, jump((p) => p.nextWord())],
  [0x16, jump(nextWordAhead)],
  [0x17, call(nextWordAhead)],
  [0x8d, call(nextByteAhead)],
  [0xad, call((p) => p.indexedAddress())],
  [0xbd, call((p) => p.nextWord())],
  [0x39, (p) => (p.programCounter = p.pullWord())],
  [0x1a, (p) => setFlags(p, flags(p) | p.nextByte())],
  [0x1c, (p) => setFlags(p, flags(p) & p.nextByte())],
  [0x1f, transfer],
  [0x34, pushTo("s")],
  [0x35, pullFrom("s")],
  [0x36, pushTo("u")],
  [0x37, pullFrom("u")],
  [0x3a, (p) => (p.x = (p.x + p.b) & 0xffff)],
  [0x3d, multiply],
  // LEAX, LEAY, LEAS and LEAU
  [0x30, (p) => (p.zero = (p.x = p.indexedAddress()) === 0)],
  [0x31, (p) => (p.zero = (p.y = p.indexedAddress()) === 0)],
  [0x32, (p) => (p.s = p.indexedAddress())],
  [0x33, (p) => (p.u = p.indexedAddress())],
] satisfies [number, Instruction][]);

/** Runs the instruction at the program counter. */
export function runInstruction(processor: Processor) {
  const first = processor.nextByte();
  const hasTwoBytes = first === 0x10 || first === 0x11;
  const code = hasTwoBytes ? (first << 8) | processor.nextByte() : first;
  const instruction = INSTRUCTIONS.get(code);
  if (instruction === undefined) {
    processor.hasFailed = true;
    return;
  }
  instruction(processor);
}
