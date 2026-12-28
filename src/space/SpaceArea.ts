import type { Range } from "./ranges.js";

/**
 * What an area of the ROM is: `used` by something the library knows
 * (strings, tables, images, fonts), `free` to write in, or `unknown`
 * (mostly the game's code), which is never written to.
 */
export type SpaceKind = "used" | "free" | "unknown";

/**
 * What a used area holds. `scoreTable` is the scores in `rom.scores`,
 * `soundTable` the calls in `rom.soundCalls` with their lists, `codeTable`
 * the tables with codes in `rom.buttonCodes`, and `hardwareTable` the ones
 * of `rom.lamps`, `rom.switches` and `rom.solenoids`. `system` is the
 * checksum and the 6809 vectors at the end of the ROM; `changed` is bytes
 * changed since the ROM was loaded that the library doesn't know as a
 * structure. `added` is the area that `rom.strings.add()` writes in: its
 * marker and the strings after it, also in a ROM that was changed and saved
 * earlier.
 */
export type SpaceUse =
  | "string"
  | "stringTable"
  | "scoreTable"
  | "soundTable"
  | "codeTable"
  | "hardwareTable"
  | "pointerList"
  | "image"
  | "graphicsTable"
  | "font"
  | "fontTable"
  | "system"
  | "added"
  | "changed";

/** An area of the ROM, from `start` up to (not including) `end`. */
export interface SpaceArea {
  readonly start: number;
  readonly end: number;
  readonly kind: SpaceKind;
  /** For `used` areas: what is there. */
  readonly use?: SpaceUse;
}

/** How a 16 kB page of the ROM is used, in bytes. */
export interface PageSpace {
  /** The number of the page: its ROM position divided by 0x4000. */
  readonly page: number;
  /** The page number the game uses (the WPC page register). The fixed area has 0xFF. */
  readonly wpcPage: number;
  readonly used: number;
  readonly free: number;
  readonly unknown: number;
}

/** How the whole ROM is used, in bytes, and per page. */
export interface SpaceSummary {
  readonly size: number;
  readonly used: number;
  readonly free: number;
  readonly unknown: number;
  readonly pages: readonly PageSpace[];
}

/** A part of the ROM that the library knows what it holds. */
export interface KnownArea extends Range {
  readonly use: SpaceUse;
}
