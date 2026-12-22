import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";

/** An instruction that loads the address of a pointer list. */
export interface ListLoad {
  readonly codeAddress: number;
  /** The address of the list, as the game's code sees it. */
  readonly wpcAddress: number;
}

/** The game's string lookup function, and what it tells about the strings. */
export interface LookupFunction {
  readonly address: number;
  readonly lists: Readonly<Record<"game" | "menu" | "diag", ListLoad>>;
  /** The number of languages. */
  readonly languages: number;
  /** The position of the function that moves X to the pointer for the current language. */
  readonly languageFunction: number;
}

/**
 * The lookup function (`$A3F0` in Indiana Jones L-7), which chooses the
 * pointer list from the highest bits of the string number:
 *
 *   TFR X,D; TSTA; BMI +5; LDX #game; BRA; LDX #diag; BITA #$40; BNE;
 *   LDX #menu; ANDA #$3F; BSR language function
 */
// prettier-ignore
const LOOKUP: BytePattern = [
  0x1f, 0x10, 0x4d, 0x2b, null, 0x8e, null, null, 0x20, null, 0x8e, null, null,
  0x85, 0x40, 0x26, null, 0x8e, null, null, 0x84, 0x3f, 0x8d, null,
];
/** Where the instructions are in the lookup function. */
const LOAD_GAME = 5;
const LOAD_DIAG = 10;
const LOAD_MENU = 17;

/** CMPA #highest language; BHI; LDB #3; MUL (in the language function) */
const LANGUAGE_CHECK: BytePattern = [0x81, null, 0x22, null, 0xc6, 0x03, 0x3d];
const LANGUAGE_CHECK_WITHIN = 16;

/** Finds the lookup function, or gives undefined if there isn't exactly one. */
export function findLookupFunction(rom: RomData): LookupFunction | undefined {
  const matches = [...findPattern(rom, LOOKUP, rom.addresses.fixedStart)];
  if (matches.length !== 1) {
    return undefined;
  }
  const [address] = matches;
  const load = (offset: number): ListLoad => ({
    codeAddress: address + offset,
    wpcAddress: rom.wordAt(address + offset + 1),
  });
  const end = address + LOOKUP.length;
  const languageFunction = end + signedByte(rom.byteAt(end - 1));
  return {
    address,
    lists: { game: load(LOAD_GAME), diag: load(LOAD_DIAG), menu: load(LOAD_MENU) },
    languages: countLanguages(rom, languageFunction),
    languageFunction,
  };
}

function signedByte(byte: number): number {
  return byte > 0x7f ? byte - 0x100 : byte;
}

function countLanguages(rom: RomData, languageFunction: number): number {
  const { value: check } = findPattern(rom, LANGUAGE_CHECK, languageFunction).next();
  const isInFunction = check !== undefined && check < languageFunction + LANGUAGE_CHECK_WITHIN;
  return isInFunction ? rom.byteAt(check + 1) + 1 : 1;
}
