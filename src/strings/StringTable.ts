/**
 * Where the game's code finds a string table:
 * - `game`, `menu`, `diag`: the three pointer lists of the game's string
 *   lookup function (Garrett Lee's notes on Indiana Jones L-7, `$A3F0`).
 * - `list`: a pointer list of its own, one table per language, that the code
 *   loads before it calls the game's language function.
 * - `code`: the code loads the address of the text directly.
 */
export type StringSource = "game" | "menu" | "diag" | "list" | "code";

/** One string in a table. All addresses are positions in the ROM file. */
export interface RomString {
  /** The position in the table (0 for strings the code loads directly). */
  readonly index: number;
  /** The position of the first byte of the string in the ROM. */
  readonly address: number;
  /** The bytes of the string, without the 0x00 at the end. */
  readonly bytes: Uint8Array;
  /** The bytes as text. See `escapeText()`. */
  readonly text: string;
  /** The number of bytes, without the 0x00 at the end. */
  readonly length: number;
  /**
   * The number of bytes that fit at the address: the length, plus the 0x00
   * or 0xFF padding up to the next known string or table in the same page.
   * Strings are packed tightly, so it is nearly always the same as length.
   */
  readonly maxLength: number;
  /** The index of an earlier entry in the same table that points to the same string. */
  readonly sameAs?: number;
  /** For `code` strings: the position of the instruction that loads the address. */
  readonly codeAddress?: number;
  /**
   * The position of the 2-byte WPC address that points to this string: in
   * the table (or quiz table), or right after the `LDX` of a `code` string.
   * `rom.strings.move()` changes it.
   */
  readonly pointerAddress: number;
  /**
   * For `code` strings that the code loads in more than one place: the
   * positions of the other addresses, which `rom.strings.move()` changes too.
   */
  readonly otherPointerAddresses?: readonly number[];
}

/** A string table, as the game's code finds it. */
export interface StringTable {
  readonly source: StringSource;
  /** The number of the group in its pointer list (0 for `code`). */
  readonly group: number;
  /** The language (0 = the first, English), or null when the code doesn't choose one. */
  readonly language: number | null;
  /** The position of the table in the ROM (-1 for `code`, which has no table). */
  readonly address: number;
  /** The position of the 3-byte pointer to the table (-1 when there is none). */
  readonly pointerAddress: number;
  /** The position of the instruction that loads the pointer list (-1 when there is none). */
  readonly codeAddress: number;
  readonly entries: readonly RomString[];
}

/** A string as it is found, before it is compared with the other strings. */
export type FoundString = Pick<RomString, "index" | "address" | "bytes" | "pointerAddress"> &
  Partial<Pick<RomString, "codeAddress" | "otherPointerAddresses">>;

/** A table as it is found. */
export type FoundStringTable = Omit<StringTable, "entries"> & {
  readonly entries: readonly FoundString[];
};
