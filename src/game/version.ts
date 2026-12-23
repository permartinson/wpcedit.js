import { FIXED_ADDRESS } from "../rom/layout.js";
import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";

/**
 * How a game shows its version: `decimal`, such as 1.09, or `number`, such
 * as 5 for L-5.
 */
export type VersionStyle = "decimal" | "number";

export interface GameVersion {
  readonly style: VersionStyle;
  readonly text: string;
}

/**
 * Newer games have their version in 2 bytes, in decimal digits: 0x01 0x09 is
 * 1.09 and 0x01 0x10 is 1.1. Older games show the last byte of the checksum.
 */
const DECIMAL_VERSION = 0xffbe;
const CHECKSUM_LOW_BYTE = 0xffef;
/** LDA $FFBE; LDB $FFBF */
const LOAD_DECIMAL_VERSION: BytePattern = [0xb6, 0xff, 0xbe, 0xf6, 0xff, 0xbf];
/** LDA $FFEF */
const LOAD_CHECKSUM: BytePattern = [0xb6, 0xff, 0xef];

/** The version that the game shows, or undefined if it can't be told. */
export function readVersion(rom: RomData): GameVersion | undefined {
  const position = (address: number) => rom.addresses.fixedStart + address - FIXED_ADDRESS;
  if (hasCode(rom, LOAD_DECIMAL_VERSION)) {
    const whole = decimalDigits(rom.byteAt(position(DECIMAL_VERSION)));
    const decimals = decimalDigits(rom.byteAt(position(DECIMAL_VERSION + 1)));
    return whole === undefined || decimals === undefined
      ? undefined
      : { style: "decimal", text: `${Number(whole)}.${decimals.replace(/0$/, "")}` };
  }
  const number = decimalDigits(rom.byteAt(position(CHECKSUM_LOW_BYTE)));
  return number !== undefined && hasCode(rom, LOAD_CHECKSUM)
    ? { style: "number", text: String(Number(number)) }
    : undefined;
}

function hasCode(rom: RomData, pattern: BytePattern): boolean {
  return !findPattern(rom, pattern).next().done;
}

/** The two decimal digits of a byte, or undefined if it has others. */
function decimalDigits(byte: number): string | undefined {
  const digits = byte.toString(16).padStart(2, "0");
  return /^\d\d$/.test(digits) ? digits : undefined;
}
