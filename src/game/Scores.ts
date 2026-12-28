import type { RomData, RomWrite } from "../rom/RomData.js";
import { WpcEditError } from "../WpcEditError.js";
import { fromBcd, toBcd } from "./bcd.js";
import { SCORE_LENGTH } from "./directory.js";
import type { DirectoryTable, GameDirectory } from "./directory.js";

/** What the scores need from the `Rom`. */
export interface ScoresHost {
  readonly rom: RomData;
  directory(): GameDirectory | undefined;
  write(writes: readonly RomWrite[]): void;
}

/** 8 decimal digits. */
const HIGHEST_SCORE = 99_999_999;

/**
 * The table of scores that the game gives for hits and events. The game's
 * code refers to them by number, from 1. The ROM doesn't tell what they are
 * for, and the same score can be used in several places. Games also have
 * scores that aren't in the table but in their code.
 */
export class Scores {
  constructor(private readonly host: ScoresHost) {}

  /** The number of scores: they are 1 to `count`. 0 if the table can't be found. */
  public get count(): number {
    // The game never uses entry 0.
    return Math.max(0, (this.table?.count ?? 0) - 1);
  }

  /** The score with a number, or undefined if there is none. */
  public get(number: number): number | undefined {
    const position = this.addressOf(number);
    return position === undefined ? undefined : fromBcd(this.host.rom.longAt(position));
  }

  /** The ROM position of the score with a number, or undefined if there is none. */
  public addressOf(number: number): number | undefined {
    const { table } = this;
    return table && Number.isInteger(number) && number >= 1 && number < table.count
      ? table.entries + SCORE_LENGTH * number
      : undefined;
  }

  /** The numbers and their scores. */
  public *[Symbol.iterator](): Generator<[number: number, score: number]> {
    for (let number = 1; number <= this.count; number++) {
      const score = this.get(number);
      if (score !== undefined) {
        yield [number, score];
      }
    }
  }

  /**
   * Changes the score with a number, everywhere the game uses it. Throws,
   * and changes nothing, if it isn't a whole number from 0 to 99,999,999.
   */
  public edit(number: number, score: number) {
    const address = this.addressOf(number);
    if (address === undefined) {
      throw new WpcEditError("not-found", `There is no score ${number}.`);
    }
    if (!Number.isInteger(score) || score < 0 || score > HIGHEST_SCORE) {
      throw new WpcEditError(
        "invalid-score",
        `A score must be a whole number from 0 to ${HIGHEST_SCORE}, not ${score}.`,
      );
    }
    const bytes = new Uint8Array(SCORE_LENGTH);
    new DataView(bytes.buffer).setUint32(0, toBcd(score));
    this.host.write([{ address, bytes }]);
  }

  private get table(): DirectoryTable | undefined {
    return this.host.directory()?.scores;
  }
}
