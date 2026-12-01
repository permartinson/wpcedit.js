import { RomContext } from "./RomContext.js";
import { ChecksumCalc } from "./Checksum.js";
import { DmdImage } from "./DmdImage.js";
import { DataTypes, PlaneStatuses, WPC } from "../resources/Constants.js";
import { RomStrings, StringFinder } from "./Strings.js";
import type { RomWrite } from "./Strings.js";
import { RomSpace } from "./Space.js";
import type { KnownArea } from "./Space.js";
import { readGlyphLayout } from "./Glyphs.js";
import type { GlyphInfo } from "./Glyphs.js";

/** The full frame images of a ROM. */
export class FullFrames {
  private _count = -1;

  constructor(private readonly ctx: RomContext) {}

  /**
   * The number of full frame images. The graphics table has no length in the
   * ROM, so it ends at the first entry that isn't a valid image.
   */
  public get count(): number {
    if (this._count < 0) {
      this._count = this.ctx.decoder.countFullFrameImages();
    }
    return this._count;
  }

  /** The full frame image at the index, or null if it can't be decoded. */
  public get(index: number): DmdImage | null {
    this.ctx.decoder.decodeFullFrameGraphic(index);
    const plane = this.ctx.ffData.planes.plane0;
    if (plane.status != PlaneStatuses.Valid) {
      return null;
    }
    return new DmdImage({
      width: 128,
      height: 32,
      planes: [plane.data.slice()],
      mask: plane.skipped.slice(),
      xor: plane.xorBits.slice(),
      xorFlags: plane.xorFlags.slice(),
      encoding: plane.encoding,
      address: plane.address,
    });
  }

  /** Forgets the cached count, after the ROM has changed. */
  public reset() {
    this._count = -1;
  }

  public *[Symbol.iterator](): IterableIterator<DmdImage | null> {
    for (let i = 0; i < this.count; i++) {
      yield this.get(i);
    }
  }
}

/** A font or sprite table in a ROM. */
export class Font {
  constructor(
    private readonly ctx: RomContext,
    /** The index of the table. */
    public readonly index: number,
    /** The glyph indices that the table holds. */
    public readonly indices: readonly number[],
    /** The ROM address of the table, or -1. */
    public readonly address: number,
    /** The ROM position of the 3-byte pointer to the table in the list of tables (`rom.fontTable`). */
    public readonly pointerAddress: number
  ) {}

  /**
   * The glyph (or sprite) at the index, or null if it isn't in the table or
   * can't be decoded. Bi-color sprites have two planes. mask, xor and
   * xorFlags are always null, since fonts and sprites have no such data.
   */
  public glyph(index: number): DmdImage | null {
    if (!this.indices.includes(index)) {
      return null;
    }
    const vs = this.ctx.vsData;
    vs.currentTableIndex = this.index;
    vs.currentImageIndex = index;
    vs.currentImageXShift = 0;
    vs.currentImageYShift = 0;
    this.ctx.decoder.decodeVariableSizedImageData();
    const { plane0, plane1 } = vs.planes;
    if (plane0.status != PlaneStatuses.Valid) {
      return null;
    }
    const planes = [plane0.data.slice()];
    if (plane1.status == PlaneStatuses.Valid) {
      planes.push(plane1.data.slice());
    }
    return new DmdImage({
      width: vs.currentImageXSize,
      height: vs.currentImageYSize,
      planes,
      // Fonts and sprites have no mask or XOR data in the ROM, so mask,
      // xor and xorFlags are null.
      encoding: plane0.encoding,
      address: vs.address,
    });
  }

  /**
   * Where the glyph at the index is in the ROM and how it is stored: its
   * header, size in bytes and the place of its pointer. Null if it isn't
   * in the table.
   */
  public info(index: number): GlyphInfo | null {
    if (!this.indices.includes(index)) {
      return null;
    }
    const { parser, rom } = this.ctx;
    const pointerAddress = parser.getPointerAddressOfVariableSizedImageIndex(this.index, index);
    const address = parser.getROMAddressOfVariableSizedImageIndex(this.index, index);
    const metadata = parser.getVariableSizedImageTableMetadata(this.index);
    const table = parser.extractWPCAddrAndPageOfImageTable(this.index);
    if (pointerAddress === null || address === null || metadata === null || table === null) {
      return null;
    }
    return readGlyphLayout(
      rom.data,
      address,
      pointerAddress,
      metadata.height,
      (hi, lo) => parser.getROMAddressFrom3ByteWPCAddrPage(hi, lo, table.page) ?? -1
    );
  }

  /** Goes through the glyphs in the table, with their indices. */
  public *[Symbol.iterator](): IterableIterator<[number, DmdImage | null]> {
    for (const index of this.indices) {
      yield [index, this.glyph(index)];
    }
  }
}

/** The checksum of a ROM. update() and disable() change the ROM. */
export class RomChecksum {
  constructor(private readonly owner: Rom, private readonly sum: ChecksumCalc) {}

  public get stored() {
    return this.sum.stored;
  }
  public get calculated() {
    return this.sum.calculated;
  }
  public get delta() {
    return this.sum.delta;
  }
  public get isValid() {
    return this.sum.isValid;
  }

  /**
   * Writes a new checksum for the version number (for example 12 for 1.2)
   * to the ROM. Returns 1 if the ROM changed, 0 if no update was needed and
   * -1 if no checksum was found.
   */
  public update(version: number, force = false): number {
    return this.owner.changed(this.sum.update(version, force));
  }

  /** Turns off the checksum check. Returns 1 if the ROM changed, otherwise 0. */
  public disable(): number {
    return this.owner.changed(this.sum.disable());
  }
}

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
  private _isModified = false;
  public readonly fullFrames = new FullFrames(this.ctx);
  public readonly checksum = new RomChecksum(this, new ChecksumCalc(this.ctx.rom));
  private _fonts: Font[] = [];
  private readonly _space: RomSpace = new RomSpace({
    original: () => this.original,
    current: () => this.ctx.rom.data,
    known: () => this.knownAreas(),
    basePageIndex: () => this.ctx.rom.basePageIndex,
  });
  private readonly _strings = new RomStrings(0, -1, [], new Uint8Array(0), (writes) => this.write(writes), this._space);
  private imageAreas: KnownArea[] | null = null;

  private constructor(data: Uint8Array) {
    this.original = data.slice();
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
    return this._fonts;
  }

  /** The string tables that the game's code uses. */
  public get strings(): RomStrings {
    return this._strings;
  }

  /** True if the ROM has changed since it was loaded. */
  /**
   * A map of the ROM: which areas are used by strings, tables, images and
   * fonts, which are free to write in, and which are unknown (mostly the
   * game's code). See `RomSpace`.
   */
  public get space(): RomSpace {
    return this._space;
  }

  public get isModified(): boolean {
    return this._isModified;
  }

  /**
   * Finds the places in the ROM that may refer to a ROM position: its WPC
   * address as 2 bytes in the same page (anywhere for the fixed area
   * $8000-$FFFF, which every page sees), and as 3 bytes with the page
   * number anywhere. These are possible references: any two bytes that
   * happen to have the same value are found too.
   */
  public findReferences(address: number): Reference[] {
    const { data, size } = this.ctx.rom;
    if (!Number.isInteger(address) || address < 0 || address >= size) {
      return [];
    }
    const fixedStart = size - WPC.NonpagedLength;
    const fixed = address >= fixedStart;
    const wpcAddress = fixed
      ? WPC.BaseCodeAddrNonpagedRom + address - fixedStart
      : WPC.BaseCodeAddrPagedRom + (address % WPC.PageLength);
    const page = fixed ? WPC.NonpagedBankIndicator : Math.floor(address / WPC.PageLength) + this.ctx.rom.basePageIndex;
    const samePage = Math.floor(address / WPC.PageLength);
    const hi = wpcAddress >> 8;
    const lo = wpcAddress & 0xff;
    const found: Reference[] = [];
    for (let i = 0; i < size - 1; i++) {
      if (data[i] != hi || data[i + 1] != lo) {
        continue;
      }
      if (i + 2 < size && data[i + 2] == page) {
        found.push({ address: i, length: 3 });
      } else if (fixed || Math.floor(i / WPC.PageLength) == samePage) {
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
    this._space.reset();
    this.reload(this.original.slice());
    this._isModified = false;
  }

  /** @internal Called after the ROM data has changed in place. */
  public changed(status: number): number {
    if (status == 1) {
      this._isModified = true;
      this.reload(this.ctx.rom.data);
    }
    return status;
  }

  private reload(data: Uint8Array) {
    const { rom, parser, vsData } = this.ctx;
    const result = rom.setRom(data);
    if (result.error) {
      throw new Error(result.msg);
    }
    vsData.maxTableIndex = 0;
    vsData.maxImageIndex = 0;
    if (parser.initTableAddrs(DataTypes.FontData) != 0) {
      throw new Error("Could not determine data table location in ROM image.");
    }
    if (parser.preAnalyzeVariableSizedImageTable() == -1) {
      throw new Error("Could not read the font tables in the ROM image.");
    }
    this._fonts = rom.vSImageTableMap.map(
      (indices, index) =>
        new Font(
          this.ctx,
          index,
          [...indices],
          parser.getROMAddressOfVariableSizedImageTable(index) ?? -1,
          vsData.tableAddress + 3 * index
        )
    );
    this.fullFrames.reset();
    const found = new StringFinder(rom).find();
    this._strings.reset(found.languages, found.lookupAddress, found.tables, rom.data);
    this._space.invalidate();
  }

  /** Everything the library knows in the ROM, for the map in `space`. */
  private knownAreas(): KnownArea[] {
    const data = this.ctx.rom.data;
    const areas: KnownArea[] = [];
    const add = (start: number, end: number, use: KnownArea["use"]) => {
      if (start >= 0 && end > start) {
        areas.push({ start, end: Math.min(end, data.length), use });
      }
    };
    for (const table of this._strings.tables()) {
      if (table.address >= 0) {
        // 2 bytes count, 1 byte entry width, then the entries.
        const count = (data[table.address] << 8) | data[table.address + 1];
        add(table.address, table.address + 3 + count * data[table.address + 2], "stringTable");
      }
      if (table.pointerAddress >= 0) {
        add(table.pointerAddress, table.pointerAddress + 3, "pointerList");
      }
      for (const entry of table.entries) {
        add(entry.address, entry.address + entry.maxLength + 1, "string");
      }
    }
    if (this.imageAreas === null) {
      // Images and fonts don't change when strings do, so this is done once.
      const images: KnownArea[] = [];
      const push = (start: number, end: number, use: KnownArea["use"]) => {
        if (start >= 0 && end > start) {
          images.push({ start, end, use });
        }
      };
      const { decoder, ffData } = this.ctx;
      for (let i = 0; i < this.fullFrames.count; i++) {
        decoder.decodeFullFrameGraphic(i);
        const plane = ffData.planes.plane0;
        if (plane.status == PlaneStatuses.Valid) {
          push(plane.address, plane.address + Math.max(plane.size, 1), "image");
        }
      }
      push(this.graphicsTable.address, this.graphicsTable.address + 3 * this.fullFrames.count, "graphicsTable");
      push(this.fontTable.address, this.fontTable.address + 3 * this._fonts.length, "fontTable");
      for (const font of this._fonts) {
        // The ranges of character numbers (2 bytes each, ending with 0x00),
        // then a pointer per character. The exact layout isn't needed here,
        // so the size is counted generously.
        let ranges = 0;
        while (font.address >= 0 && data[font.address + 2 * ranges] != 0 && ranges < 128) {
          ranges++;
        }
        push(font.address, font.address + 2 * ranges + 1 + 3 * font.indices.length, "fontTable");
        for (const index of font.indices) {
          const info = font.info(index);
          if (info !== null && font.glyph(index) !== null) {
            push(info.address, info.address + info.size, "font");
            if (info.plane1Address >= 0) {
              push(info.plane1Address, info.plane1Address + (info.size - 7), "font");
            }
          }
        }
      }
      // The checksum, the delta and the 6809 vectors at the end of the ROM.
      push(data.length - 0x14, data.length, "system");
      this.imageAreas = images;
    }
    return [...areas, ...this.imageAreas];
  }

  /**
   * Writes bytes into the ROM data and reads the ROM again. If a string
   * table disappears or gets fewer strings, the bytes are put back and an
   * Error is thrown, so that a change never makes the library lose track of
   * strings it knew.
   */
  private write(writes: readonly RomWrite[]) {
    const data = this.ctx.rom.data;
    const shape = () =>
      this._strings
        .tables()
        .map((t) => `${t.source}/${t.group}/${t.language}:${t.entries.length}`)
        .join(",");
    const before = shape();
    const old = writes.map((w) => ({ address: w.address, bytes: data.slice(w.address, w.address + w.bytes.length) }));
    for (const w of writes) {
      if (w.address < 0 || w.address + w.bytes.length > data.length) {
        throw new Error("The change is outside the ROM.");
      }
    }
    for (const w of writes) {
      data.set(w.bytes, w.address);
    }
    let lost = true;
    try {
      this.reload(data);
      lost = shape() != before;
    } finally {
      if (lost) {
        for (const w of old.reverse()) {
          data.set(w.bytes, w.address);
        }
        this.reload(data);
      }
    }
    if (lost) {
      throw new Error("The change would make the library stop finding strings, so nothing was changed.");
    }
    this._isModified = true;
  }
}
