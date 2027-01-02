import { AdjustmentAdder } from "./AdjustmentAdder.js";
import type { AdderHost } from "./AdjustmentAdder.js";
import { readAdjustments } from "./adjustmentData.js";
import type { AdjustmentData } from "./adjustmentData.js";
import { findAdjustmentMemory, VALUE_LENGTH } from "./adjustmentMemory.js";
import { AdjustmentExtender } from "./AdjustmentExtender.js";
import type { AdjustmentExtension, NewAdjustment } from "./newAdjustment.js";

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
export type AdjustmentHost = Omit<AdderHost, "read">;

/**
 * The adjustments in the service menu, and the values they have after a
 * factory reset. A machine that is set up has its own values in its memory.
 * There are none if they can't be found in a ROM.
 */
export class Adjustments {
  private data: AdjustmentData | undefined;
  private readonly adder: AdjustmentAdder;
  private readonly extender: AdjustmentExtender;

  constructor(private readonly host: AdjustmentHost) {
    const all = { ...host, read: () => this.read() };
    this.adder = new AdjustmentAdder(all);
    this.extender = new AdjustmentExtender(all);
  }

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

  /**
   * The number of adjustments that `add()` has room for in the memory of the game. 0 if the
   * adjustments can't be found.
   */
  public get free(): number {
    return this.adder.free;
  }

  /**
   * Adds an adjustment after the game's own, with the name and the choices in all languages, and
   * returns it. The game shows it in its menu and keeps its value, but nothing in the game uses
   * it until new code does, see `memoryAddress()`. The bytes go in free space. The checksum isn't
   * updated. Throws, and changes nothing, if the menu can't show it, if there is no room in the
   * ROM or in the memory, or if anything else that the library knows would change.
   */
  public add(adjustment: NewAdjustment): Adjustment {
    return this.adder.add(adjustment);
  }

  /**
   * Gives one of the game's own adjustments another name, more choices after the ones it has, or
   * both, in all languages, and returns it. It needs no room in the memory of the game, so it
   * also works when `free` is 0. The game's own code doesn't know the new choices: look at what it
   * does with such a value. The bytes go in free space. The checksum isn't updated. Throws, and
   * changes nothing, in the same cases as `add()`.
   */
  public extend(number: number, extension: AdjustmentExtension): Adjustment {
    return this.extender.extend(number, extension);
  }

  /**
   * Where the game keeps the value of one of its own adjustments: the address of 2 bytes in its
   * memory. Undefined if there is no such adjustment, or if the memory can't be found.
   */
  public memoryAddress(number: number): number | undefined {
    const memory = findAdjustmentMemory(this.host.rom);
    const directory = this.host.directory();
    return memory && directory && this.game.some((one) => one.number === number)
      ? memory.address + VALUE_LENGTH * (directory.adjustments.count + number)
      : undefined;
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
