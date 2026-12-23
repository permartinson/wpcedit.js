import type { RomChecksum } from "../rom/Checksum.js";
import type { RomData, RomWrite } from "../rom/RomData.js";
import type { RomSpace } from "../space/RomSpace.js";
import { WpcEditError } from "../WpcEditError.js";
import { asciiAt, NUMBER_LENGTH } from "./directory.js";
import type { GameDirectory } from "./directory.js";
import { changeVersion, readVersion } from "./version.js";
import type { VersionStyle } from "./version.js";

/** What the game's information needs from the `Rom`. */
export interface GameHost {
  readonly rom: RomData;
  readonly space: RomSpace;
  readonly checksum: RomChecksum;
  /** The data as it was loaded. */
  original(): Uint8Array;
  directory(): GameDirectory | undefined;
  write(writes: readonly RomWrite[]): void;
}

/** The most characters of the name that the game shows. */
const MOST_CHARACTERS = 16;
/** ASCII, except `#`, `%` and `\`: the game puts something else there. */
const NAME = /^[ !"$&-[\]-~]{1,16}$/;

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

  /**
   * Changes the name in the service menu. Other places where the game has its
   * name, such as images, stay as they are. A longer name than before is
   * written in free space. Throws, and changes nothing, if the name isn't
   * 1-16 characters in ASCII, has only spaces, or has a `#`, `%` or `\\` in it.
   */
  public editName(name: string) {
    const { host } = this;
    const directory = host.directory();
    if (directory === undefined) {
      throw new WpcEditError("not-found", "Can't find the name of the game.");
    }
    if (!NAME.test(name) || name.trim() === "") {
      throw new WpcEditError(
        "invalid-text",
        `The name must be 1-${MOST_CHARACTERS} ASCII characters, and not #, % or \\.`,
      );
    }
    const bytes = new TextEncoder().encode(name + "\0");
    const room = this.roomAt(directory.name);
    if (bytes.length > room) {
      this.moveName(directory.namePointer, bytes);
      return;
    }
    const padded = new Uint8Array(room);
    padded.set(bytes);
    host.write([{ address: directory.name, bytes: padded }]);
  }

  /**
   * Changes the version that the game shows, and writes a checksum that is
   * right for the ROM as it is now. `versionStyle` tells what it has to look
   * like. Throws, and changes nothing, if it is anything else.
   */
  public editVersion(version: string) {
    const { writes, checksumVersion } = changeVersion(this.host.rom, version);
    this.host.write(writes);
    this.host.checksum.update(checksumVersion, true);
  }

  /** The bytes that a name and its 0x00 can use: as many as the name there had when the ROM was loaded. */
  private roomAt(position: number): number {
    const lengths = [this.host.original(), this.host.rom.data].map((data) =>
      data.subarray(position, position + MOST_CHARACTERS + 1).indexOf(0),
    );
    return Math.max(...lengths) + 1;
  }

  /** Writes the name in the page with the most free space, since its pointer can lead to any page. */
  private moveName(namePointer: number, bytes: Uint8Array) {
    const { rom, space } = this.host;
    const size = (area: { start: number; end: number }) => area.end - area.start;
    const [largest] = space.free().sort((a, b) => size(b) - size(a));
    const placement = largest && space.place(bytes, rom.addresses.pageOf(largest.start));
    if (placement === undefined) {
      throw new WpcEditError("no-free-space", "There is no free space for the name.");
    }
    const { address, page } = rom.addresses.toPointer(placement.address);
    const pointer = new Uint8Array([address >> 8, address & 0xff, page]);
    this.host.write([placement.write, { address: namePointer, bytes: pointer }]);
    space.reserve(placement.write);
  }
}

function nameAt(rom: RomData, position: number): string {
  const text = asciiAt(rom, position, MOST_CHARACTERS);
  const end = text.indexOf("\0");
  return end < 0 ? text : text.slice(0, end);
}
