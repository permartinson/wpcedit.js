import { FIXED_ADDRESS } from "../rom/layout.js";
import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData, RomWrite } from "../rom/RomData.js";
import { WpcEditError } from "../WpcEditError.js";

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
const VERSION_TEXTS: Readonly<Record<VersionStyle, RegExp>> = {
  decimal: /^\d{1,2}\.\d{1,2}$/,
  number: /^\d{1,2}$/,
};
const CHECKSUM_LOW_BYTE = 0xffef;
/** LDA $FFBE; LDB $FFBF */
const LOAD_DECIMAL_VERSION: BytePattern = [0xb6, 0xff, 0xbe, 0xf6, 0xff, 0xbf];
/** LDA $FFEF */
const LOAD_CHECKSUM: BytePattern = [0xb6, 0xff, 0xef];

/** The version that the game shows, or undefined if it can't be told. */
export function readVersion(rom: RomData): GameVersion | undefined {
  if (hasCode(rom, LOAD_DECIMAL_VERSION)) {
    const whole = decimalDigits(rom.byteAt(fixedPosition(rom, DECIMAL_VERSION)));
    const decimals = decimalDigits(rom.byteAt(fixedPosition(rom, DECIMAL_VERSION + 1)));
    return whole === undefined || decimals === undefined
      ? undefined
      : { style: "decimal", text: `${Number(whole)}.${decimals.replace(/0$/, "")}` };
  }
  const number = decimalDigits(rom.byteAt(fixedPosition(rom, CHECKSUM_LOW_BYTE)));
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

/** What to change to make the game show another version. */
export interface VersionChange {
  readonly writes: readonly RomWrite[];
  /** The version for the checksum, as in `RomChecksum.update()`. */
  readonly checksumVersion: number;
}

export function changeVersion(rom: RomData, text: string): VersionChange {
  const current = readVersion(rom);
  if (current === undefined) {
    throw new WpcEditError("not-found", "Can't tell where the game has its version.");
  }
  if (!VERSION_TEXTS[current.style].test(text)) {
    const expected = current.style === "decimal" ? "such as 1.0 or 1.09" : "from 0 to 99";
    throw new WpcEditError("invalid-version", `The version must be a number ${expected}.`);
  }
  if (current.style === "number") {
    return { writes: [], checksumVersion: Number(text) };
  }
  const [whole, decimals] = text.split(".");
  const bytes = new Uint8Array(
    [whole, decimals.padEnd(2, "0")].map((digits) => parseInt(digits, 16)),
  );
  return {
    writes: [{ address: fixedPosition(rom, DECIMAL_VERSION), bytes }],
    // The checksum has room for the last digit before the point and the first after it.
    checksumVersion: Number(whole.slice(-1) + decimals[0]),
  };
}

function fixedPosition(rom: RomData, address: number): number {
  return rom.addresses.fixedStart + address - FIXED_ADDRESS;
}
