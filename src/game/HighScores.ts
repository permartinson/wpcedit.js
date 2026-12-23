import type { RomData } from "../rom/RomData.js";
import type { GameDirectory } from "./directory.js";
import { readHighScores } from "./highScoreData.js";
import type { HighScoreData } from "./highScoreData.js";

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

/** What the high scores need from the `Rom`. */
export interface HighScoreHost {
  readonly rom: RomData;
  directory(): GameDirectory | undefined;
}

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

  private read(): HighScoreData | undefined {
    if (!this.isRead) {
      const directory = this.host.directory();
      this.data = directory && readHighScores(this.host.rom, directory);
      this.isRead = true;
    }
    return this.data;
  }
}
