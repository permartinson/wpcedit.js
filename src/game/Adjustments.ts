import type { RomData } from "../rom/RomData.js";
import type { RomStrings } from "../strings/RomStrings.js";
import { readAdjustments } from "./adjustmentData.js";
import type { AdjustmentData } from "./adjustmentData.js";
import type { GameDirectory } from "./directory.js";

/**
 * What the default value of an adjustment depends on: the country that the
 * machine is set for, or the prices, which the game sets in its own way.
 */
export type DefaultCondition = "country" | "pricing";

/** One of the adjustments in the service menu of the game. */
export interface Adjustment {
  /** The number in the menu, from 1. */
  readonly number: number;
  /** The name in the menu, for example `TROLL DIFFICULTY`. */
  readonly name: string;
  /** The value after a factory reset, for the USA. Scores are whole, as on the display. */
  readonly defaultValue: number;
  /** The other values that it can have after a factory reset, in other countries. */
  readonly defaultVariants: readonly number[];
  /**
   * What the default value depends on, or undefined if it is the same
   * everywhere. With `pricing`, a machine can have a value that isn't in
   * `defaultValue` or `defaultVariants`.
   */
  readonly defaultDependsOn: DefaultCondition | undefined;
  /** The lowest and highest value. The default value can be outside them. */
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** What the values are called, from `min` to `max`. Undefined if they are numbers. */
  readonly choices: readonly string[] | undefined;
  /**
   * A value as the menu shows it, for example `MEDIUM`, `15 MINUTES`, `OFF`
   * or `50,000,000`. Only the number if the ROM doesn't tell more.
   */
  format(value: number): string;
}

/** What the adjustments need from the `Rom`. */
export interface AdjustmentHost {
  readonly rom: RomData;
  readonly strings: RomStrings;
  directory(): GameDirectory | undefined;
}

/**
 * The adjustments in the service menu, and the values they have after a
 * factory reset. A machine that is set up has its own values in its memory.
 * There are none if they can't be found in a ROM.
 */
export class Adjustments {
  private data: AdjustmentData | undefined;

  constructor(private readonly host: AdjustmentHost) {}

  /** Forgets the adjustments after the ROM data has changed. @internal */
  public invalidate() {
    this.data = undefined;
  }

  /** The adjustments that only this game has, in the order of its menu. */
  public get game(): readonly Adjustment[] {
    return this.read().game;
  }

  /** The adjustments that all games have, such as `BALLS PER GAME`. */
  public get standard(): readonly Adjustment[] {
    return this.read().standard;
  }

  private read(): AdjustmentData {
    const { rom, strings } = this.host;
    const directory = this.host.directory();
    this.data ??= (directory && readAdjustments(rom, strings, directory)) ?? {
      game: [],
      standard: [],
    };
    return this.data;
  }
}
