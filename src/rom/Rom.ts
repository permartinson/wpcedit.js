import { Font } from "../images/Font.js";
import { FullFrames } from "../images/FullFrames.js";
import { ImageEditor } from "../images/ImageEdits.js";
import { RomSpace } from "../space/Space.js";
import type { KnownArea } from "../space/Space.js";
import { RomStrings, StringFinder } from "../strings/Strings.js";
import type { RomWrite } from "../strings/Strings.js";
import { DataTypes } from "../tables/DataParser.js";
import { RomChecksum } from "./Checksum.js";
import { fontAreas, fullFrameAreas, stringAreas, systemArea } from "./knownAreas.js";
import { RomContext } from "./RomContext.js";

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

/** One loaded WPC ROM. Several can be open at the same time. */
export class Rom {
  private readonly ctx = new RomContext();
  private readonly original: Uint8Array;
  private modified = false;
  private fontList: Font[] = [];
  /** The areas of images and fonts, which stay the same when only strings change. */
  private imageAreas: KnownArea[] | null = null;
  private readonly editor: ImageEditor;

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

  private constructor(data: Uint8Array) {
    this.original = data.slice();
    this.checksum = new RomChecksum(this.ctx.rom, () => {
      this.modified = true;
      this.reload(this.ctx.rom.data);
    });
    this.space = new RomSpace({
      original: () => this.original,
      current: () => this.ctx.rom.data,
      known: () => this.knownAreas(),
      basePageIndex: () => this.ctx.rom.addresses.firstWpcPage,
    });
    this.editor = new ImageEditor({
      ctx: this.ctx,
      space: this.space,
      known: () => this.knownAreas(),
      write: (writes, verify) => this.write(writes, verify),
      fullFrameCount: () => this.fullFrames.count,
      fonts: () => this.fontList,
    });
    this.fullFrames = new FullFrames(this.ctx, this.editor);
    this.strings = new RomStrings(
      0,
      -1,
      [],
      new Uint8Array(0),
      (writes) => this.write(writes),
      this.space,
    );
    this.reload(data.slice());
  }

  /** Reads a ROM file. Copies the data, and throws an Error if it isn't a WPC ROM. */
  public static load(data: Uint8Array): Rom {
    return new Rom(data);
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
    const { tableAddress, pointerAddress, codeAddress } = this.ctx.ffData;
    return { address: tableAddress, pointerAddress, codeAddress };
  }

  /**
   * The list of font and sprite tables: where it is, where the pointer to
   * it is, and the instruction that loads the pointer.
   */
  public get fontTable(): TableLocation {
    const { tableAddress, pointerAddress, codeAddress } = this.ctx.vsData;
    return { address: tableAddress, pointerAddress, codeAddress };
  }

  /** The font and sprite tables. */
  public get fonts(): readonly Font[] {
    return this.fontList;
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

  /** A copy of the ROM data, for example to save it to a file. */
  public toBytes(): Uint8Array {
    return this.ctx.rom.data.slice();
  }

  /** Goes back to the ROM as it was loaded. */
  public revert() {
    this.space.reset();
    this.editor.reset();
    this.imageAreas = null;
    this.reload(this.original.slice());
    this.modified = false;
  }

  private reload(data: Uint8Array) {
    const { rom, parser, vsData } = this.ctx;
    rom.setRom(data);
    vsData.maxTableIndex = 0;
    vsData.maxImageIndex = 0;
    if (parser.initTableAddrs(DataTypes.fontData) !== 0) {
      throw new Error("Could not determine data table location in ROM image.");
    }
    if (parser.preAnalyzeVariableSizedImageTable() === -1) {
      throw new Error("Could not read the font tables in the ROM image.");
    }
    this.fontList = vsData.glyphIndices.map(
      (indices, index) =>
        new Font(
          this.ctx,
          index,
          [...indices],
          parser.getROMAddressOfVariableSizedImageTable(index) ?? -1,
          vsData.tableAddress + 3 * index,
          this.editor,
        ),
    );
    this.fullFrames.reset();
    const found = new StringFinder(rom).find();
    this.strings.reset(found.languages, found.lookupAddress, found.tables, rom.data);
    this.space.invalidate();
  }

  /** Everything the library knows in the ROM, for the map in `space`. */
  private knownAreas(): KnownArea[] {
    this.imageAreas ??= [
      ...fullFrameAreas(this.ctx, this.fullFrames.count),
      ...fontAreas(this.ctx, this.fontList),
      ...systemArea(this.ctx.rom),
    ];
    return [...stringAreas(this.ctx.rom, this.strings.tables()), ...this.imageAreas];
  }

  /**
   * Writes bytes into the ROM data and reads the ROM again. If a string
   * table disappears or gets fewer strings, or `verify` throws, the bytes
   * are put back and an Error is thrown, so that a change never makes the
   * library lose track of strings or images it knew. `verify` is given when
   * images or glyphs change.
   */
  private write(writes: readonly RomWrite[], verify?: () => void) {
    const { data } = this.ctx.rom;
    if (writes.some(({ address, bytes }) => address < 0 || address + bytes.length > data.length)) {
      throw new Error("The change is outside the ROM.");
    }
    const stringsBefore = this.stringTableSizes();
    const imagesBefore = verify && this.imageIndices();
    const old = writes.map(({ address, bytes }) => ({
      address,
      bytes: data.slice(address, address + bytes.length),
    }));
    this.replaceBytes(writes, verify !== undefined);
    try {
      this.reload(data);
      if (this.stringTableSizes() !== stringsBefore) {
        throw new Error(
          "The change would make the library stop finding strings, so nothing was changed.",
        );
      }
      if (verify && this.imageIndices() !== imagesBefore) {
        throw new Error(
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

  /** The string tables and how many strings they have, to compare before and after a change. */
  private stringTableSizes(): string {
    return this.strings
      .tables()
      .map((table) => `${table.source}/${table.group}/${table.language}:${table.entries.length}`)
      .join(",");
  }

  /** The number of images and the glyphs of every table, to compare before and after a change. */
  private imageIndices(): string {
    return `${this.fullFrames.count}|${this.fontList.map((font) => font.indices.join(",")).join(";")}`;
  }
}
