import { readBmp, writeBmp } from "./bmp.js";
import { packPixels } from "./pixels.js";

/** Options for DmdImage.toBmp(). */
export type BmpOptions = {
  /** Swap lit and unlit pixels. */
  inverted?: boolean;
  /** Which plane to export, 0 by default. */
  plane?: number;
};

/** Options for DmdImage.fromBmp(). */
export type BmpReadOptions = {
  /** The lighter colour is unlit and the darker lit, as toBmp() writes with `inverted`. */
  inverted?: boolean;
};

/** Options for DmdImage.fromPixels(). */
export type PixelOptions = {
  /**
   * One value per pixel, like the pixels: not 0 where the pixel is
   * transparent (the game leaves what is on the display). A mask covers
   * whole bytes, so each 8 pixels of a row from x = 0, 8, 16 ... must be
   * all transparent or none.
   */
  mask?: ArrayLike<number>;
  /** The second plane of a bi-color sprite, one value per pixel. */
  plane1?: ArrayLike<number>;
};

/** The data of a DmdImage, as the decoder gives it. */
export type DmdImageData = {
  width: number;
  height: number;
  planes: Uint8Array[];
  mask?: Uint8Array | null;
  xor?: Uint8Array | null;
  xorFlags?: Uint8Array | null;
  encoding: number;
  address: number;
};

/**
 * A decoded full frame image, font glyph or sprite.
 *
 * The planes hold the pixels as bits, like the DMD hardware: each row takes
 * Math.ceil(width / 8) bytes, and pixel x of a row is bit x % 8 (the lowest
 * bit is the leftmost pixel). toPixels() and toBmp() turn this into formats
 * that are easier to use.
 */
export class DmdImage {
  public readonly width: number;
  public readonly height: number;
  /** One plane, or two for bi-color sprites. */
  public readonly planes: Uint8Array[];
  /** 0xFF bits mark pixels that are transparent, or null. */
  public readonly mask: Uint8Array | null;
  public readonly xor: Uint8Array | null;
  public readonly xorFlags: Uint8Array | null;
  /** The encoding (or header) byte of the image in the ROM. */
  public readonly encoding: number;
  /** The ROM address of the image. */
  public readonly address: number;

  constructor(data: DmdImageData) {
    this.width = data.width;
    this.height = data.height;
    this.planes = data.planes;
    this.mask = data.mask ?? null;
    this.xor = data.xor ?? null;
    this.xorFlags = data.xorFlags ?? null;
    this.encoding = data.encoding;
    this.address = data.address;
  }

  /**
   * An image from pixels with one value per pixel (0 unlit, anything else
   * lit), row by row from the top left, the same layout as toPixels().
   * Throws if the number of pixels doesn't match the size, or the mask
   * covers part of a byte.
   */
  public static fromPixels(
    width: number,
    height: number,
    pixels: ArrayLike<number>,
    options: PixelOptions = {},
  ): DmdImage {
    const { planes, mask } = packPixels({ width, height }, pixels, options);
    return new DmdImage({ width, height, planes, mask, encoding: 255, address: -1 });
  }

  /**
   * An image from a BMP file: 1, 4, 8, 24 or 32 bits per pixel, without
   * compression, with at most two colours. The darker colour is unlit and
   * the lighter lit (swapped with `inverted`); in a picture with one colour,
   * black is unlit and any other colour lit. This reads what toBmp() writes.
   * A BMP has no transparency, so the image has no mask. Throws if the file
   * isn't such a BMP or has more than two colours.
   */
  public static fromBmp(file: Uint8Array, options: BmpReadOptions = {}): DmdImage {
    const { width, height, pixels } = readBmp(file);
    return DmdImage.fromPixels(width, height, options.inverted ? invert(pixels) : pixels);
  }

  /** Bytes per row in the planes. */
  public get bytesPerRow(): number {
    return Math.ceil(this.width / 8);
  }

  /** Returns 1 if the pixel at (x, y) is lit in the plane, otherwise 0. */
  public pixel(x: number, y: number, plane = 0): number {
    const data = this.planes[plane];
    return (data[y * this.bytesPerRow + (x >> 3)] >> (x & 7)) & 1;
  }

  /**
   * The pixels of one plane with one byte per pixel (0 or 1), row by row
   * from the top left: pixel (x, y) is at y * width + x.
   */
  public toPixels(plane = 0): Uint8Array {
    const pixels = new Uint8Array(this.width * this.height);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        pixels[y * this.width + x] = this.pixel(x, y, plane);
      }
    }
    return pixels;
  }

  /**
   * A complete 1-bit BMP file of one plane, in the image's own size. Lit
   * pixels are white and unlit pixels black (swapped with inverted).
   */
  public toBmp(options: BmpOptions = {}): Uint8Array {
    const { width, height } = this;
    const pixels = this.toPixels(options.plane);
    return writeBmp({ width, height, pixels: options.inverted ? invert(pixels) : pixels });
  }
}

function invert(pixels: Uint8Array): Uint8Array {
  return pixels.map((pixel) => 1 - pixel);
}
