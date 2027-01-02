import { decodeFullFrameBytes } from "../decoding/decodeFullFrame.js";
import { PLAIN, toStoredBytes, writableEncodings } from "../decoding/FrameStorage.js";
import type { FrameStorage } from "../decoding/FrameStorage.js";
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
  /**
   * The type byte of the image (the encoding is its lower 4 bits), as it is
   * before the game scrambles it. 0x01 if the game stores no type byte.
   */
  readonly typeByte: number;
  /** The number of bytes the image takes, with the type byte if there is one. */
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

/** A new image, before it is written. */
export interface NewImage {
  /** With a plain type byte. */
  readonly encoded: Uint8Array;
  /** As the ROM stores it. */
  readonly bytes: Uint8Array;
  readonly storage: FrameStorage;
}

/** Changes full frame images. The methods are described in `FullFrames`. */
export class FullFrameEditor {
  constructor(
    private readonly host: ImageHost,
    private readonly writer: ImageWriter,
  ) {}

  public encodings(): number[] {
    const { frameStarts, encodings } = this.writer.known;
    const storages = new Set(frameStarts.values());
    return encodings.filter((encoding) =>
      [...storages].some((storage) => writableEncodings([encoding], storage).length > 0),
    );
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
    const { address, typeByte, room } = this.require(index);
    const { storage } = this.host.ctx.frames[index];
    const encoded = this.encode(image, storage, options, typeByte & 0x0f);
    // The upper 4 bits of the type byte are 0 in nearly all images.
    encoded[0] |= typeByte & 0xf0;
    const bytes = toStoredBytes(encoded, storage);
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
        this.check(usage, encoded, bytes.length);
      }
    });
    return usages;
  }

  /** The bytes of a new image, in the way that the game stores its images. */
  public newImage(image: DmdImage, options: FullFrameEditOptions): NewImage {
    if (this.writer.known.frameStarts.size === 0) {
      throw new WpcEditError("not-found", "This ROM has no full frame images.");
    }
    // The way with a type byte comes first in games that use both.
    const [storage] = this.host.ctx.drawingCode?.storages ?? [PLAIN];
    const encoded = this.encode(image, storage, options);
    return { encoded, storage, bytes: toStoredBytes(encoded, storage) };
  }

  public add(image: DmdImage, page: number | undefined, options: FullFrameEditOptions): number {
    const { bytes, storage } = this.newImage(image, options);
    const address = this.writer.add(bytes, page === undefined ? this.bankedPages() : [page]);
    this.writer.known.frameStarts.set(address, storage);
    return address;
  }

  public move(index: number, address: number) {
    const { frameStarts } = this.writer.known;
    const { pointerAddress } = this.require(index);
    const storage = frameStarts.get(address);
    if (storage === undefined) {
      throw new WpcEditError(
        "invalid-address",
        `${hex(address)} is not where a full frame image starts: use the address of an image or one from add().`,
      );
    }
    if (storage.hasTypeByte !== this.host.ctx.frames[index].storage.hasTypeByte) {
      throw new WpcEditError(
        "invalid-address",
        `The game draws image ${index} with other code than the image at ${hex(address)}. Use edit().`,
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

  /** The image with a plain type byte, in one of the encodings the game can draw. */
  private encode(
    image: DmdImage,
    storage: FrameStorage,
    options: FullFrameEditOptions,
    prefer?: number,
  ): Uint8Array {
    // Read also when it isn't used, since the images must be known before the first change.
    const { known } = this.writer;
    const encodings = writableEncodings(options.encodings ?? known.encodings, storage);
    return encodeFullFrame(image, { encodings, prefer }).bytes;
  }

  private require(index: number): FullFrameInfo {
    const info = index < this.host.fullFrameCount() ? this.info(index) : null;
    if (info === null) {
      throw new WpcEditError("not-found", `There is no full frame image ${index}.`);
    }
    return info;
  }

  /** Throws if the image at the index doesn't show what `encoded` shows, in `size` bytes. */
  public check(index: number, encoded: Uint8Array, size: number) {
    const expected = decodeFullFrameBytes(encoded);
    const actual = this.host.ctx.decodeFullFrame(index);
    const isSame =
      actual?.size === size &&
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
  public bankedPages(): number[] {
    const { bankedPageCount } = this.host.ctx.rom.addresses;
    const pages = Array.from({ length: bankedPageCount }, (_, page) => page);
    const isMarked = (page: number) => this.host.space.marker(page) >= 0;
    return [...pages.filter(isMarked), ...pages.filter((page) => !isMarked(page))];
  }
}
