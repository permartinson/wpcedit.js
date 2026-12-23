import type { RomData, RomWrite } from "../rom/RomData.js";
import { WpcEditError } from "../WpcEditError.js";
import type { GameDirectory } from "./directory.js";
import { readHighScores } from "./highScoreData.js";
import type { HighScoreData, HighScorePlace } from "./highScoreData.js";

/** One of the high scores that the game starts with. */
export interface HighScore {
  /** 3 letters or spaces. */
  readonly initials: string;
  /** The whole score, as on the display. */
  readonly score: number;
  /** The lowest and highest score that can be in this place. */
  readonly minScore: number;
  readonly maxScore: number;
}

/** What to change in a high score. What is left out stays as it is. */
export interface HighScoreChange {
  /** 3 characters: A-Z or space. */
  readonly initials?: string;
  /** The whole score, as on the display. */
  readonly score?: number;
}

/** What the high scores need from the `Rom`. */
export interface HighScoreHost {
  readonly rom: RomData;
  directory(): GameDirectory | undefined;
  write(writes: readonly RomWrite[]): void;
}

const INITIALS = /^[A-Z ]{3}$/;
const PLACE_NAMES: readonly string[] = [
  "The champion",
  "High score 1",
  "High score 2",
  "High score 3",
  "High score 4",
];

/**
 * The high scores that the game starts with after a factory reset: the
 * champion (0) and high scores 1-4. A game that is already set up keeps the
 * ones in its memory. There are none (`count` is 0) if they can't be found
 * in a ROM.
 */
export class HighScores {
  private data: HighScoreData | undefined;
  private isRead = false;

  constructor(private readonly host: HighScoreHost) {}

  /** Forgets the scores after the ROM data has changed. @internal */
  public invalidate() {
    this.data = undefined;
    this.isRead = false;
  }

  /** 5, or 0 if the high scores can't be found. */
  public get count(): number {
    return this.read()?.places.length ?? 0;
  }

  /** What every score has to be a multiple of, for example 1000000. */
  public get unit(): number | undefined {
    return this.read()?.unit;
  }

  /** The champion (0) or high score 1-4, or undefined if there is none. */
  public get(index: number): HighScore | undefined {
    const data = this.read();
    const place = data?.places[index];
    return (
      data &&
      place && {
        initials: place.initials,
        score: data.scores[index] * data.unit,
        minScore: place.lowest * data.unit,
        maxScore: place.highest * data.unit,
      }
    );
  }

  public *[Symbol.iterator](): Generator<HighScore> {
    for (let index = 0; index < this.count; index++) {
      const highScore = this.get(index);
      if (highScore) {
        yield highScore;
      }
    }
  }

  /**
   * The five scores that the game has instead in some countries, which are
   * set with switches on its CPU board. Empty in most games.
   */
  public get variants(): readonly (readonly number[])[] {
    const data = this.read();
    return data?.variants.map((scores) => scores.map((score) => score * data.unit)) ?? [];
  }

  /**
   * Changes the champion (0) or high score 1-4. A new score applies to all
   * countries: all five scores are written to every list that the game has.
   * Throws, and changes nothing, if the score isn't a multiple of `unit`, is
   * outside `minScore` and `maxScore`, or is higher than the one in the place
   * above or lower than the one below. Use `editAll()` to change several
   * scores at once.
   */
  public edit(index: number, change: HighScoreChange) {
    if (this.get(index) === undefined) {
      throw new WpcEditError("not-found", `There is no high score ${index}.`);
    }
    this.editAll(Array.from({ length: this.count }, (_, i) => (i === index ? change : {})));
  }

  /** Changes several high scores at once, the champion first. See `edit()`. */
  public editAll(changes: readonly HighScoreChange[]) {
    const data = this.read();
    if (data === undefined || changes.length > data.places.length) {
      throw new WpcEditError("not-found", `There are only ${this.count} high scores to change.`);
    }
    const writes = changes.flatMap(({ initials }, index) =>
      initials === undefined ? [] : [writeInitials(data.places[index], initials)],
    );
    if (changes.some(({ score }) => score !== undefined)) {
      const scores = data.places.map((place, index) => {
        const score = changes[index]?.score;
        return score === undefined
          ? data.scores[index]
          : toGameUnit(score, data.unit, place, PLACE_NAMES[index]);
      });
      requireOrder(scores);
      writes.push(...data.places.flatMap((place, index) => writeScore(place, scores[index])));
    }
    this.host.write(writes);
  }

  private read(): HighScoreData | undefined {
    if (!this.isRead) {
      const directory = this.host.directory();
      this.data = directory && readHighScores(this.host.rom, directory);
      this.isRead = true;
    }
    return this.data;
  }
}

function writeInitials({ initialsAddress }: HighScorePlace, initials: string): RomWrite {
  if (!INITIALS.test(initials)) {
    throw new WpcEditError(
      "invalid-text",
      `The initials must be 3 characters, A-Z or space, not "${initials}".`,
    );
  }
  return { address: initialsAddress, bytes: new TextEncoder().encode(initials) };
}

/** The score as the game has it in the ROM. Throws if it can't be there. */
function toGameUnit(score: number, unit: number, place: HighScorePlace, name: string): number {
  const value = score / unit;
  if (!Number.isInteger(value)) {
    throw new WpcEditError("invalid-score", `${name} must be a multiple of ${unit}.`);
  }
  if (value < place.lowest || value > place.highest) {
    throw new WpcEditError(
      "invalid-score",
      `${name} must be between ${place.lowest * unit} and ${place.highest * unit}.`,
    );
  }
  return value;
}

function requireOrder(scores: readonly number[]) {
  const tooHigh = scores.findIndex((score, index) => index > 0 && score > scores[index - 1]);
  if (tooHigh > 0) {
    throw new WpcEditError(
      "invalid-score",
      `${PLACE_NAMES[tooHigh]} can't be higher than the score above it.`,
    );
  }
}

/** The decimal digits of the score are the hex digits of its 2 bytes. */
function writeScore({ scoreAddresses }: HighScorePlace, value: number): RomWrite[] {
  const digits = parseInt(String(value), 16);
  const bytes = new Uint8Array([digits >> 8, digits & 0xff]);
  return scoreAddresses.map((address) => ({ address, bytes }));
}
