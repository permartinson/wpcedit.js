/** Options for DmdImage.toBmp(). */
export type BmpOptions = {
  /** Swap lit and unlit pixels. */
  inverted?: boolean;
  /** Which plane to export, 0 by default. */
  plane?: number;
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
    const plane = options.plane ?? 0;
    const lit = options.inverted ? 0 : 1;
    // BMP rows are padded to a multiple of 4 bytes and stored bottom-up.
    const rowBytes = Math.ceil(this.width / 32) * 4;
    const headerSize = 14 + 40 + 2 * 4;
    const pixelBytes = rowBytes * this.height;
    const file = new Uint8Array(headerSize + pixelBytes);
    const view = new DataView(file.buffer);

    // File header
    file[0] = 0x42; // "B"
    file[1] = 0x4d; // "M"
    view.setUint32(2, file.length, true);
    view.setUint32(10, headerSize, true);
    // DIB header (BITMAPINFOHEADER)
    view.setUint32(14, 40, true);
    view.setInt32(18, this.width, true);
    view.setInt32(22, this.height, true);
    view.setUint16(26, 1, true); // colour planes
    view.setUint16(28, 1, true); // bits per pixel
    view.setUint32(30, 0, true); // no compression
    view.setUint32(34, pixelBytes, true);
    view.setUint32(38, 2835, true); // 72 dpi
    view.setUint32(42, 2835, true);
    // Palette: 0 = black, 1 = white
    view.setUint32(54, 0x000000, true);
    view.setUint32(58, 0xffffff, true);

    for (let y = 0; y < this.height; y++) {
      const rowStart = headerSize + (this.height - 1 - y) * rowBytes;
      for (let x = 0; x < this.width; x++) {
        if (this.pixel(x, y, plane) == lit) {
          file[rowStart + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    return file;
  }
}
