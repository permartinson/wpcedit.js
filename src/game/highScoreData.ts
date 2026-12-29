import { findPattern } from "../rom/pattern.js";
import type { BytePattern } from "../rom/pattern.js";
import type { RomData } from "../rom/RomData.js";
import { findReplacements, readAdjustment, readSystemAdjustments } from "./adjustmentEntries.js";
import type { AdjustmentEntry } from "./adjustmentEntries.js";
import { asciiAt, CHAMPION_INITIALS_LENGTH } from "./directory.js";
import { fromBcd } from "./bcd.js";
import type { GameDirectory } from "./directory.js";
import { countryPresets, runPresets } from "./presets.js";

/** The champion and high scores 1-4. */
export const HIGH_SCORE_COUNT = 5;

/** Where a high score is in the ROM, and what it can be. */
export interface HighScorePlace {
  /** The 3 bytes of the initials. */
  readonly initialsAddress: number;
  readonly initials: string;
  /** The positions of the score: in the game's table, and in presets for some countries. */
  readonly scoreAddresses: readonly number[];
  /** The values that can be written, in the game's unit. */
  readonly lowest: number;
  readonly highest: number;
}

export interface HighScoreData {
  /** What 1 in the ROM stands for on the display. */
  readonly unit: number;
  readonly places: readonly HighScorePlace[];
  /** The scores in the game's unit, for the USA. */
  readonly scores: readonly number[];
  /** The scores that the game has instead in some countries. */
  readonly variants: readonly (readonly number[])[];
}

/** The adjustments BACKUP CHAMPION and BACKUP HSTD 1-4, before the game's own version of them. */
const BACKUP_LOWEST = 0;
const BACKUP_HIGHEST = 0x9990;

/**
 * The function that shows a score writes the adjustment's 2 bytes into an
 * empty score: LDX #end; LDD ,U; STD offset,X; LEAX -length,X; LDA #length;
 * LEAY 3,Y
 */
const SHOW_SCORE: BytePattern = [
  0x8e,
  null,
  null,
  0xec,
  0xc4,
  0xed,
  null,
  0x30,
  null,
  0x86,
  null,
  0x31,
  0x23,
];
const SHOW_SCORE_OFFSET = 6;
const SHOW_SCORE_LENGTH = 10;

/** Finds the high scores, or gives undefined if anything about them isn't as expected. */
export function readHighScores(rom: RomData, directory: GameDirectory): HighScoreData | undefined {
  const unit = findScoreFormat(rom)?.unit;
  const backups = findBackups(rom, directory);
  if (unit === undefined || backups === undefined) {
    return undefined;
  }
  const { first, adjustments } = backups;
  const countries = countryPresets(rom).map((presets) =>
    scoreAddresses(rom, directory, presets, first, adjustments),
  );
  const tables = countries.map((addresses) =>
    inGameOrder(addresses.map((found) => bcdAt(rom, found[found.length - 1]))),
  );
  const [scores] = tables;
  if (tables.flat().includes(NaN)) {
    return undefined;
  }
  return {
    unit,
    places: adjustments.map(({ lowest, highest }, place) => ({
      ...initialsOf(rom, directory, place),
      scoreAddresses: [...new Set(countries.flatMap((addresses) => addresses[place]))],
      lowest: fromBcd(lowest),
      highest: fromBcd(highest),
    })),
    scores,
    variants: differentTables(tables),
  };
}

/** How the game has a score in its memory, with two digits in each byte. */
export interface ScoreFormat {
  readonly length: number;
  /** What 1 in an adjustment stands for on the display. */
  readonly unit: number;
}

/**
 * The 5-bit offset of STD tells how many digits come after the 2 bytes in the
 * score. A game can have several copies of the function, if all do the same.
 */
export function findScoreFormat(rom: RomData): ScoreFormat | undefined {
  const [code, ...copies] = [...findPattern(rom, SHOW_SCORE)];
  if (code === undefined || !copies.every((copy) => isSameFunction(rom, code, copy))) {
    return undefined;
  }
  const bytesFromEnd = 0x20 - rom.byteAt(code + SHOW_SCORE_OFFSET);
  return bytesFromEnd >= 2 && bytesFromEnd <= 0x10
    ? { length: rom.byteAt(code + SHOW_SCORE_LENGTH), unit: 100 ** (bytesFromEnd - 2) }
    : undefined;
}

function isSameFunction(rom: RomData, position: number, other: number): boolean {
  return SHOW_SCORE.every((_, i) => rom.byteAt(position + i) === rom.byteAt(other + i));
}

/**
 * The five adjustments that are the scores: the only five in a row that are
 * shown the same way and go from 0 to 9990. The game's own versions of them
 * are used where it has any.
 */
export function findBackups(
  rom: RomData,
  directory: GameDirectory,
): { first: number; adjustments: AdjustmentEntry[] } | undefined {
  const all = readSystemAdjustments(rom, directory);
  const isBackup = (adjustment: AdjustmentEntry | undefined, showFunction: number | undefined) =>
    adjustment?.lowest === BACKUP_LOWEST &&
    adjustment.highest === BACKUP_HIGHEST &&
    adjustment.showFunction === showFunction;
  const first = all.findIndex(({ showFunction }, number) =>
    Array.from({ length: HIGH_SCORE_COUNT }, (_, i) => all[number + i]).every((adjustment) =>
      isBackup(adjustment, showFunction),
    ),
  );
  if (first < 0) {
    return undefined;
  }
  const replacements = findReplacements(rom);
  const adjustments = all.slice(first, first + HIGH_SCORE_COUNT).map((original, place) => {
    const address = replacements.get(first + place);
    const own = address === undefined ? undefined : readAdjustment(rom, address);
    return own && own.showFunction === original.showFunction ? own : original;
  });
  return { first, adjustments };
}

/** For each place, the positions of the values that are set, in order. The last one counts. */
function scoreAddresses(
  rom: RomData,
  directory: GameDirectory,
  presets: readonly number[],
  first: number,
  adjustments: readonly AdjustmentEntry[],
): number[][] {
  const values = runPresets(rom, directory, presets);
  return adjustments.map(({ address }, place) => [
    address,
    ...values
      .filter(({ isSystem, number }) => isSystem && number === first + place)
      .map((value) => value.address),
  ]);
}

/** The game sorts scores 1-4. One game has them from the lowest to the highest in the ROM. */
function inGameOrder([champion, ...others]: readonly number[]): number[] {
  return [champion, ...others.sort((a, b) => b - a)];
}

function differentTables([usual, ...others]: readonly (readonly number[])[]): number[][] {
  const different = new Map(others.map((scores) => [scores.join(), [...scores]]));
  different.delete(usual.join());
  return [...different.values()];
}

function initialsOf(rom: RomData, directory: GameDirectory, place: number) {
  const initialsAddress =
    place === 0
      ? directory.championInitials
      : directory.initials + CHAMPION_INITIALS_LENGTH * (place - 1);
  return { initialsAddress, initials: asciiAt(rom, initialsAddress, CHAMPION_INITIALS_LENGTH) };
}

function bcdAt(rom: RomData, position: number): number {
  return fromBcd(rom.wordAt(position));
}
