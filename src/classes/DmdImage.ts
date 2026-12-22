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
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new Error(`${width} x ${height} is not an image size.`);
    }
    const count = width * height;
    const check = (values: ArrayLike<number>, what: string) => {
      if (values.length != count) {
        throw new Error(
          `${what} has ${values.length} values, but a ${width} x ${height} image has ${count} pixels.`,
        );
      }
    };
    check(pixels, "The image");
    const bytesPerRow = Math.ceil(width / 8);
    const pack = (values: ArrayLike<number>) => {
      const plane = new Uint8Array(bytesPerRow * height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (values[y * width + x]) {
            plane[y * bytesPerRow + (x >> 3)] |= 1 << (x & 7);
          }
        }
      }
      return plane;
    };
    const planes = [pack(pixels)];
    if (options.plane1 !== undefined) {
      check(options.plane1, "Plane 1");
      planes.push(pack(options.plane1));
    }
    let mask: Uint8Array | null = null;
    if (options.mask !== undefined) {
      const values = options.mask;
      check(values, "The mask");
      mask = new Uint8Array(bytesPerRow * height);
      for (let y = 0; y < height; y++) {
        for (let b = 0; b < bytesPerRow; b++) {
          const first = b * 8;
          const last = Math.min(first + 8, width) - 1;
          let transparent = 0;
          for (let x = first; x <= last; x++) {
            transparent += values[y * width + x] ? 1 : 0;
          }
          if (transparent != 0 && transparent != last - first + 1) {
            throw new Error(
              `The mask covers 8 pixels at a time, but pixels ${first}-${last} in row ${y} are partly transparent.`,
            );
          }
          if (transparent) {
            mask[y * bytesPerRow + b] = 0xff;
            for (const plane of planes) {
              plane[y * bytesPerRow + b] = 0; // The game writes nothing there.
            }
          }
        }
      }
      if (!mask.some((v) => v != 0)) {
        mask = null;
      }
    }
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
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    if (file.length < 54 || file[0] != 0x42 || file[1] != 0x4d) {
      throw new Error("The file is not a BMP.");
    }
    const dataOffset = view.getUint32(10, true);
    const headerSize = view.getUint32(14, true);
    if (headerSize < 40) {
      throw new Error("Only BMP files with a BITMAPINFOHEADER (or newer) can be read.");
    }
    const width = view.getInt32(18, true);
    const rawHeight = view.getInt32(22, true);
    const bits = view.getUint16(28, true);
    const compression = view.getUint32(30, true);
    const topDown = rawHeight < 0;
    const height = Math.abs(rawHeight);
    if (width < 1 || height < 1) {
      throw new Error(`The BMP is ${width} x ${height} pixels.`);
    }
    if (![1, 4, 8, 24, 32].includes(bits)) {
      throw new Error(`The BMP has ${bits} bits per pixel: only 1, 4, 8, 24 and 32 can be read.`);
    }
    // 32-bit files often say BI_BITFIELDS (3); the usual BGRA order is assumed.
    if (compression != 0 && !(compression == 3 && bits == 32)) {
      throw new Error("The BMP is compressed, which can't be read.");
    }
    const palette: number[] = [];
    if (bits <= 8) {
      const colours = view.getUint32(46, true) || 1 << bits;
      const start = 14 + headerSize;
      for (let i = 0; i < colours; i++) {
        palette.push(view.getUint32(start + 4 * i, true) & 0xffffff);
      }
    }
    const rowBytes = Math.ceil((width * bits) / 32) * 4;
    if (dataOffset + rowBytes * height > file.length) {
      throw new Error("The BMP file is shorter than its size says.");
    }
    const colourAt = (x: number, y: number): number => {
      const row = dataOffset + (topDown ? y : height - 1 - y) * rowBytes;
      switch (bits) {
        case 1:
          return palette[(file[row + (x >> 3)] >> (7 - (x & 7))) & 1] ?? 0;
        case 4:
          return palette[(file[row + (x >> 1)] >> (x & 1 ? 0 : 4)) & 0x0f] ?? 0;
        case 8:
          return palette[file[row + x]] ?? 0;
        case 24:
          return file[row + 3 * x] | (file[row + 3 * x + 1] << 8) | (file[row + 3 * x + 2] << 16);
        default:
          return file[row + 4 * x] | (file[row + 4 * x + 1] << 8) | (file[row + 4 * x + 2] << 16);
      }
    };
    const colours: number[] = [];
    const pixels = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const colour = colourAt(x, y);
        let index = colours.indexOf(colour);
        if (index < 0) {
          if (colours.length == 2) {
            throw new Error(
              "The BMP has more than two colours: a DMD image only has lit and unlit pixels.",
            );
          }
          colours.push(colour);
          index = colours.length - 1;
        }
        pixels[y * width + x] = index;
      }
    }
    // Which colour is lit: the lighter one, or with one colour anything but black.
    const brightness = (c: number) =>
      0.114 * (c & 0xff) + 0.587 * ((c >> 8) & 0xff) + 0.299 * ((c >> 16) & 0xff);
    let lit: number;
    if (colours.length == 1) {
      lit = (colours[0] != 0) != !!options.inverted ? 0 : -1;
    } else {
      const lighter = brightness(colours[1]) > brightness(colours[0]) ? 1 : 0;
      lit = options.inverted ? 1 - lighter : lighter;
    }
    return DmdImage.fromPixels(
      width,
      height,
      pixels.map((p) => (p == lit ? 1 : 0)),
    );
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
