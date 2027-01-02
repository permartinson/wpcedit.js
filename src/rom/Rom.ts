import { ButtonCodes } from "../codes/ButtonCodes.js";
import type { ButtonCode } from "../codes/ButtonCodes.js";
import { Adjustments } from "../game/Adjustments.js";
import { findDirectory } from "../game/directory.js";
import type { GameDirectory } from "../game/directory.js";
import { GameInfo } from "../game/GameInfo.js";
import type { GameHost } from "../game/GameInfo.js";
import { HighScores } from "../game/HighScores.js";
import { Scores } from "../game/Scores.js";
import { Hardware } from "../hardware/Hardware.js";
import type { IlluminationString, Lamp, Solenoid, Switch } from "../hardware/Hardware.js";
import { Font } from "../images/Font.js";
import { FullFrames } from "../images/FullFrames.js";
import { GlyphEditor } from "../images/GlyphEditor.js";
import type { ImageList } from "../images/ImageLists.js";
import { ImageWriter } from "../images/ImageWriter.js";
import type { ImageHost } from "../images/ImageWriter.js";
import { SoundCalls } from "../sounds/SoundCalls.js";
import { RomSpace } from "../space/RomSpace.js";
import type { KnownArea } from "../space/SpaceArea.js";
import { findStrings } from "../strings/findStrings.js";
import { RomStrings, tableKey } from "../strings/RomStrings.js";
import { readRomTable } from "../tables/romTable.js";
import type { RomTable } from "../tables/romTable.js";
import { RomChecksum } from "./Checksum.js";
import { hex } from "./hex.js";
import { ROM_SIZES } from "./layout.js";
import { fontAreas, fullFrameAreas, scoreAreas, stringAreas, systemArea } from "./knownAreas.js";
import { makeNewPages, withNewPages } from "./newPages.js";
import { RomAddresses } from "./RomAddresses.js";
import { RomContext } from "./RomContext.js";
import type { RomWrite } from "./RomData.js";
import type { TableGrowth } from "./tableGrowth.js";
import { WpcEditError } from "../WpcEditError.js";

/** Where a table is, and how the library found it. All values are ROM positions, or -1. */
export interface TableLocation {
  /** The table. */
  readonly address: number;
  /** The 3-byte pointer to the table. */
  readonly pointerAddress: number;
  /** The instruction (`LDX` from memory) through which the pointer was found. */
  readonly codeAddress: number;
}

/** A place in the ROM that may refer to an address. See `Rom.findReferences()`. */
export interface Reference {
  /** The position of the reference in the ROM. */
  readonly address: number;
  /**
   * 2: a 2-byte WPC address (in the same page, or anywhere for the fixed
   * area). 3: a 2-byte WPC address followed by its page number.
   */
  readonly length: 2 | 3;
}

/** A change of bytes in the ROM. See `Rom.patch()`. */
export interface Patch {
  /** The bytes that must be there now. */
  readonly expected: Uint8Array;
  /** The bytes to write instead, as many. */
  readonly bytes: Uint8Array;
}

const NOT_FOUND: TableLocation = { address: -1, pointerAddress: -1, codeAddress: -1 };

/** One loaded WPC ROM. Several can be open at the same time. */
export class Rom {
  private readonly ctx = new RomContext();
  private readonly original: Uint8Array;
  /** The original with the pages that `expand()` has added, to compare the ROM with. */
  private base: Uint8Array;
  private modified = false;
  private fontList: Font[] = [];
  /** The areas of images and fonts, which stay the same when only strings change. */
  private imageAreas: KnownArea[] | null = null;
  private directory: GameDirectory | undefined;
  private readonly imageWriter: ImageWriter;
  private readonly glyphEditor: GlyphEditor;
  private readonly codes = new ButtonCodes(this.ctx.rom);
  private readonly hardware: Hardware;

  /** Translates between positions in the ROM file and the addresses that the game uses. */
  public readonly addresses = new RomAddresses(() => this.ctx.rom.addresses);
  /** The checksum, which `edit()`, `add()` and `move()` don't update. */
  public readonly checksum: RomChecksum;
  /**
   * A map of the ROM: which areas are used by strings, tables, images and
   * fonts, which are free to write in, and which are unknown (mostly the
   * game's code). See `RomSpace`.
   */
  public readonly space: RomSpace;
  /** The full frame images (128 x 32 pixels). */
  public readonly fullFrames: FullFrames;
  /** The string tables that the game's code uses. */
  public readonly strings: RomStrings;
  /** The name, number and version of the game. */
  public readonly game: GameInfo;
  /** The high scores that the game starts with after a factory reset. */
  public readonly highScores: HighScores;
  /** The scores that the game gives for hits and events. */
  public readonly scores: Scores;
  /** The sound calls: which tracks in the sound ROMs the game plays by number. */
  public readonly soundCalls: SoundCalls;
  /** The adjustments in the service menu, with their default values. */
  public readonly adjustments: Adjustments;

  private constructor(data: Uint8Array) {
    this.original = data.slice();
    this.base = this.original;
    this.checksum = new RomChecksum(this.ctx.rom, () => {
      this.modified = true;
      this.reload(this.ctx.rom.data);
    });
    this.space = new RomSpace({
      original: () => this.base,
      current: () => this.ctx.rom.data,
      known: () => this.knownAreas(),
      addresses: () => this.ctx.rom.addresses,
      write: (writes, verify) => this.write(writes, verify),
    });
    const host: ImageHost = {
      ctx: this.ctx,
      space: this.space,
      known: () => this.knownAreas(),
      write: (writes, verify, growing) => this.write(writes, verify, growing),
      fullFrameCount: () => this.fullFrames.count,
      fonts: () => this.fontList,
    };
    this.imageWriter = new ImageWriter(host);
    this.glyphEditor = new GlyphEditor(host, this.imageWriter);
    this.fullFrames = new FullFrames(host, this.imageWriter);
    this.strings = new RomStrings({
      rom: this.ctx.rom,
      space: this.space,
      write: (writes) => this.write(writes),
    });
    const gameHost: GameHost = {
      rom: this.ctx.rom,
      space: this.space,
      checksum: this.checksum,
      original: () => this.base,
      directory: () => this.directory,
      write: (writes) => this.write(writes),
    };
    this.game = new GameInfo(gameHost);
    this.highScores = new HighScores(gameHost);
    this.scores = new Scores(gameHost);
    this.soundCalls = new SoundCalls(gameHost);
    this.adjustments = new Adjustments({
      ...gameHost,
      strings: this.strings,
      write: (writes, verify, growing) => this.write(writes, verify, growing),
    });
    this.hardware = new Hardware({ ...gameHost, strings: this.strings });
    this.reload(data);
  }

  /** Reads a ROM file. Copies the data, and throws a WpcEditError if it isn't a WPC ROM. */
  public static load(data: Uint8Array): Rom {
    if (!ArrayBuffer.isView(data) || data.BYTES_PER_ELEMENT !== 1) {
      throw new WpcEditError("not-a-wpc-rom", "The bytes of the ROM must be in a Uint8Array.");
    }
    // A new array is always a copy, but slice() isn't: a Node.js Buffer shares its bytes with it.
    return new Rom(new Uint8Array(data));
  }

  /** @internal The decoding state, for tests. */
  public get context(): RomContext {
    return this.ctx;
  }

  /** The size of the ROM in bytes. */
  public get size(): number {
    return this.ctx.rom.size;
  }

  /**
   * The graphics table (the full frame images): where it is, where the
   * pointer to it is, and the instruction that led to the pointer.
   */
  public get graphicsTable(): TableLocation {
    return this.ctx.graphics ?? NOT_FOUND;
  }

  /**
   * The list of font and sprite tables: where it is, where the pointer to
   * it is, and the instruction that loads the pointer.
   */
  public get fontTable(): TableLocation {
    return this.ctx.fontList ?? NOT_FOUND;
  }

  /**
   * Lists of images that were added to the ROM, for example by WPCLab, and aren't among the game's
   * own in `fullFrames`. Empty in a ROM that nobody has changed. Read it again after `expand()`.
   */
  public get imageLists(): readonly ImageList[] {
    return this.fullFrames.lists.all();
  }

  /** The font and sprite tables. */
  public get fonts(): readonly Font[] {
    return this.fontList;
  }

  /**
   * The codes that the player can enter with the buttons, for example to show
   * a hidden greeting. The ROM doesn't tell which buttons, when a code works
   * or what it does. Games can have hidden things that aren't codes, which
   * can't be found. Empty if there are none, or if they can't be found.
   */
  public get buttonCodes(): readonly ButtonCode[] {
    return this.codes.all();
  }

  /** The lamps, by number. Empty if they can't be found. */
  public get lamps(): readonly Lamp[] {
    return this.hardware.lists.lamps;
  }

  /**
   * The switches: those in the coin door, in the matrix, and of the flippers
   * in later games. Empty if they can't be found.
   */
  public get switches(): readonly Switch[] {
    return this.hardware.lists.switches;
  }

  /**
   * The solenoids, and then the flashers, in the order of the service menu.
   * The solenoids of the flippers can be missing. Empty if they can't be found.
   */
  public get solenoids(): readonly Solenoid[] {
    return this.hardware.lists.solenoids;
  }

  /** The strings of general illumination. Empty if they can't be found. */
  public get illumination(): readonly IlluminationString[] {
    return this.hardware.lists.illumination;
  }

  /** True if the ROM has changed since it was loaded. */
  public get isModified(): boolean {
    return this.modified;
  }

  /**
   * Finds the places in the ROM that may refer to a ROM position: its WPC
   * address as 2 bytes in the same page (anywhere for the fixed area
   * $8000-$FFFF, which every page sees), and as 3 bytes with the page
   * number anywhere. These are possible references: any two bytes that
   * happen to have the same value are found too.
   */
  public findReferences(address: number): Reference[] {
    const { rom } = this.ctx;
    const { addresses } = rom;
    if (!Number.isInteger(address) || address < 0 || address >= rom.size) {
      return [];
    }
    const target = addresses.toPointer(address);
    const found: Reference[] = [];
    for (let i = 0; i < rom.size - 1; i++) {
      if (rom.wordAt(i) !== target.address) {
        continue;
      }
      if (i + 2 < rom.size && rom.byteAt(i + 2) === target.page) {
        found.push({ address: i, length: 3 });
      } else if (addresses.isFixed(address) || addresses.pageOf(i) === addresses.pageOf(address)) {
        found.push({ address: i, length: 2 });
      }
    }
    return found;
  }

  /**
   * Reads a table at a ROM position, in the format that the system code of
   * all games uses. Throws if there can't be one there. A position with
   * something else can look like a table, so it has to be known.
   */
  public readTable(address: number): RomTable {
    const table = readRomTable(this.ctx.rom, address);
    if (table === undefined) {
      throw new WpcEditError("not-found", `There is no table at ${address}.`);
    }
    return table;
  }

  /**
   * Writes bytes over others at a ROM position, for example to change the
   * game's code. `expected` is what must be there now, as many bytes, so
   * that a change made for one version of a game is never written to
   * another. The bytes aren't shown as `added` in `rom.space`. Throws, and
   * changes nothing, if something else is there, or if the library would
   * lose track of strings or images it knew.
   */
  public patch(address: number, { expected, bytes }: Patch) {
    if (expected.length !== bytes.length) {
      throw new WpcEditError(
        "unexpected-bytes",
        `${bytes.length} new bytes can't replace ${expected.length} bytes.`,
      );
    }
    if (!Number.isInteger(address) || address < 0 || address + bytes.length > this.size) {
      throw new WpcEditError("invalid-address", "The change is outside the ROM.");
    }
    const { data } = this.ctx.rom;
    const different = expected.findIndex((byte, i) => data[address + i] !== byte);
    if (different >= 0) {
      const position = address + different;
      throw new WpcEditError(
        "unexpected-bytes",
        `There is ${hex(data[position])} at ${hex(position)}, not ${hex(expected[different])}, so nothing was changed.`,
      );
    }
    this.space.refuseMarker(bytes, address);
    this.write([{ address, bytes }], () => undefined);
  }

  /** A copy of the ROM data, for example to save it to a file. */
  public toBytes(): Uint8Array {
    return this.ctx.rom.data.slice();
  }

  /** The sizes in bytes that `expand()` can give the ROM. None if it has the largest size. */
  public get expandableTo(): readonly number[] {
    return ROM_SIZES.filter((size) => size > this.size);
  }

  /**
   * Makes the ROM larger, with new pages of free space. The new pages come
   * first, so everything else keeps the address that the game uses, but all
   * positions in the file get higher. Returns how much: the number of bytes
   * that were added. An address of an image, a string or a table from
   * before is wrong afterwards. The checksum isn't updated. A machine needs
   * a larger chip for the ROM, and PinMAME can't run it.
   */
  public expand(size: number): number {
    if (!this.expandableTo.includes(size)) {
      throw new WpcEditError(
        "invalid-size",
        `A ROM of ${this.size} bytes can't be expanded to ${size} bytes.`,
      );
    }
    const { data } = this.ctx.rom;
    const before = this.contents();
    const newPages = makeNewPages(this.ctx.rom, size);
    this.imageAreas = null;
    this.reload(withNewPages(newPages, data));
    if (this.contents() !== before) {
      this.imageAreas = null;
      this.reload(data);
      throw new WpcEditError(
        "would-lose-data",
        "The library would find other strings or images in the larger ROM, so nothing was changed.",
      );
    }
    this.base = withNewPages(newPages, this.base);
    this.space.expand(newPages.length);
    this.imageWriter.expand(newPages.length);
    this.modified = true;
    return newPages.length;
  }

  /** Goes back to the ROM as it was loaded, also to the size it had. */
  public revert() {
    this.base = this.original;
    this.space.reset();
    this.imageWriter.reset();
    this.imageAreas = null;
    this.reload(this.original.slice());
    this.modified = false;
  }

  private reload(data: Uint8Array) {
    const { ctx } = this;
    ctx.load(data);
    this.fontList = ctx.fontTables.map(
      (table, index) =>
        new Font(
          ctx,
          index,
          table.indices,
          table.address ?? -1,
          this.fontTable.address + 3 * index,
          this.glyphEditor,
        ),
    );
    this.strings.reset(findStrings(ctx.rom));
    this.space.invalidate();
    this.fullFrames.lists.invalidate();
    this.directory = findDirectory(ctx.rom);
    this.highScores.invalidate();
    this.soundCalls.invalidate();
    this.codes.invalidate();
    this.hardware.invalidate();
    this.adjustments.invalidate();
  }

  /** Everything the library knows in the ROM, for the map in `space`. */
  private knownAreas(): KnownArea[] {
    this.imageAreas ??= [
      ...fullFrameAreas(this.ctx, this.fullFrames.count),
      ...fontAreas(this.ctx, this.fontList),
      ...systemArea(this.ctx.rom),
    ];
    return [
      ...stringAreas(this.ctx.rom, this.strings.tables()),
      ...scoreAreas(this.ctx.rom, this.directory),
      ...this.soundCalls
        .areas()
        .map(({ start, end }) => ({ start, end, use: "soundTable" as const })),
      ...this.codes.areas().map(({ start, end }) => ({ start, end, use: "codeTable" as const })),
      ...this.hardware
        .areas()
        .map(({ start, end }) => ({ start, end, use: "hardwareTable" as const })),
      ...this.imageAreas,
    ];
  }

  /**
   * Writes bytes into the ROM data and reads the ROM again. If a string
   * table disappears or gets fewer strings, or `verify` throws, the bytes
   * are put back and an Error is thrown, so that a change never makes the
   * library lose track of strings or images it knew. `verify` is given when
   * images or glyphs change. Only the tables in `growing` may have another
   * size afterwards, and string tables and the graphics table exactly the
   * size that it tells.
   */
  private write(
    writes: readonly RomWrite[],
    verify?: () => void,
    { fonts = [], frames = 0, strings, renamed }: TableGrowth = {},
  ) {
    const { data } = this.ctx.rom;
    if (writes.some(({ address, bytes }) => address < 0 || address + bytes.length > data.length)) {
      throw new WpcEditError("invalid-address", "The change is outside the ROM.");
    }
    const stringsBefore = this.stringTableSizes(strings);
    const textsBefore = strings && this.texts(renamed);
    const imagesBefore = verify && this.imageIndices(fonts, frames);
    const old = writes.map(({ address, bytes }) => ({
      address,
      bytes: data.slice(address, address + bytes.length),
    }));
    this.replaceBytes(writes, verify !== undefined);
    try {
      this.reload(data);
      if (this.stringTableSizes() !== stringsBefore || !this.hasTexts(textsBefore)) {
        throw new WpcEditError(
          "would-lose-data",
          "The change would make the library stop finding strings, so nothing was changed.",
        );
      }
      if (verify && this.imageIndices(fonts) !== imagesBefore) {
        throw new WpcEditError(
          "would-lose-data",
          "The change would make the library find other images or glyphs than before (a table overlaps what changes), so nothing was changed.",
        );
      }
      verify?.();
    } catch (error) {
      this.replaceBytes(old.reverse(), true);
      this.reload(data);
      throw error;
    }
    this.modified = true;
  }

  private replaceBytes(writes: readonly RomWrite[], imagesChange: boolean) {
    for (const { address, bytes } of writes) {
      this.ctx.rom.data.set(bytes, address);
    }
    if (imagesChange) {
      this.imageAreas = null;
    }
  }

  /** The strings and images, to compare before and after the ROM is expanded. */
  private contents(): string {
    return `${this.stringTableSizes()}|${this.imageIndices([])}`;
  }

  /**
   * The string tables and how many strings they have, with those that they are going to get, to
   * compare before and after a change.
   */
  private stringTableSizes(growing?: TableGrowth["strings"]): string {
    return this.strings
      .tables()
      .map(({ source, group, language, entries }) => {
        const key = tableKey(source, group, language);
        return `${key}:${entries.length + (growing?.get(key) ?? 0)}`;
      })
      .join(",");
  }

  /** The texts of all tables, or as they are going to be. */
  private texts(renamed?: TableGrowth["renamed"]): string[][] {
    return this.strings.tables().map(({ source, group, language, entries }) => {
      const other = renamed?.get(tableKey(source, group, language));
      return entries.map(({ index, text }) => (index === other?.index ? other.text : text));
    });
  }

  /** If every table still starts with the texts that it had. */
  private hasTexts(before: readonly (readonly string[])[] | undefined): boolean {
    const now = before && this.texts();
    return before?.every((texts, i) => texts.every((text, j) => now?.[i][j] === text)) ?? true;
  }

  /**
   * The images, with the new ones that there are going to be, how they are stored, and the
   * glyphs of every table but the growing ones, to compare before and after a change.
   */
  private imageIndices(growingFonts: readonly number[], newFrames = 0): string {
    const old = this.ctx.frames.map(({ storage }) => (storage.hasTypeByte ? "t" : "-")).join("");
    const frames = old + "t".repeat(newFrames);
    const glyphs = this.fontList.map(({ index, indices }) =>
      growingFonts.includes(index) ? "growing" : indices.join(","),
    );
    return `${frames}|${glyphs.join(";")}`;
  }
}
