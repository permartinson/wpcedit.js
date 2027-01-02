import { DMD_HEIGHT, DMD_WIDTH } from "../decoding/display.js";
import type { RomContext } from "../rom/RomContext.js";
import { DmdImage } from "./DmdImage.js";
import { FullFrameAppender } from "./FullFrameAppender.js";
import { FullFrameEditor } from "./FullFrameEditor.js";
import type { FullFrameEditOptions, FullFrameInfo } from "./FullFrameEditor.js";
import { ImageLists } from "./ImageLists.js";
import type { ImageHost, ImageWriter } from "./ImageWriter.js";

/** The full frame images of a ROM. */
export class FullFrames {
  private readonly ctx: RomContext;
  private readonly editor: FullFrameEditor;
  private readonly appender: FullFrameAppender;
  /** @internal The images that were added outside the graphics table. */
  public readonly lists: ImageLists;

  constructor(host: ImageHost, writer: ImageWriter) {
    this.ctx = host.ctx;
    this.editor = new FullFrameEditor(host, writer);
    this.appender = new FullFrameAppender(host, writer, this.editor);
    this.lists = new ImageLists(host, writer, this.editor);
  }

  /** The number of full frame images in the graphics table. */
  public get count(): number {
    return this.ctx.frames.length;
  }

  /** The full frame image at the index, or null if it can't be decoded. */
  public get(index: number): DmdImage | null {
    const image = this.ctx.decodeFullFrame(index);
    if (!image) {
      return null;
    }
    return new DmdImage({
      width: DMD_WIDTH,
      height: DMD_HEIGHT,
      planes: [image.data],
      mask: image.skipped,
      xor: image.xorBits,
      xorFlags: image.xorFlags,
      encoding: image.encoding,
      address: image.address,
    });
  }

  /**
   * Where the image at the index is in the ROM: its address, the place of
   * its pointer in the graphics table, the type byte, its size and how
   * much room `edit()` has there. Null if there is no such image.
   */
  public info(index: number): FullFrameInfo | null {
    return index < this.count ? this.editor.info(index) : null;
  }

  /**
   * The indices of all images that point to the same data as the image at
   * the index, including the index itself. `edit()` changes all of them.
   */
  public usages(index: number): number[] {
    return index < this.count ? this.editor.usages(index) : [];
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
    return this.editor.edit(index, image, options);
  }

  /**
   * Writes a new image in free space, in the smallest of the ROM's own
   * encodings (see `encodings`, or give `options.encodings`), and returns
   * its ROM position, for `move()`. A full frame image can be in any banked
   * page (the graphics table has 3-byte pointers); pages where WPCEdit has written before come
   * first, or give the page (ROM position / 0x4000). Like
   * `rom.strings.add()`, the first time in a page a marker is written
   * first, and a 0x00 follows the image unless it ends with one, so that
   * the area is known as added when the saved ROM is loaded again. Throws,
   * and changes nothing, if there is no room.
   */
  public add(image: DmdImage, page?: number, options: FullFrameEditOptions = {}): number {
    return this.editor.add(image, page, options);
  }

  /**
   * Adds images after the last one in the graphics table, with numbers of
   * their own, and returns their indices. All other images keep theirs. It
   * writes the images in free space, and a longer copy of the table: 3 bytes
   * for each image in the game, all in one page. The old table stays where
   * it was, in case some code uses it, and isn't free space. Add all
   * images at once if you can. The next time, the table gets longer where it is if there is
   * still free space after it, and is moved again if not. Nothing in the game shows the new
   * images until its code is changed to. An image with four shades is two images in the table.
   *
   * Throws `not-found` in games whose code doesn't know how many images
   * there are (most from before the middle of 1993), and `no-free-space` if
   * the table or the images don't fit. Then nothing is changed.
   */
  public append(images: readonly DmdImage[], options: FullFrameEditOptions = {}): number[] {
    return this.appender.append(images, options);
  }

  /**
   * The encodings that the ROM's own images have, as it was loaded (or
   * after `rom.revert()`), and that the game has code to draw. `edit()` and `add()` only use these, unless
   * `options.encodings` says otherwise, since the game's code may not draw
   * an image in another encoding.
   */
  public get encodings(): number[] {
    return this.editor.encodings();
  }

  /**
   * Points the image at the index to other image data, by changing its
   * pointer in the graphics table. `address` must be where an image starts:
   * one the library has known since the ROM was loaded, or one from `add()`.
   * Other images that pointed to the same data still do.
   */
  public move(index: number, address: number) {
    this.editor.move(index, address);
  }

  public *[Symbol.iterator](): IterableIterator<DmdImage | null> {
    for (let i = 0; i < this.count; i++) {
      yield this.get(i);
    }
  }
}
