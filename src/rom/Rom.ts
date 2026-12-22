import { RomContext } from "./RomContext.js";
import { ChecksumCalc } from "./Checksum.js";
import { DmdImage } from "../images/DmdImage.js";
import { DataTypes, PlaneStatuses, WPC } from "./Constants.js";
import { RomStrings, StringFinder } from "../strings/Strings.js";
import type { RomWrite } from "../strings/Strings.js";
import { RomSpace } from "../space/Space.js";
import type { KnownArea } from "../space/Space.js";
import { readGlyphLayout } from "../images/Glyphs.js";
import { ImageEditor } from "../images/ImageEdits.js";
import type { FullFrameEditOptions, FullFrameInfo, GlyphUsage } from "../images/ImageEdits.js";
import type { GlyphInfo } from "../images/Glyphs.js";

/** The full frame images of a ROM. */
export class FullFrames {
  private _count = -1;

  constructor(
    private readonly ctx: RomContext,
    private readonly editor: ImageEditor,
  ) {}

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

  /**
   * Where the image at the index is in the ROM: its address, the place of
   * its pointer in the graphics table, the type byte, its size and how
   * much room `edit()` has there. Null if there is no such image.
   */
  public info(index: number): FullFrameInfo | null {
    return index < this.count ? this.editor.fullFrameInfo(index) : null;
  }

  /**
   * The indices of all images that point to the same data as the image at
   * the index, including the index itself. `edit()` changes all of them.
   */
  public usages(index: number): number[] {
    return index < this.count ? this.editor.fullFrameUsages(index) : [];
  }

  /**
   * Writes a new image where the image at the index is: encoded with
   * `WPCEdit.encodeFullFrame()` in one of the ROM's own encodings (see
   * `encodings`; the current one when it is as small as the smallest), in
   * the room the old image had. Every image that
   * shares the data changes with it (see `usages()`), and their indices
   * are returned. Throws, and changes nothing, if the image doesn't fit
   * (use `add()` and `move()`), would change bytes of anything else the
   * library knows, or can't be encoded.
   */
  public edit(index: number, image: DmdImage, options: FullFrameEditOptions = {}): number[] {
    return this.editor.editFullFrame(index, image, options);
  }

  /**
   * Writes a new image in free space, in the smallest of the ROM's own
   * encodings (see `encodings`, or give `options.encodings`), and returns
   * its ROM position, for `move()`. A full frame image can be in any banked page (the graphics
   * table has 3-byte pointers); pages where WPCEdit has written before come
   * first, or give the page (ROM position / 0x4000). Like
   * `rom.strings.add()`, the first time in a page a marker is written
   * first, and a 0x00 follows the image unless it ends with one, so that
   * the area is known as added when the saved ROM is loaded again. Throws,
   * and changes nothing, if there is no room.
   */
  public add(image: DmdImage, page?: number, options: FullFrameEditOptions = {}): number {
    return this.editor.addFullFrame(image, page, options);
  }

  /**
   * The encodings that the ROM's own images have, as it was loaded (or
   * after `rom.revert()`). `edit()` and `add()` only use these, unless
   * `options.encodings` says otherwise, since the game's code may not draw
   * an image in another encoding.
   */
  public get encodings(): number[] {
    return this.editor.fullFrameEncodings();
  }

  /**
   * Points the image at the index to other image data, by changing its
   * pointer in the graphics table. `address` must be where an image starts:
   * one the library has known since the ROM was loaded, or one from `add()`.
   * Other images that pointed to the same data still do.
   */
  public move(index: number, address: number) {
    this.editor.moveFullFrame(index, address);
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
    public readonly pointerAddress: number,
    private readonly editor: ImageEditor | null = null,
  ) {}

  private get edits(): ImageEditor {
    if (this.editor === null) {
      throw new Error("This table can't be changed.");
    }
    return this.editor;
  }

  /**
   * All glyphs, in all font and sprite tables, that point to the same data
   * as the glyph at the index, including itself. `edit()` changes all of them.
   */
  public usages(index: number): GlyphUsage[] {
    return this.edits.glyphUsages(this.index, index);
  }

  /**
   * Writes a new glyph or sprite where the glyph at the index is. It is
   * stored without a header if it has one plane and the table's height,
   * otherwise with a 0x00 header (0xFF for two planes); a glyph that had a
   * header keeps it if it fits. The width and the height can change (at
   * most 128 x 32). Every glyph that shares the data changes too, and is
   * returned. Throws, and changes nothing, if it doesn't fit (use `add()`
   * and `move()`), the glyph has an unknown header, the image has a mask,
   * or bytes of anything else the library knows would change.
   */
  public edit(index: number, image: DmdImage): GlyphUsage[] {
    return this.edits.editGlyph(this.index, index, image);
  }

  /**
   * Writes a new glyph or sprite in free space in the page of the table
   * (glyph pointers are 2 bytes, so the glyph must be in the same page),
   * and returns its ROM position, for `move()`. A marker and a 0x00 are
   * written as for full frame images. Throws if there is no room.
   */
  public add(image: DmdImage): number {
    return this.edits.addGlyph(this.index, image);
  }

  /**
   * Points the glyph at the index to other glyph data in the same page, by
   * changing its 2-byte pointer. `address` must be where a glyph starts:
   * one the library has known since the ROM was loaded, or one from `add()`.
   */
  public move(index: number, address: number) {
    this.edits.moveGlyph(this.index, index, address);
  }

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
      (hi, lo) => parser.getROMAddressFrom3ByteWPCAddrPage(hi, lo, table.page) ?? -1,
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
  constructor(
    private readonly owner: Rom,
    private readonly sum: ChecksumCalc,
  ) {}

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
  // Before the fields below, which use the space map.
  private _spaceMap: RomSpace | null = null;
  private readonly editor: ImageEditor = new ImageEditor({
    ctx: this.ctx,
    space: this.spaceMap(),
    known: () => this.knownAreas(),
    write: (writes, verify) => this.write(writes, verify),
    fullFrameCount: () => this.fullFrames.count,
    fonts: () => this._fonts,
  });
  public readonly fullFrames = new FullFrames(this.ctx, this.editor);
  public readonly checksum = new RomChecksum(this, new ChecksumCalc(this.ctx.rom));
  private _fonts: Font[] = [];
  private readonly _strings = new RomStrings(
    0,
    -1,
    [],
    new Uint8Array(0),
    (writes) => this.write(writes),
    this.spaceMap(),
  );
  private imageAreas: KnownArea[] | null = null;

  private constructor(data: Uint8Array) {
    this.original = data.slice();
    this.reload(data.slice());
  }

  /** The space map, made the first time it is needed (also by the field initializers). */
  private spaceMap(): RomSpace {
    if (this._spaceMap === null) {
      this._spaceMap = new RomSpace({
        original: () => this.original,
        current: () => this.ctx.rom.data,
        known: () => this.knownAreas(),
        basePageIndex: () => this.ctx.rom.basePageIndex,
      });
    }
    return this._spaceMap;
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
    return this.spaceMap();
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
    const page = fixed
      ? WPC.NonpagedBankIndicator
      : Math.floor(address / WPC.PageLength) + this.ctx.rom.basePageIndex;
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
    this.spaceMap().reset();
    this.editor.reset();
    this.imageAreas = null;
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
          vsData.tableAddress + 3 * index,
          this.editor,
        ),
    );
    this.fullFrames.reset();
    const found = new StringFinder(rom).find();
    this._strings.reset(found.languages, found.lookupAddress, found.tables, rom.data);
    this.spaceMap().invalidate();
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
      push(
        this.graphicsTable.address,
        this.graphicsTable.address + 3 * this.fullFrames.count,
        "graphicsTable",
      );
      push(this.fontTable.address, this.fontTable.address + 3 * this._fonts.length, "fontTable");
      for (const font of this._fonts) {
        // The ranges of character numbers (first and last, 1 byte each,
        // ending with 0x00), the height and the spacing (1 byte each), then
        // a 2-byte pointer per character number in the ranges, also for
        // numbers the library skips because a range is out of order. The
        // same layout as DataParser.getPointerAddressOfVariableSizedImageIndex.
        let ranges = 0;
        let pointers = 0;
        while (font.address >= 0 && data[font.address + 2 * ranges] != 0 && ranges < 128) {
          const first = data[font.address + 2 * ranges];
          const last = data[font.address + 2 * ranges + 1];
          if (first > last) {
            break; // DataParser stops reading the table here too.
          }
          pointers += last - first + 1;
          ranges++;
        }
        push(font.address, font.address + 2 * ranges + 3 + 2 * pointers, "fontTable");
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
   * table disappears or gets fewer strings, or `verify` throws, the bytes
   * are put back and an Error is thrown, so that a change never makes the
   * library lose track of strings or images it knew.
   */
  private write(writes: readonly RomWrite[], verify?: () => void) {
    const data = this.ctx.rom.data;
    const shape = () =>
      this._strings
        .tables()
        .map((t) => `${t.source}/${t.group}/${t.language}:${t.entries.length}`)
        .join(",");
    const before = shape();
    // For changes of images: the number of images and the glyphs of every table.
    const images = () =>
      `${this.fullFrames.count}|${this._fonts.map((f) => f.indices.join(",")).join(";")}`;
    const imagesBefore = verify !== undefined ? images() : "";
    const old = writes.map((w) => ({
      address: w.address,
      bytes: data.slice(w.address, w.address + w.bytes.length),
    }));
    for (const w of writes) {
      if (w.address < 0 || w.address + w.bytes.length > data.length) {
        throw new Error("The change is outside the ROM.");
      }
    }
    for (const w of writes) {
      data.set(w.bytes, w.address);
    }
    if (verify !== undefined) {
      // Images and glyphs change: map them again.
      this.imageAreas = null;
    }
    let error: unknown = null;
    try {
      this.reload(data);
      if (shape() != before) {
        error = new Error(
          "The change would make the library stop finding strings, so nothing was changed.",
        );
      } else if (verify !== undefined && images() != imagesBefore) {
        error = new Error(
          "The change would make the library find other images or glyphs than before (a table overlaps what changes), so nothing was changed.",
        );
      } else {
        verify?.();
      }
    } catch (e) {
      error = e;
    }
    if (error !== null) {
      for (const w of old.reverse()) {
        data.set(w.bytes, w.address);
      }
      this.imageAreas = null;
      this.reload(data);
      throw error;
    }
    this._isModified = true;
  }
}
