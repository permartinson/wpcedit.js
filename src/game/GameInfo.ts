import type { RomData } from "../rom/RomData.js";
import { asciiAt, NUMBER_LENGTH } from "./directory.js";
import type { GameDirectory } from "./directory.js";
import { readVersion } from "./version.js";
import type { VersionStyle } from "./version.js";

/** What the game's information needs from the `Rom`. */
export interface GameHost {
  readonly rom: RomData;
  directory(): GameDirectory | undefined;
}

/** The most characters of the name that the game shows. */
const MOST_CHARACTERS = 16;

/**
 * The name, number and version of the game, as it shows them in its service
 * menu. What can't be found in a ROM is undefined.
 */
export class GameInfo {
  constructor(private readonly host: GameHost) {}

  /** The name in the service menu, for example `MEDIEVAL MADNESS`. */
  public get name(): string | undefined {
    const directory = this.host.directory();
    return directory && nameAt(this.host.rom, directory.name);
  }

  /** The number of the game, 5 digits, for example `50059`. */
  public get number(): string | undefined {
    const directory = this.host.directory();
    return directory && asciiAt(this.host.rom, directory.number, NUMBER_LENGTH);
  }

  /**
   * The version: `1.0` in newer games, and only `5` in older ones that show
   * L-5. Letters around it, such as L, LX or R, aren't part of it.
   */
  public get version(): string | undefined {
    return readVersion(this.host.rom)?.text;
  }

  /** `decimal` for versions such as 1.0 and 1.09, `number` for versions such as 5. */
  public get versionStyle(): VersionStyle | undefined {
    return readVersion(this.host.rom)?.style;
  }
}

function nameAt(rom: RomData, position: number): string {
  const text = asciiAt(rom, position, MOST_CHARACTERS);
  const end = text.indexOf("\0");
  return end < 0 ? text : text.slice(0, end);
}
