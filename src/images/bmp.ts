import { WpcEditError } from "../WpcEditError.js";

/** A picture with two colors, one value per pixel, row by row from the top left. */
interface Picture {
  readonly width: number;
  readonly height: number;
  /** 1 for lit pixels and 0 for unlit. */
  readonly pixels: Uint8Array;
}

/** Where the fields of the two headers are in a BMP file. */
const FIELD = {
  fileSize: 2,
  pixelsOffset: 10,
  infoHeaderSize: 14,
  width: 18,
  /** Negative if the rows are stored from the top. */
  height: 22,
  colorPlanes: 26,
  bitsPerPixel: 28,
  compression: 30,
  pixelsSize: 34,
  horizontalResolution: 38,
  verticalResolution: 42,
  colorCount: 46,
} as const;

const FILE_HEADER_LENGTH = 14;
const INFO_HEADER_LENGTH = 40;
const HEADERS_LENGTH = FILE_HEADER_LENGTH + INFO_HEADER_LENGTH;
const COLOR_LENGTH = 4;
const LETTER_B = 0x42;
const LETTER_M = 0x4d;
/** 72 dots per inch, in dots per meter. */
const RESOLUTION = 2835;
const BLACK = 0x000000;
const WHITE = 0xffffff;

const COMPRESSION = { none: 0, bitFields: 3 } as const;

/** The bytes in a row, which are filled up to a multiple of 4. */
function rowLength(width: number, bitsPerPixel: number): number {
  return Math.ceil((width * bitsPerPixel) / 32) * 4;
}

/** Writes a BMP file with 1 bit per pixel: lit pixels are white and unlit black. */
export function writeBmp({ width, height, pixels }: Picture): Uint8Array {
  const pixelsOffset = HEADERS_LENGTH + 2 * COLOR_LENGTH;
  const rowBytes = rowLength(width, 1);
  const file = new Uint8Array(pixelsOffset + rowBytes * height);
  const view = new DataView(file.buffer);
  file.set([LETTER_B, LETTER_M]);
  view.setUint32(FIELD.fileSize, file.length, true);
  view.setUint32(FIELD.pixelsOffset, pixelsOffset, true);
  view.setUint32(FIELD.infoHeaderSize, INFO_HEADER_LENGTH, true);
  view.setInt32(FIELD.width, width, true);
  view.setInt32(FIELD.height, height, true);
  view.setUint16(FIELD.colorPlanes, 1, true);
  view.setUint16(FIELD.bitsPerPixel, 1, true);
  view.setUint32(FIELD.compression, COMPRESSION.none, true);
  view.setUint32(FIELD.pixelsSize, rowBytes * height, true);
  view.setUint32(FIELD.horizontalResolution, RESOLUTION, true);
  view.setUint32(FIELD.verticalResolution, RESOLUTION, true);
  view.setUint32(HEADERS_LENGTH, BLACK, true);
  view.setUint32(HEADERS_LENGTH + COLOR_LENGTH, WHITE, true);
  pixels.forEach((isLit, i) => {
    const x = i % width;
    const row = height - 1 - Math.floor(i / width); // The bottom row comes first.
    if (isLit) {
      file[pixelsOffset + row * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  });
  return file;
}

/**
 * Reads a BMP file with at most two colors. The lighter one is lit. In a
 * picture with one color, black is unlit and any other color lit. Throws if
 * the file isn't such a BMP.
 */
export function readBmp(file: Uint8Array): Picture {
  const format = readHeaders(file);
  const { width, height } = format;
  const colors: number[] = [];
  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) {
    const color = colorAt(file, format, i % width, Math.floor(i / width));
    if (!colors.includes(color)) {
      colors.push(color);
    }
    if (colors.length > 2) {
      throw new WpcEditError(
        "invalid-bmp",
        "The BMP has more than two colours: a DMD image only has lit and unlit pixels.",
      );
    }
    pixels[i] = colors.indexOf(color);
  }
  const lit = litColor(colors);
  return { width, height, pixels: pixels.map((color) => (color === lit ? 1 : 0)) };
}

interface BmpFormat {
  readonly width: number;
  readonly height: number;
  readonly startsAtTop: boolean;
  readonly bitsPerPixel: number;
  readonly pixelsOffset: number;
  readonly rowBytes: number;
  readonly palette: readonly number[];
}

function readHeaders(file: Uint8Array): BmpFormat {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < HEADERS_LENGTH || file[0] !== LETTER_B || file[1] !== LETTER_M) {
    throw new WpcEditError("invalid-bmp", "The file is not a BMP.");
  }
  if (view.getUint32(FIELD.infoHeaderSize, true) < INFO_HEADER_LENGTH) {
    throw new WpcEditError(
      "invalid-bmp",
      "Only BMP files with a BITMAPINFOHEADER (or newer) can be read.",
    );
  }
  const width = view.getInt32(FIELD.width, true);
  const signedHeight = view.getInt32(FIELD.height, true);
  const height = Math.abs(signedHeight);
  if (width < 1 || height < 1) {
    throw new WpcEditError("invalid-bmp", `The BMP is ${width} x ${height} pixels.`);
  }
  const bitsPerPixel = readPixelFormat(view);
  const palette = bitsPerPixel <= 8 ? readPalette(view, bitsPerPixel) : [];
  const pixelsOffset = view.getUint32(FIELD.pixelsOffset, true);
  const rowBytes = rowLength(width, bitsPerPixel);
  if (pixelsOffset + rowBytes * height > file.length) {
    throw new WpcEditError("invalid-bmp", "The BMP file is shorter than its size says.");
  }
  const startsAtTop = signedHeight < 0;
  return { width, height, startsAtTop, bitsPerPixel, pixelsOffset, rowBytes, palette };
}

/** The bits per pixel. Throws for a format that can't be read. */
function readPixelFormat(view: DataView): number {
  const bits = view.getUint16(FIELD.bitsPerPixel, true);
  if (![1, 4, 8, 24, 32].includes(bits)) {
    throw new WpcEditError(
      "invalid-bmp",
      `The BMP has ${bits} bits per pixel: only 1, 4, 8, 24 and 32 can be read.`,
    );
  }
  // Files with 32 bits often say "bit fields", but have the usual order of the colors.
  const compression = view.getUint32(FIELD.compression, true);
  const isUsualBitFields = compression === COMPRESSION.bitFields && bits === 32;
  if (compression !== COMPRESSION.none && !isUsualBitFields) {
    throw new WpcEditError("invalid-bmp", "The BMP is compressed, which can't be read.");
  }
  return bits;
}

function readPalette(view: DataView, bitsPerPixel: number): number[] {
  const start = FILE_HEADER_LENGTH + view.getUint32(FIELD.infoHeaderSize, true);
  const most = 1 << bitsPerPixel;
  const length = Math.min(view.getUint32(FIELD.colorCount, true) || most, most);
  if (start + COLOR_LENGTH * length > view.byteLength) {
    throw new WpcEditError("invalid-bmp", "The BMP file ends in the middle of its colours.");
  }
  return Array.from(
    { length },
    (_, i) => view.getUint32(start + COLOR_LENGTH * i, true) & 0xffffff,
  );
}

/** The color of a pixel, as 0xRRGGBB. */
function colorAt(file: Uint8Array, format: BmpFormat, x: number, y: number): number {
  const { bitsPerPixel, palette } = format;
  const row = format.startsAtTop ? y : format.height - 1 - y;
  const position = format.pixelsOffset + row * format.rowBytes + ((x * bitsPerPixel) >> 3);
  if (bitsPerPixel > 8) {
    return file[position] | (file[position + 1] << 8) | (file[position + 2] << 16);
  }
  const bitsAfter = 8 - bitsPerPixel - ((x * bitsPerPixel) & 7);
  const index = (file[position] >> bitsAfter) & ((1 << bitsPerPixel) - 1);
  return palette[index] ?? BLACK;
}

/** The index of the lit color, or -1 if all pixels are unlit. */
function litColor(colors: readonly number[]): number {
  if (colors.length === 1) {
    return colors[0] === BLACK ? -1 : 0;
  }
  return brightness(colors[1]) > brightness(colors[0]) ? 1 : 0;
}

function brightness(color: number): number {
  const [red, green, blue] = [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}
