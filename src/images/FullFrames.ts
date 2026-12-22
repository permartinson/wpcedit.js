import { PlaneStatus } from "../decoding/PlaneStatus.js";
import { DMD_HEIGHT, DMD_WIDTH } from "../decoding/display.js";
import type { RomContext } from "../rom/RomContext.js";
import { DmdImage } from "./DmdImage.js";
import type { FullFrameEditOptions, FullFrameInfo, ImageEditor } from "./ImageEdits.js";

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
    if (plane.status != PlaneStatus.valid) {
      return null;
    }
    return new DmdImage({
      width: DMD_WIDTH,
      height: DMD_HEIGHT,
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
