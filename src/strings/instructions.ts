import type { RomData } from "../rom/RomData.js";

/** The instructions of the 6809 processor that load and use string addresses. */
export const Opcode = {
  /** LDX #value. The value is the 2 bytes after it. */
  ldx: 0x8e,
  ldd: 0xcc,
  ldu: 0xce,
  /** The two bytes of LDY #value. */
  ldy: [0x10, 0x8e],
  /** JSR address */
  jsr: 0xbd,
} as const;

/** The length of LDX, LDD and LDU #value, and of JSR address. */
export const INSTRUCTION_LENGTH = 3;

/** The positions of all bytes in the ROM that can be an LDX #value. */
export function* findLdx(rom: RomData): Generator<number> {
  // The last bytes are the 6809 vectors, not code.
  const end = rom.size - 10;
  let position = rom.data.indexOf(Opcode.ldx);
  while (position >= 0 && position < end) {
    yield position;
    position = rom.data.indexOf(Opcode.ldx, position + 1);
  }
}

/**
 * The position that an LDX #address refers to: in the fixed area, or in the
 * same banked page as the instruction.
 */
export function ldxTarget(rom: RomData, position: number): number | undefined {
  const { addresses } = rom;
  return addresses.toPosition(
    rom.wordAt(position + 1),
    addresses.wpcPage(addresses.pageOf(position)),
  );
}

/** The bytes of a string up to the 0x00 that ends it, or undefined if it is longer than `maxLength`. */
export function readString(
  rom: RomData,
  position: number,
  maxLength: number,
): Uint8Array | undefined {
  const length = rom.data.subarray(position, position + maxLength + 1).indexOf(0);
  return length < 0 ? undefined : rom.data.subarray(position, position + length);
}
