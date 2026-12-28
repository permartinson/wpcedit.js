import type { GameDirectory } from "../game/directory.js";
import type { RomData } from "../rom/RomData.js";
import type { Range } from "../space/ranges.js";
import type { RomStrings } from "../strings/RomStrings.js";
import { hardwareAreas, readHardware } from "./readHardware.js";

/** A lamp in the lamp matrix. */
export interface Lamp {
  /**
   * The column and the row in the matrix, as in the manual: 25 is column 2,
   * row 5. Undefined for the extra lamps of Safe Cracker, which aren't in
   * the matrix.
   */
  readonly number: number | undefined;
  /** The name in the service menu, in English. */
  readonly name: string;
}

/** A switch that the player, a ball or a part of the machine closes and opens. */
export interface Switch {
  /**
   * The column and the row in the switch matrix, as in the manual, such as
   * `25`. `D1` to `D8` are in the coin door, and `F1` to `F8` belong to the
   * flippers in later games.
   */
  readonly id: string;
  /** The name in the service menu, in English. */
  readonly name: string;
  /**
   * True if the switch is closed when nothing touches it, and opens when a
   * ball is there, as most optos do. Undefined for `F1` to `F8`, where the
   * library doesn't know it.
   */
  readonly isNormallyClosed: boolean | undefined;
  /** The ROM position of the game's code for the switch, or undefined if it has none of its own. */
  readonly handlerAddress: number | undefined;
  /**
   * The number that the game's code for the switch gets in register A. It
   * tells switches that share the same code apart, and is 0 for many of them.
   * Undefined for `F1` to `F8`.
   */
  readonly handlerParameter: number | undefined;
}

/** A solenoid, or something else that is connected as one, such as a flasher or a motor. */
export interface Solenoid {
  /** As in the manual. */
  readonly number: number;
  /** The name in the service menu, in English. */
  readonly name: string;
  /** True for the bright lamps that the game tests as flashers. */
  readonly isFlasher: boolean;
}

/** A string of lamps that light up the whole playfield or the backbox. */
export interface IlluminationString {
  /** 1 to 5. */
  readonly number: number;
  /** The name in the service menu, in English. */
  readonly name: string;
}

/** What is connected to the machine, with the names and numbers of the service menu. */
export interface HardwareLists {
  readonly lamps: readonly Lamp[];
  readonly switches: readonly Switch[];
  readonly solenoids: readonly Solenoid[];
  readonly illumination: readonly IlluminationString[];
}

/** What the lists need from the `Rom`. */
export interface HardwareHost {
  readonly rom: RomData;
  readonly strings: RomStrings;
  directory(): GameDirectory | undefined;
}

const NOT_FOUND: HardwareLists = { lamps: [], switches: [], solenoids: [], illumination: [] };

/** Reads the lists when they are asked for, and keeps them until the ROM changes. */
export class Hardware {
  private read: HardwareLists | undefined;

  constructor(private readonly host: HardwareHost) {}

  public invalidate() {
    this.read = undefined;
  }

  /** The lists, which are empty if they can't be found. */
  public get lists(): HardwareLists {
    const { rom, strings } = this.host;
    const tables = this.host.directory()?.hardware;
    this.read ??= (tables && readHardware(rom, strings, tables)) ?? NOT_FOUND;
    return this.read;
  }

  /** What the tables take in the ROM. */
  public areas(): Range[] {
    const tables = this.host.directory()?.hardware;
    return tables ? hardwareAreas(this.host.rom, tables) : [];
  }
}
