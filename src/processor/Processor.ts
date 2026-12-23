import { BANKED_ADDRESS } from "../rom/layout.js";
import type { RomData } from "../rom/RomData.js";

export type ByteRegister = "a" | "b";
export type WordRegister = "d" | "x" | "y" | "u" | "s";
type IndexRegister = Exclude<WordRegister, "d">;

/** The order in the byte that follows an instruction with an index register. */
const INDEX_REGISTERS: readonly IndexRegister[] = ["x", "y", "u", "s"];
/** The bit in that byte that means that the address is read from the memory. */
const INDIRECT = 0x10;

/** Where the stack starts. It grows downwards. */
const STACK_START = 0x1700;
/** A write to this address selects the page at 0x4000. */
const PAGE_SELECT = 0x3ffc;

/**
 * The registers and memory of the 6809 processor in the games. The memory
 * is empty from the start: `hasFailed` becomes true when code reads
 * something that it hasn't written, since that depends on the machine and
 * how it is set up, or does anything else that isn't here. Nothing can be
 * known about the code after that.
 */
export class Processor {
  public a = 0;
  public b = 0;
  public x = 0;
  public y = 0;
  public u = 0;
  public s = STACK_START;
  public programCounter = 0;
  /** The game's number for the page that is at 0x4000. */
  public page = 0;
  public carry = false;
  public zero = false;
  public negative = false;
  public hasFailed = false;
  private readonly memory = new Map<number, number>();

  constructor(private readonly rom: RomData) {}

  /** The registers A and B together. */
  public get d(): number {
    return (this.a << 8) | this.b;
  }

  public set d(value: number) {
    this.a = value >> 8;
    this.b = value & 0xff;
  }

  /** The ROM is above the memory. */
  public read(address: number): number {
    const position = this.rom.addresses.toPosition(address, this.page);
    const value = position === undefined ? this.memory.get(address) : this.rom.byteAt(position);
    this.hasFailed ||= value === undefined;
    return value ?? 0;
  }

  public readWord(address: number): number {
    return (this.read(address) << 8) | this.read((address + 1) & 0xffff);
  }

  public write(address: number, value: number) {
    if (address === PAGE_SELECT) {
      this.page = value;
    } else if (address < BANKED_ADDRESS) {
      this.memory.set(address, value);
    } else {
      this.hasFailed = true;
    }
  }

  public writeWord(address: number, value: number) {
    this.write(address, value >> 8);
    this.write(address + 1, value & 0xff);
  }

  /** Goes past the next bytes of the code, and gives the address where they start. */
  public skip(length: number): number {
    const address = this.programCounter;
    this.programCounter = (address + length) & 0xffff;
    return address;
  }

  /** The next byte of the code. */
  public nextByte(): number {
    return this.read(this.skip(1));
  }

  public nextWord(): number {
    return this.readWord(this.skip(2));
  }

  /** The game can use U as a second stack. */
  public push(value: number, stack: "s" | "u" = "s") {
    this[stack] -= 1;
    this.write(this[stack], value);
  }

  public pushWord(value: number, stack: "s" | "u" = "s") {
    this.push(value & 0xff, stack);
    this.push(value >> 8, stack);
  }

  public pull(stack: "s" | "u" = "s"): number {
    this[stack] += 1;
    return this.read(this[stack] - 1);
  }

  public pullWord(stack: "s" | "u" = "s"): number {
    return (this.pull(stack) << 8) | this.pull(stack);
  }

  /** Sets the flags for a result of 1 byte, and gives it without what doesn't fit. */
  public byteResult(value: number): number {
    const byte = value & 0xff;
    this.zero = byte === 0;
    this.negative = byte > 0x7f;
    return byte;
  }

  /** The same for 2 bytes. */
  public wordResult(value: number): number {
    const word = value & 0xffff;
    this.zero = word === 0;
    this.negative = word > 0x7fff;
    return word;
  }

  /** The address that an instruction with an index register refers to. */
  public indexedAddress(): number {
    const mode = this.nextByte();
    const register = INDEX_REGISTERS[(mode >> 5) & 3];
    if (mode < 0x80) {
      return (this[register] + signed(mode & 0x1f, 5)) & 0xffff;
    }
    const address = this.addressFor(mode & 0x0f, register) & 0xffff;
    return mode & INDIRECT ? this.readWord(address) : address;
  }

  private addressFor(mode: number, register: IndexRegister): number {
    const start = this[register];
    switch (mode) {
      case 0x0:
      case 0x1:
        this[register] = start + mode + 1;
        return start;
      case 0x2:
      case 0x3:
        this[register] = start - (mode - 1);
        return this[register];
      case 0x4:
        return start;
      case 0x5:
        return start + signed(this.b, 8);
      case 0x6:
        return start + signed(this.a, 8);
      case 0x8:
        return start + signed(this.nextByte(), 8);
      case 0x9:
        return start + this.nextWord();
      case 0xb:
        return start + this.d;
      case 0xf:
        return this.nextWord();
      default:
        this.hasFailed = true;
        return start;
    }
  }
}

/** The number that some bits stand for, when the highest one means that it is negative. */
export function signed(value: number, bits: number): number {
  return value >> (bits - 1) ? value - (1 << bits) : value;
}
