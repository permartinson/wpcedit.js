import type { RomData } from "../rom/RomData.js";
import type { Range } from "../space/ranges.js";

/** A code as it is in the ROM. All values are ROM positions but the numbers. */
export interface CodeData {
  readonly numbers: readonly number[];
  readonly address: number;
  readonly handlerAddress: number;
  /** The addresses in the game's memory that the numbers are compared with, if they are known. */
  readonly counters?: readonly number[];
}

/** Codes that are stored together. */
export interface CodeTable {
  /** What the table takes, or undefined if the numbers are a part of the game's code. */
  readonly area: Range | undefined;
  readonly codes: readonly CodeData[];
}

/** Z, since most numbers stand for letters. Nobody presses a button more often. */
export const HIGHEST_NUMBER = 26;

/** The position that a 2-byte address refers to, from code or a table at a position. */
export function followAddress(rom: RomData, from: number, address: number): number | undefined {
  return rom.addresses.toPosition(address, rom.addresses.toPointer(from).page);
}

/** The position that a branch goes to: its last byte is the distance from the next instruction. */
export function branchTarget(rom: RomData, distanceAt: number): number {
  const distance = rom.byteAt(distanceAt);
  return distanceAt + 1 + (distance > 0x7f ? distance - 0x100 : distance);
}
