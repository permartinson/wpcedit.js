import { PlaneStatuses, WPC } from "../rom/Constants.js";
import { DmdImage } from "./DmdImage.js";
import { decodeFullFrameBytes, encodeFullFrameInput, fullFrameInput } from "../encoding/Encoder.js";
import type { EncodeOptions } from "../encoding/Encoder.js";
import { EDITABLE_HEADERS, encodeGlyph } from "./Glyphs.js";
import type { GlyphInfo } from "./Glyphs.js";
import type { RomContext } from "../rom/RomContext.js";
import { isMarker, markerBytes, MARKER_LENGTH } from "../space/Space.js";
import type { KnownArea, RomSpace } from "../space/Space.js";
import type { RomWrite } from "../strings/Strings.js";

/** Where a full frame image is in the ROM. See `rom.fullFrames.info()`. */
export interface FullFrameInfo {
  /** The ROM position of the image. */
  readonly address: number;
  /** The ROM position of its 3-byte pointer in the graphics table. */
  readonly pointerAddress: number;
  /** The type byte of the image (the encoding is its lower 4 bits). */
  readonly typeByte: number;
  /** The number of bytes the image takes, with the type byte. */
  readonly size: number;
  /**
   * How many bytes `edit()` can write at `address`: the size of the image
   * that was there when the ROM was loaded (or when `add()` wrote it), or
   * `size` if that is larger.
   */
  readonly room: number;
}

/** A glyph in a font or sprite table: the table's index and the glyph's. */
export interface GlyphUsage {
  readonly font: number;
  readonly index: number;
}

/** Options for `rom.fullFrames.edit()`. */
export type FullFrameEditOptions = Pick<EncodeOptions, "encodings">;

/** What the image editing needs from the `Rom`. */
export interface ImageHost {
  readonly ctx: RomContext;
  readonly space: RomSpace;
  /** Everything the library knows in the ROM. */
  known(): readonly KnownArea[];
  /** Writes, reads the ROM again, runs `verify`, and puts everything back if it throws. */
  write(writes: readonly RomWrite[], verify: () => void): void;
  /** The number of full frame images. */
  fullFrameCount(): number;
  /** The font and sprite tables as they are now. */
  fonts(): readonly {
    readonly index: number;
    readonly indices: readonly number[];
    info(index: number): GlyphInfo | null;
    glyph(index: number): DmdImage | null;
  }[];
}

const hex = (n: number) => "0x" + n.toString(16);

/**
 * Changes full frame images and glyphs in a `Rom`: `edit` (in place),
 * `add` (in free space) and `move` (change a pointer), like the strings.
 */
export class ImageEditor {
  /** The room at each place where an image or glyph was (since loading or `add`). */
  private rooms: Map<number, number> | null = null;
  private frameStarts: Set<number> | null = null;
  private glyphStarts: Set<number> | null = null;
  /** The encodings of the ROM's own full frame images, as the ROM was before the first change. */
  private encodings: number[] | null = null;

  constructor(private readonly host: ImageHost) {}

  /** Forgets what was known, after `rom.revert()`. */
  public reset() {
    this.rooms = null;
    this.frameStarts = null;
    this.glyphStarts = null;
    this.encodings = null;
  }

  /** The places and sizes of the images and glyphs as the ROM was before the first change. */
  private remember() {
    if (this.rooms !== null) {
      return;
    }
    const rooms = new Map<number, number>();
    const frames = new Set<number>();
    const glyphs = new Set<number>();
    const encodings = new Set<number>();
    const keep = (address: number, size: number) =>
      rooms.set(address, Math.max(rooms.get(address) ?? 0, size));
    for (let i = 0; i < this.host.fullFrameCount(); i++) {
      const info = this.fullFrameInfo(i);
      if (info !== null) {
        keep(info.address, info.size);
        frames.add(info.address);
        encodings.add(info.typeByte & 0x0f);
      }
    }
    for (const font of this.host.fonts()) {
      for (const index of font.indices) {
        const info = font.info(index);
        if (info !== null && font.glyph(index) !== null) {
          keep(info.address, info.size);
          glyphs.add(info.address);
        }
      }
    }
    this.rooms = rooms;
    this.frameStarts = frames;
    this.glyphStarts = glyphs;
    this.encodings = [...encodings].sort((a, b) => a - b);
  }

  /**
   * The encodings that the ROM's own full frame images have (the lower 4
   * bits of the type byte), as the ROM was before the first change. The
   * game's code may not draw the others: Junk Yard L-2 has no image in
   * 0x04 and skips one, while Fish Tales has hundreds.
   */
  public fullFrameEncodings(): number[] {
    this.remember();
    return [...this.encodings!];
  }

  // ------------------------------------------------------------ full frames

  public fullFrameInfo(index: number): FullFrameInfo | null {
    const { decoder, ffData, rom } = this.host.ctx;
    if (!Number.isInteger(index) || index < 0) {
      return null;
    }
    decoder.decodeFullFrameGraphic(index);
    const plane = ffData.planes.plane0;
    if (plane.status != PlaneStatuses.Valid) {
      return null;
    }
    const size = plane.size;
    return {
      address: plane.address,
      pointerAddress: ffData.tableAddress + 3 * index,
      typeByte: rom.data[plane.address],
      size,
      room: Math.max(size, this.rooms?.get(plane.address) ?? 0),
    };
  }

  public fullFrameUsages(index: number): number[] {
    const info = this.fullFrameInfo(index);
    if (info === null) {
      return [];
    }
    const found: number[] = [];
    for (let i = 0; i < this.host.fullFrameCount(); i++) {
      if (this.fullFrameInfo(i)?.address == info.address) {
        found.push(i);
      }
    }
    return found;
  }

  public editFullFrame(
    index: number,
    image: DmdImage,
    options: FullFrameEditOptions = {},
  ): number[] {
    this.remember();
    const info = this.requireFullFrame(index);
    const input = fullFrameInput(image);
    const result = encodeFullFrameInput(input, {
      encodings: options.encodings ?? this.encodings!,
      prefer: info.typeByte & 0x0f,
    });
    const bytes = result.bytes.slice();
    // Keep the upper 4 bits of the type byte (0 in nearly all images).
    bytes[0] |= info.typeByte & 0xf0;
    if (bytes.length > info.room) {
      throw new Error(
        `The image needs ${bytes.length} bytes, but only ${info.room} fit where image ${index} is (${hex(info.address)}). Use add() and move().`,
      );
    }
    const usages = this.fullFrameUsages(index);
    this.refuseOverlap(
      info.address,
      bytes,
      (a) => (a.use == "image" || a.use == "font") && a.start == info.address,
    );
    this.host.write([{ address: info.address, bytes }], () => {
      for (const i of usages) {
        this.checkFullFrame(i, bytes);
      }
    });
    return usages;
  }

  public addFullFrame(image: DmdImage, page?: number, options: FullFrameEditOptions = {}): number {
    this.remember();
    const result = encodeFullFrameInput(fullFrameInput(image), {
      encodings: options.encodings ?? this.encodings!,
    });
    const address = this.writeAdded(result.bytes, page === undefined ? this.bankedPages() : [page]);
    this.frameStarts!.add(address);
    return address;
  }

  public moveFullFrame(index: number, address: number) {
    this.remember();
    const info = this.requireFullFrame(index);
    if (!this.frameStarts!.has(address)) {
      throw new Error(
        `${hex(address)} is not where a full frame image starts: use the address of an image or one from add().`,
      );
    }
    const pointer = this.wpcPointer(address);
    const count = this.host.fullFrameCount();
    this.host.write(
      [
        {
          address: info.pointerAddress,
          bytes: new Uint8Array([pointer.wpc >> 8, pointer.wpc & 0xff, pointer.page]),
        },
      ],
      () => {
        const moved = this.fullFrameInfo(index);
        if (moved === null || moved.address != address || this.host.fullFrameCount() != count) {
          throw new Error(
            `Image ${index} can't point to ${hex(address)}: the library would stop finding images.`,
          );
        }
      },
    );
  }

  private requireFullFrame(index: number): FullFrameInfo {
    const info = index < this.host.fullFrameCount() ? this.fullFrameInfo(index) : null;
    if (info === null) {
      throw new Error(`There is no full frame image ${index}.`);
    }
    return info;
  }

  /** Throws if image `index` doesn't show what `bytes` show. */
  private checkFullFrame(index: number, bytes: Uint8Array) {
    const expected = decodeFullFrameBytes(bytes)!;
    const info = this.fullFrameInfo(index);
    const plane = this.host.ctx.ffData.planes.plane0;
    const same =
      info !== null &&
      info.size == bytes.length &&
      expected.data.every((b, i) => plane.data[i] == b) &&
      expected.skipped.every((b, i) => plane.skipped[i] == b);
    if (!same) {
      throw new Error(`Image ${index} didn't come out as written, so nothing was changed.`);
    }
  }

  // ------------------------------------------------------------ glyphs

  private font(font: number) {
    const table = this.host.fonts()[font];
    if (table === undefined) {
      throw new Error(`There is no font or sprite table ${font}.`);
    }
    return table;
  }

  private requireGlyph(font: number, index: number): GlyphInfo {
    const table = this.font(font);
    const info = table.info(index);
    if (info === null || table.glyph(index) === null) {
      throw new Error(`Table ${font} has no glyph ${index}.`);
    }
    return info;
  }

  private tableHeight(font: number): number {
    return this.host.ctx.parser.getVariableSizedImageTableMetadata(font)?.height ?? 0;
  }

  public glyphUsages(font: number, index: number): GlyphUsage[] {
    const info = this.font(font).info(index);
    if (info === null) {
      return [];
    }
    const found: GlyphUsage[] = [];
    for (const table of this.host.fonts()) {
      for (const i of table.indices) {
        if (table.info(i)?.address == info.address) {
          found.push({ font: table.index, index: i });
        }
      }
    }
    return found;
  }

  public editGlyph(font: number, index: number, image: DmdImage): GlyphUsage[] {
    this.remember();
    const info = this.requireGlyph(font, index);
    if (!EDITABLE_HEADERS.includes(info.header)) {
      throw new Error(
        `Glyph ${index} in table ${font} has an unknown header (${hex(info.header!)}), so it can't be changed.`,
      );
    }
    const bytes = encodeGlyph(image, this.tableHeight(font), info);
    const room = Math.max(info.size, this.rooms!.get(info.address) ?? 0);
    if (bytes.length > room) {
      throw new Error(
        `The glyph needs ${bytes.length} bytes, but only ${room} fit where glyph ${index} in table ${font} is (${hex(info.address)}). Use add() and move().`,
      );
    }
    const usages = this.glyphUsages(font, index);
    this.refuseOverlap(info.address, bytes, (a) => a.use == "font" && a.start == info.address);
    this.host.write([{ address: info.address, bytes }], () => {
      for (const u of usages) {
        this.checkGlyph(u.font, u.index, image);
      }
    });
    return usages;
  }

  public addGlyph(font: number, image: DmdImage): number {
    this.remember();
    this.font(font);
    const data = this.host.ctx.rom.data;
    const fixedStart = data.length - WPC.NonpagedLength;
    const tableAddress = this.host.ctx.parser.getROMAddressOfVariableSizedImageTable(font);
    if (tableAddress === null || tableAddress >= fixedStart) {
      throw new Error(`Table ${font} is in the fixed area, where there is no free space.`);
    }
    // The glyph pointers are 2 bytes: a glyph is in the same page as its table.
    const bytes = encodeGlyph(image, this.tableHeight(font), null);
    const address = this.writeAdded(bytes, [Math.floor(tableAddress / WPC.PageLength)]);
    this.glyphStarts!.add(address);
    return address;
  }

  public moveGlyph(font: number, index: number, address: number) {
    this.remember();
    const info = this.requireGlyph(font, index);
    const data = this.host.ctx.rom.data;
    const fixedStart = data.length - WPC.NonpagedLength;
    const samePage =
      address >= fixedStart ||
      (info.address < fixedStart &&
        Math.floor(address / WPC.PageLength) == Math.floor(info.address / WPC.PageLength));
    if (!samePage || !this.glyphStarts!.has(address)) {
      throw new Error(
        `${hex(address)} is not where a glyph starts in the same page as table ${font}: use the address of a glyph or one from add().`,
      );
    }
    const wpc = this.wpcPointer(address).wpc;
    this.host.write(
      [{ address: info.pointerAddress, bytes: new Uint8Array([wpc >> 8, wpc & 0xff]) }],
      () => {
        const moved = this.font(font).info(index);
        if (moved === null || moved.address != address || this.font(font).glyph(index) === null) {
          throw new Error(
            `Glyph ${index} can't point to ${hex(address)}: the library would stop finding it.`,
          );
        }
      },
    );
  }

  /** Throws if glyph `index` in table `font` isn't the image. */
  private checkGlyph(font: number, index: number, image: DmdImage) {
    const glyph = this.font(font).glyph(index);
    const same =
      glyph !== null &&
      glyph.width == image.width &&
      glyph.height == image.height &&
      glyph.planes.length == image.planes.length &&
      glyph.planes.every((p, i) => p.every((b, j) => b == image.planes[i][j]));
    if (!same) {
      throw new Error(
        `Glyph ${index} in table ${font} didn't come out as written, so nothing was changed.`,
      );
    }
  }

  // ------------------------------------------------------------ shared

  /** The banked pages, with the ones that have a marker first. */
  private bankedPages(): number[] {
    const data = this.host.ctx.rom.data;
    const pages = Array.from(
      { length: (data.length - WPC.NonpagedLength) / WPC.PageLength },
      (_, p) => p,
    );
    const marked = pages.filter((p) => this.host.space.marker(p) >= 0);
    return [...marked, ...pages.filter((p) => !marked.includes(p))];
  }

  /**
   * Writes new bytes in free space in the first of the pages that has
   * room, with a marker first if the page has none, and a 0x00 after them
   * unless they end with one, so that the marked area ends with 0x00 also
   * after an image (see `findMarker()`). Returns where the bytes are.
   */
  private writeAdded(bytes: Uint8Array, pages: number[]): number {
    const space = this.host.space;
    const padded = bytes[bytes.length - 1] == 0x00 ? bytes : new Uint8Array([...bytes, 0x00]);
    for (const page of pages) {
      const marked = space.marker(page) >= 0;
      const length = padded.length + (marked ? 0 : MARKER_LENGTH);
      const start = space.find(length, page);
      if (start < 0) {
        continue;
      }
      const address = marked ? start : start + MARKER_LENGTH;
      this.refuseMarker(padded, address);
      const room = new Uint8Array(length);
      if (!marked) {
        room.set(markerBytes(start, space.wpcPage(page)));
      }
      room.set(padded, address - start);
      this.host.write([{ address: start, bytes: room }], () => undefined);
      space.reserve(start, start + room.length);
      this.rooms!.set(address, bytes.length);
      return address;
    }
    throw new Error(
      pages.length == 1
        ? `There is no free space for ${padded.length} bytes in page ${pages[0]}.`
        : `There is no free space for ${padded.length} bytes in any page.`,
    );
  }

  /** Throws if bytes written at `address` would hold a marker for their own place. */
  private refuseMarker(bytes: Uint8Array, address: number) {
    const data = this.host.ctx.rom.data;
    if (address >= data.length - WPC.NonpagedLength) {
      return;
    }
    const wpcPage = this.host.space.wpcPage(Math.floor(address / WPC.PageLength));
    for (let i = 0; i + MARKER_LENGTH <= bytes.length; i++) {
      if (isMarker(bytes, i, address + i, wpcPage)) {
        throw new Error(
          "The data would hold a WPCEdit marker (WPCE and its own address), so it can't be written there.",
        );
      }
    }
  }

  /**
   * Throws if writing `bytes` at `address` would change a byte of anything
   * else the library knows (a string, a table, another image or glyph).
   * Bytes that stay the same are fine: some glyphs share their last bytes
   * with the next one.
   */
  private refuseOverlap(address: number, bytes: Uint8Array, own: (area: KnownArea) => boolean) {
    const data = this.host.ctx.rom.data;
    const end = address + bytes.length;
    for (const area of this.host.known()) {
      if (area.end <= address || area.start >= end || own(area)) {
        continue;
      }
      for (let i = Math.max(area.start, address); i < Math.min(area.end, end); i++) {
        if (data[i] != bytes[i - address]) {
          throw new Error(
            `The new bytes would change ${hex(i)}, which belongs to a ${area.use} at ${hex(area.start)}. Use add() and move().`,
          );
        }
      }
    }
  }

  /** The WPC address and page byte that point to a ROM position. */
  private wpcPointer(address: number): { wpc: number; page: number } {
    const data = this.host.ctx.rom.data;
    const fixedStart = data.length - WPC.NonpagedLength;
    if (address >= fixedStart) {
      return {
        wpc: WPC.BaseCodeAddrNonpagedRom + address - fixedStart,
        page: WPC.NonpagedBankIndicator,
      };
    }
    return {
      wpc: WPC.BaseCodeAddrPagedRom + (address % WPC.PageLength),
      page: this.host.space.wpcPage(Math.floor(address / WPC.PageLength)),
    };
  }
}
