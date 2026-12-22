import { decodeFullFrameBytes } from "../decoding/decodeFullFrame.js";
import { encodeFullFrame } from "../encoding/encodeFullFrame.js";
import type { EncodeOptions } from "../encoding/encodeFullFrame.js";
import { hex } from "../rom/hex.js";
import type { DmdImage } from "./DmdImage.js";
import type { ImageHost, ImageWriter } from "./ImageWriter.js";
import { WpcEditError } from "../WpcEditError.js";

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

/** Options for `rom.fullFrames.edit()` and `add()`. */
export type FullFrameEditOptions = Pick<EncodeOptions, "encodings">;

/** Changes full frame images. The methods are described in `FullFrames`. */
export class FullFrameEditor {
  constructor(
    private readonly host: ImageHost,
    private readonly writer: ImageWriter,
  ) {}

  public encodings(): number[] {
    return [...this.writer.known.encodings];
  }

  public info(index: number): FullFrameInfo | null {
    const { ctx } = this.host;
    if (!Number.isInteger(index) || index < 0) {
      return null;
    }
    const image = ctx.decodeFullFrame(index);
    const pointerAddress = ctx.fullFramePointer(index);
    if (!image || pointerAddress === undefined) {
      return null;
    }
    const { address, typeByte, size } = image;
    return { address, pointerAddress, typeByte, size, room: this.writer.roomAt(address, size) };
  }

  public usages(index: number): number[] {
    const address = this.info(index)?.address;
    if (address === undefined) {
      return [];
    }
    const indices = Array.from({ length: this.host.fullFrameCount() }, (_, i) => i);
    return indices.filter((i) => this.info(i)?.address === address);
  }

  public edit(index: number, image: DmdImage, options: FullFrameEditOptions): number[] {
    const encodings = options.encodings ?? this.writer.known.encodings;
    const { address, typeByte, room } = this.require(index);
    const { bytes } = encodeFullFrame(image, { encodings, prefer: typeByte & 0x0f });
    // The upper 4 bits of the type byte are 0 in nearly all images.
    bytes[0] |= typeByte & 0xf0;
    if (bytes.length > room) {
      throw new WpcEditError(
        "does-not-fit",
        `The image needs ${bytes.length} bytes, but only ${room} fit where image ${index} is (${hex(address)}). Use add() and move().`,
      );
    }
    const usages = this.usages(index);
    this.writer.refuseOverlap(address, bytes, ["image", "font"]);
    this.host.write([{ address, bytes }], () => {
      for (const usage of usages) {
        this.check(usage, bytes);
      }
    });
    return usages;
  }

  public add(image: DmdImage, page: number | undefined, options: FullFrameEditOptions): number {
    const { encodings, frameStarts } = this.writer.known;
    const { bytes } = encodeFullFrame(image, { encodings: options.encodings ?? encodings });
    const address = this.writer.add(bytes, page === undefined ? this.bankedPages() : [page]);
    frameStarts.add(address);
    return address;
  }

  public move(index: number, address: number) {
    const { frameStarts } = this.writer.known;
    const { pointerAddress } = this.require(index);
    if (!frameStarts.has(address)) {
      throw new WpcEditError(
        "invalid-address",
        `${hex(address)} is not where a full frame image starts: use the address of an image or one from add().`,
      );
    }
    const pointer = this.host.ctx.rom.addresses.toPointer(address);
    const bytes = new Uint8Array([pointer.address >> 8, pointer.address & 0xff, pointer.page]);
    const count = this.host.fullFrameCount();
    this.host.write([{ address: pointerAddress, bytes }], () => {
      if (this.info(index)?.address !== address || this.host.fullFrameCount() !== count) {
        throw new WpcEditError(
          "would-lose-data",
          `Image ${index} can't point to ${hex(address)}: the library would stop finding images.`,
        );
      }
    });
  }

  private require(index: number): FullFrameInfo {
    const info = index < this.host.fullFrameCount() ? this.info(index) : null;
    if (info === null) {
      throw new WpcEditError("not-found", `There is no full frame image ${index}.`);
    }
    return info;
  }

  /** Throws if the image at the index doesn't show what `bytes` show. */
  private check(index: number, bytes: Uint8Array) {
    const expected = decodeFullFrameBytes(bytes);
    const actual = this.host.ctx.decodeFullFrame(index);
    const isSame =
      actual?.size === bytes.length &&
      expected?.data.every((byte, i) => actual.data[i] === byte) &&
      expected.skipped.every((byte, i) => actual.skipped[i] === byte);
    if (!isSame) {
      throw new WpcEditError(
        "would-lose-data",
        `Image ${index} didn't come out as written, so nothing was changed.`,
      );
    }
  }

  /** The banked pages, with the ones that have a marker first. */
  private bankedPages(): number[] {
    const { bankedPageCount } = this.host.ctx.rom.addresses;
    const pages = Array.from({ length: bankedPageCount }, (_, page) => page);
    const isMarked = (page: number) => this.host.space.marker(page) >= 0;
    return [...pages.filter(isMarked), ...pages.filter((page) => !isMarked(page))];
  }
}
