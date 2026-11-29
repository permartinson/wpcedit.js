import { RomContext } from "./RomContext.js";
import { ChecksumCalc } from "./Checksum.js";
import { DmdImage } from "./DmdImage.js";
import { DataTypes, PlaneStatuses } from "../resources/Constants.js";
import { RomStrings, StringFinder } from "./Strings.js";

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
    public readonly address: number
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

/** One loaded WPC ROM. Several can be open at the same time. */
export class Rom {
  private readonly ctx = new RomContext();
  private readonly original: Uint8Array;
  private _isModified = false;
  public readonly fullFrames = new FullFrames(this.ctx);
  public readonly checksum = new RomChecksum(this, new ChecksumCalc(this.ctx.rom));
  private _fonts: Font[] = [];
  private _strings = new RomStrings(0, -1, []);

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

  /** The font and sprite tables. */
  public get fonts(): readonly Font[] {
    return this._fonts;
  }

  /** The string tables that the game's code uses. */
  public get strings(): RomStrings {
    return this._strings;
  }

  /** True if the ROM has changed since it was loaded. */
  public get isModified(): boolean {
    return this._isModified;
  }

  /** A copy of the ROM data, for example to save it to a file. */
  public toBytes(): Uint8Array {
    return this.ctx.rom.data.slice();
  }

  /** Goes back to the ROM as it was loaded. */
  public revert() {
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
        new Font(this.ctx, index, [...indices], parser.getROMAddressOfVariableSizedImageTable(index) ?? -1)
    );
    this.fullFrames.reset();
    const found = new StringFinder(rom).find();
    this._strings = new RomStrings(found.languages, found.lookupAddress, found.tables);
  }
}
