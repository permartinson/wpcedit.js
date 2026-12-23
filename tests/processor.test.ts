/**
 * The small processor that runs the functions which show adjustments: every
 * instruction it has must do the same as on the processor of WPC-EMU.
 */
import { describe, expect, test } from "vitest";
import { INSTRUCTIONS, runInstruction } from "../src/processor/instructions.js";
import { Processor } from "../src/processor/Processor.js";
import { hex } from "../src/rom/hex.js";
import { makeCpu } from "./helpers/cpu.js";
import { makeRom } from "./helpers/madeUpRom.js";

/** The code is in the fixed area. */
const CODE = 0x9000;
const CODE_POSITION = 0x39000;
/** Without the last addresses, where one of them selects the page. */
const MEMORY_LENGTH = 0x3ff0;
const ROUNDS = 40;
/** The most bytes that an instruction has. */
const ROUND_LENGTH = 5;

/** Numbers that look random, but are the same every time. */
function randomNumbers(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >> 8) % limit;
  };
}

/** The bytes after the instruction: a mode for the index registers, or anything that is allowed. */
function operandFor(code: number, random: (limit: number) => number): number[] {
  const usesIndex =
    [0x30, 0x31, 0x32, 0x33].includes(code) || [6, 0xa, 0xe].includes((code & 0xf0) >> 4);
  if (code === 0x1f) {
    const kinds = [
      [0, 1, 2, 3, 4],
      [8, 9],
    ][random(2)];
    return [(kinds[random(kinds.length)] << 4) | kinds[random(kinds.length)]];
  }
  if ([0x34, 0x35, 0x36, 0x37].includes(code)) {
    return [random(0x100) & ~0x08];
  }
  if (!usesIndex) {
    // An address that is in the memory, also when only its first byte is used.
    return [random(0x3f), random(0x100)];
  }
  // Without what depends on the program counter, and with small offsets.
  const register = random(4) << 5;
  const modes = [random(0x20), 0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x88, 0x89, 0x8b];
  return [register | modes[random(modes.length)], random(2), random(0x100)];
}

const REGISTERS = { a: "regA", b: "regB", x: "regX", y: "regY", u: "regU", s: "regS" } as const;
const FLAGS = { carry: 1, zero: 4, negative: 8 } as const;

/** Both processors with the same memory, and the code of every round after each other. */
function makeProcessors(code: number, random: (limit: number) => number) {
  const first = code > 0xff ? [code >> 8, code & 0xff] : [code];
  const rounds = Array.from({ length: ROUNDS }, (_, i): [number, number[]] => [
    CODE_POSITION + ROUND_LENGTH * i,
    [...first, ...operandFor(code, random)],
  ]);
  const rom = makeRom(rounds);
  const memory = Uint8Array.from({ length: MEMORY_LENGTH }, () => random(0x100));
  const processor = new Processor(rom);
  memory.forEach((value, address) => processor.write(address, value));
  const cpu = makeCpu(
    (address, value) => (memory[address] = value),
    (address) =>
      address < MEMORY_LENGTH ? memory[address] : rom.byteAt(address - CODE + CODE_POSITION),
  );
  return { memory, processor, cpu };
}

describe("the processor", () => {
  const codes = [...INSTRUCTIONS.keys()].map((code): [string, number] => [hex(code), code]);

  test.each(codes)("runs %s as WPC-EMU does", (_, code) => {
    const random = randomNumbers(code + 1);
    const { memory, processor, cpu } = makeProcessors(code, random);
    for (let round = 0; round < ROUNDS; round++) {
      const start = CODE + ROUND_LENGTH * round;
      cpu.regPC = processor.programCounter = start;
      cpu.regDP = 0;
      cpu.regCC = 0;
      for (const [name, register] of Object.entries(REGISTERS)) {
        const value = name === "a" || name === "b" ? random(0x100) : 0x1000 + random(0x1000);
        cpu[register] = processor[name as keyof typeof REGISTERS] = value;
      }
      // An offset of 2 bytes in A and B has to be in the memory.
      cpu.regA = processor.a = processor.a & 7;
      for (const [name, bit] of Object.entries(FLAGS)) {
        const isSet = random(2) === 1;
        processor[name as keyof typeof FLAGS] = isSet;
        cpu.regCC |= isSet ? bit : 0;
      }
      cpu.step();
      runInstruction(processor);

      expect(processor.programCounter).toBe(cpu.regPC);
      for (const [name, register] of Object.entries(REGISTERS)) {
        expect(processor[name as keyof typeof REGISTERS], name).toBe(cpu[register]);
      }
      for (const [name, bit] of Object.entries(FLAGS)) {
        expect(processor[name as keyof typeof FLAGS], name).toBe((cpu.regCC & bit) !== 0);
      }
      expect(processor.hasFailed).toBe(false);
    }
    const isDifferent = memory.some((value, address) => value !== processor.read(address));
    expect(isDifferent).toBe(false);
  });

  test("fails for memory that nothing has been written to", () => {
    const processor = new Processor(makeRom([]));
    processor.write(0x100, 5);
    expect([processor.read(0x100), processor.hasFailed]).toEqual([5, false]);
    processor.read(0x101);
    expect(processor.hasFailed).toBe(true);
  });

  test("fails for a write to the ROM and for instructions that it doesn't have", () => {
    const processor = new Processor(makeRom([[CODE_POSITION, [0x3f]]]));
    processor.write(0x9000, 1);
    expect(processor.hasFailed).toBe(true);
    const other = new Processor(makeRom([[CODE_POSITION, [0x3f]]]));
    other.programCounter = CODE;
    runInstruction(other);
    expect(other.hasFailed).toBe(true);
  });
});
